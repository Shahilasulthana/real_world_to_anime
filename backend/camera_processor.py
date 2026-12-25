"""Frame decoding, validation, and encoding helpers for real-time WebSocket processing."""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Tuple

import cv2
import numpy as np

from anime_model import AnimeModelManager

MAX_PAYLOAD_BYTES = 10 * 1024 * 1024  # 10 MB safety cap per frame
MAX_IMAGE_DIMENSION = 4096


@dataclass
class FrameTransformResult:
    jpeg_bytes: bytes
    inference_ms: float
    width: int
    height: int


class FrameValidationError(ValueError):
    """Raised when an incoming frame cannot be decoded or has invalid dimensions."""


class CameraFrameProcessor:
    """Decodes incoming JPEG frames, runs AnimeGANv3 inference, and encodes output JPEG."""

    def __init__(self, model_manager: AnimeModelManager) -> None:
        self.model_manager = model_manager

    def process_frame_bytes(
        self,
        raw_bytes: bytes,
        style_id: str = "hayao",
        max_edge: int = 384,
        jpeg_quality: int = 80,
    ) -> FrameTransformResult:
        if not raw_bytes:
            raise FrameValidationError("Received empty frame payload.")
        if len(raw_bytes) > MAX_PAYLOAD_BYTES:
            raise FrameValidationError("Frame payload exceeds maximum allowed size.")

        buffer = np.frombuffer(raw_bytes, dtype=np.uint8)
        bgr_frame = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
        if bgr_frame is None:
            raise FrameValidationError("Invalid image data: failed to decode frame.")

        height, width = bgr_frame.shape[:2]
        if width < 16 or height < 16 or width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
            raise FrameValidationError(f"Unsupported frame dimensions: {width}x{height}.")

        clamped_max_edge = max(256, min(int(max_edge), 1024))
        clamped_quality = max(30, min(int(jpeg_quality), 95))

        model = self.model_manager.get_model(style_id)

        start = time.perf_counter()
        anime_bgr = model.transform(bgr_frame, max_edge=clamped_max_edge)
        inference_ms = (time.perf_counter() - start) * 1000.0

        ok, encoded = cv2.imencode(
            ".jpg",
            anime_bgr,
            [int(cv2.IMWRITE_JPEG_QUALITY), clamped_quality],
        )
        if not ok:
            raise RuntimeError("Failed to encode transformed frame to JPEG.")

        return FrameTransformResult(
            jpeg_bytes=encoded.tobytes(),
            inference_ms=round(inference_ms, 1),
            width=width,
            height=height,
        )
