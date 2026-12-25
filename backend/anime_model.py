"""AnimeGANv3 ONNX model loader and inference wrapper.

Reuses the official AnimeGANv3 preprocessing/postprocessing logic from
AnimeGANv3/deploy/test_by_onnx.py and AnimeGANv3/tools/video2anime.py:
- Resize to multiples of 8 (or 16 for tiny models), minimum 256px
- BGR -> RGB, float32 normalized to [-1.0, 1.0], NHWC layout [1, H, W, 3]
- Postprocess [-1.0, 1.0] -> [0, 255] uint8 RGB -> BGR, resize back to original WxH
"""

from __future__ import annotations

import logging
import os
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional

import cv2
import numpy as np
import onnxruntime as ort

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class StyleConfig:
    id: str
    name: str
    description: str
    filename: str


# Registry of supported AnimeGANv3 styles.
# Additional compatible ONNX checkpoints (e.g. AnimeGANv3_Shinkai_46.onnx)
# can be placed in backend/models/ and registered here.
STYLE_REGISTRY: Dict[str, StyleConfig] = {
    "hayao": StyleConfig(
        id="hayao",
        name="Hayao (Studio Ghibli)",
        description="Warm, painterly anime landscapes and soft cel shading inspired by Hayao Miyazaki.",
        filename="AnimeGANv3_Hayao_36.onnx",
    ),
    "shinkai": StyleConfig(
        id="shinkai",
        name="Shinkai",
        description="Vibrant skies, high-contrast lighting, and crisp anime backgrounds.",
        filename="AnimeGANv3_Shinkai_46.onnx",
    ),
}


def _select_providers(preferred_device: str = "auto") -> List[str]:
    """Select ONNX Runtime execution providers based on availability and preference."""
    available = ort.get_available_providers()
    pref = preferred_device.strip().lower()

    provider_map = {
        "cuda": ["CUDAExecutionProvider", "CPUExecutionProvider"],
        "openvino": ["OpenVINOExecutionProvider", "CPUExecutionProvider"],
        "dml": ["DmlExecutionProvider", "CPUExecutionProvider"],
        "cpu": ["CPUExecutionProvider"],
    }

    if pref in provider_map:
        selected = [p for p in provider_map[pref] if p in available]
        return selected or ["CPUExecutionProvider"]

    # Auto mode: prefer GPU/accelerator providers if available, else CPU.
    priority = [
        "CUDAExecutionProvider",
        "OpenVINOExecutionProvider",
        "DmlExecutionProvider",
        "CPUExecutionProvider",
    ]
    selected = [p for p in priority if p in available]
    return selected or ["CPUExecutionProvider"]


def _align_dimension(dim: int, is_tiny: bool = False) -> int:
    """Align dimension to a multiple of 8 (or 16 for tiny models), minimum 256."""
    step = 16 if is_tiny else 8
    return 256 if dim < 256 else dim - (dim % step)


