from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.core.config import BASE_DIR
from app.schemas.buckets import BucketRecommendation


class BucketRecommendationStore:
    """JSON-backed store for the latest bucket recommendations."""

    def __init__(self, path: Path | None = None) -> None:
        self._path = path or BASE_DIR / "data" / "bucket_recommendations.json"
        self._lock = threading.Lock()
        self._ensure_file()

    def _ensure_file(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        if not self._path.exists():
            with self._path.open("w", encoding="utf-8") as handle:
                json.dump({}, handle)

    def _load(self) -> dict[str, Any]:
        with self._lock:
            with self._path.open("r", encoding="utf-8") as handle:
                try:
                    payload = json.load(handle)
                except json.JSONDecodeError:
                    payload = {}
        if not isinstance(payload, dict):
            return {}
        return payload

    def _write(self, payload: dict[str, Any]) -> None:
        with self._lock:
            with self._path.open("w", encoding="utf-8") as handle:
                json.dump(payload, handle, indent=2, sort_keys=True)

    def set(self, recommendation: BucketRecommendation) -> None:
        payload = self._load()
        payload[recommendation.bucketId] = recommendation.model_dump(mode="json")
        self._write(payload)

    def get(self, bucket_id: str) -> BucketRecommendation | None:
        payload = self._load()
        data = payload.get(bucket_id)
        if not isinstance(data, dict):
            return None
        return BucketRecommendation.model_validate(data)

    def list(self) -> list[BucketRecommendation]:
        payload = self._load()
        recommendations: list[BucketRecommendation] = []
        for value in payload.values():
            if isinstance(value, dict):
                recommendations.append(BucketRecommendation.model_validate(value))
        return recommendations

    def delete(self, bucket_id: str) -> None:
        payload = self._load()
        if bucket_id in payload:
            del payload[bucket_id]
            self._write(payload)

    @staticmethod
    def utc_now() -> datetime:
        return datetime.now(timezone.utc)

    def clear(self) -> None:
        self._write({})
