"""FastAPI backend for Real-Time Anime World."""

from __future__ import annotations

import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict

from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from anime_model import AnimeModelManager
from camera_processor import CameraFrameProcessor, FrameValidationError

load_dotenv()

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("anime_backend")

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = Path(os.getenv("ANIME_MODEL_DIR", str(BASE_DIR / "models")))
DEFAULT_STYLE = os.getenv("ANIME_DEFAULT_STYLE", "hayao")
ANIME_DEVICE = os.getenv("ANIME_DEVICE", "auto")
DEFAULT_MAX_EDGE = int(os.getenv("ANIME_MAX_EDGE", "384"))
DEFAULT_JPEG_QUALITY = int(os.getenv("ANIME_JPEG_QUALITY", "80"))

raw_origins = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
ALLOWED_ORIGINS = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]

model_manager = AnimeModelManager(models_dir=MODELS_DIR, device=ANIME_DEVICE)
frame_processor = CameraFrameProcessor(model_manager=model_manager)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Starting Real-Time Anime World backend; loading models from %s", MODELS_DIR)
    model_manager.load_all()
    if not model_manager.is_ready:
        logger.warning("Backend started WITHOUT loaded models: %s", model_manager.load_errors)
    yield
    logger.info("Shutting down Real-Time Anime World backend")


app = FastAPI(
    title="Real-Time Anime World API",
    version="1.0.0",
    description="Real-time camera-to-anime transformation powered by AnimeGANv3 ONNX.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health")
async def health_check() -> JSONResponse:
    """Verify backend availability and whether the pretrained AnimeGANv3 model is loaded."""
    styles = model_manager.list_styles()
    active_providers = {s["id"]: s["provider"] for s in styles if s["available"]}
    payload: Dict[str, Any] = {
        "status": "ok" if model_manager.is_ready else "degraded",
        "model_loaded": model_manager.is_ready,
        "default_style": DEFAULT_STYLE,
        "available_styles": styles,
        "active_providers": active_providers,
        "errors": model_manager.load_errors,
    }
    status_code = 200 if model_manager.is_ready else 503
    return JSONResponse(content=payload, status_code=status_code)


@app.get("/styles")
async def get_styles() -> Dict[str, Any]:
    """Return available anime transformation styles."""
    return {
        "default_style": DEFAULT_STYLE,
        "styles": model_manager.list_styles(),
    }


@app.websocket("/ws/transform")
async def websocket_transform(websocket: WebSocket) -> None:
    """Stream camera frames over WebSocket and return AnimeGANv3-transformed frames."""
    await websocket.accept()

    if not model_manager.is_ready:
        await websocket.send_json(
            {
                "type": "error",
                "code": "MODEL_NOT_LOADED",
                "message": "Pretrained AnimeGANv3 model is not loaded on the server. "
                + "; ".join(model_manager.load_errors.values()),
            }
        )
        await websocket.close(code=1011)
        return

    session_config: Dict[str, Any] = {
        "style": DEFAULT_STYLE if DEFAULT_STYLE in model_manager.models else next(iter(model_manager.models)),
        "max_edge": DEFAULT_MAX_EDGE,
        "jpeg_quality": DEFAULT_JPEG_QUALITY,
    }

    await websocket.send_json(
        {
            "type": "ready",
            "config": session_config,
            "styles": model_manager.list_styles(),
        }
    )

    try:
        while True:
            message = await websocket.receive()

            if message["type"] == "websocket.disconnect":
                break

            if "text" in message and message["text"] is not None:
                try:
                    data = json.loads(message["text"])
                except json.JSONDecodeError:
                    await websocket.send_json(
                        {"type": "error", "code": "INVALID_JSON", "message": "Invalid JSON control message."}
                    )
                    continue

                if data.get("type") == "config":
                    requested_style = data.get("style", session_config["style"])
                    if requested_style in model_manager.models:
                        session_config["style"] = requested_style
                    elif requested_style != session_config["style"]:
                        await websocket.send_json(
                            {
                                "type": "error",
                                "code": "STYLE_UNAVAILABLE",
                                "message": f"Style '{requested_style}' is not available on the server.",
                            }
                        )

                    if "max_edge" in data:
                        try:
                            session_config["max_edge"] = max(256, min(int(data["max_edge"]), 1024))
                        except (TypeError, ValueError):
                            pass

                    if "jpeg_quality" in data:
                        try:
                            session_config["jpeg_quality"] = max(30, min(int(data["jpeg_quality"]), 95))
                        except (TypeError, ValueError):
                            pass

                    await websocket.send_json({"type": "config_ack", "config": session_config})
                continue

            raw_bytes = message.get("bytes")
            if raw_bytes is None:
                continue

            try:
                result = await asyncio.to_thread(
                    frame_processor.process_frame_bytes,
                    raw_bytes,
                    session_config["style"],
                    session_config["max_edge"],
                    session_config["jpeg_quality"],
                )
                await websocket.send_bytes(result.jpeg_bytes)
            except FrameValidationError as exc:
                await websocket.send_json(
                    {"type": "error", "code": "INVALID_FRAME", "message": str(exc)}
                )
            except KeyError as exc:
                await websocket.send_json(
                    {"type": "error", "code": "STYLE_UNAVAILABLE", "message": str(exc)}
                )
            except Exception as exc:
                logger.exception("Unexpected error processing frame")
                await websocket.send_json(
                    {"type": "error", "code": "INFERENCE_ERROR", "message": f"Processing failed: {exc}"}
                )
    except WebSocketDisconnect:
        logger.debug("WebSocket client disconnected")
    except Exception:
        logger.exception("WebSocket session terminated unexpectedly")