class AnimeGANv3Model:
    """Thread-safe ONNX Runtime wrapper for a single AnimeGANv3 checkpoint."""

    def __init__(self, model_path: Path, device: str = "auto") -> None:
        if not model_path.exists():
            raise FileNotFoundError(f"AnimeGANv3 model file not found: {model_path}")

        self.model_path = model_path
        self.is_tiny = "tiny" in model_path.name.lower()

        session_options = ort.SessionOptions()
        session_options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

        providers = _select_providers(device)
        self.session = ort.InferenceSession(
            str(model_path),
            sess_options=session_options,
            providers=providers,
        )
        self.active_provider = self.session.get_providers()[0]
        self.input_name = self.session.get_inputs()[0].name
        self.output_name = self.session.get_outputs()[0].name
        self._lock = threading.Lock()

        logger.info(
            "Loaded %s using provider=%s (input=%s, output=%s)",
            model_path.name,
            self.active_provider,
            self.input_name,
            self.output_name,
        )

    def preprocess(self, bgr_image: np.ndarray, max_edge: int = 384) -> np.ndarray:
        """Resize preserving aspect ratio (up to max_edge) and normalize to [-1, 1] RGB NHWC."""
        orig_h, orig_w = bgr_image.shape[:2]
        longest = max(orig_h, orig_w)
        scale = max_edge / longest if longest > max_edge else 1.0

        target_w = _align_dimension(int(round(orig_w * scale)), self.is_tiny)
        target_h = _align_dimension(int(round(orig_h * scale)), self.is_tiny)

        resized = cv2.resize(bgr_image, (target_w, target_h), interpolation=cv2.INTER_AREA)
        rgb = cv2.cvtColor(resized, cv2.COLOR_BGR2RGB).astype(np.float32) / 127.5 - 1.0
        return np.expand_dims(rgb, axis=0)

    def postprocess(self, model_output: np.ndarray, orig_w: int, orig_h: int) -> np.ndarray:
        """Convert [-1, 1] RGB NHWC output back to uint8 BGR at original dimensions."""
        rgb = (np.squeeze(model_output, axis=0) + 1.0) * 127.5
        rgb = np.clip(rgb, 0, 255).astype(np.uint8)
        if rgb.shape[1] != orig_w or rgb.shape[0] != orig_h:
            rgb = cv2.resize(rgb, (orig_w, orig_h), interpolation=cv2.INTER_LINEAR)
        return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)

    def transform(self, bgr_image: np.ndarray, max_edge: int = 384) -> np.ndarray:
        """Run end-to-end anime stylization on a single BGR image."""
        if bgr_image is None or bgr_image.ndim != 3 or bgr_image.shape[2] != 3:
            raise ValueError("Expected a valid 3-channel BGR image.")

        orig_h, orig_w = bgr_image.shape[:2]
        if orig_h < 16 or orig_w < 16:
            raise ValueError(f"Image dimensions too small: {orig_w}x{orig_h}")

        input_tensor = self.preprocess(bgr_image, max_edge=max_edge)
        with self._lock:
            output = self.session.run([self.output_name], {self.input_name: input_tensor})[0]
        return self.postprocess(output, orig_w=orig_w, orig_h=orig_h)


class AnimeModelManager:
    """Manages loading and caching of available AnimeGANv3 style models."""

    def __init__(self, models_dir: Path, device: str = "auto") -> None:
        self.models_dir = models_dir
        self.device = device
        self.models: Dict[str, AnimeGANv3Model] = {}
        self.load_errors: Dict[str, str] = {}

    def load_all(self) -> None:
        """Load all registered styles whose ONNX weights exist in models_dir."""
        self.models.clear()
        self.load_errors.clear()

        if not self.models_dir.exists():
            self.load_errors["_dir"] = f"Models directory not found: {self.models_dir}"
            logger.error(self.load_errors["_dir"])
            return

        for style_id, cfg in STYLE_REGISTRY.items():
            model_path = self.models_dir / cfg.filename
            if not model_path.exists():
                if style_id == "hayao":
                    self.load_errors[style_id] = (
                        f"Missing required pretrained weights: {model_path}. "
                        "Download AnimeGANv3_Hayao_36.onnx into backend/models/."
                    )
                    logger.error(self.load_errors[style_id])
                continue

            try:
                self.models[style_id] = AnimeGANv3Model(model_path=model_path, device=self.device)
            except Exception as exc:
                self.load_errors[style_id] = f"Failed to load {cfg.filename}: {exc}"
                logger.exception("Failed to load model %s", cfg.filename)

    @property
    def is_ready(self) -> bool:
        return len(self.models) > 0

    def get_model(self, style_id: str) -> AnimeGANv3Model:
        if style_id in self.models:
            return self.models[style_id]
        if style_id in STYLE_REGISTRY:
            raise KeyError(
                f"Style '{style_id}' is not loaded. Ensure {STYLE_REGISTRY[style_id].filename} "
                "is present in backend/models/."
            )
        raise KeyError(f"Unknown anime style: '{style_id}'")

    def list_styles(self) -> List[Dict[str, object]]:
        styles = []
        for style_id, cfg in STYLE_REGISTRY.items():
            loaded = style_id in self.models
            styles.append(
                {
                    "id": cfg.id,
                    "name": cfg.name,
                    "description": cfg.description,
                    "available": loaded,
                    "provider": self.models[style_id].active_provider if loaded else None,
                }
            )
        return styles
