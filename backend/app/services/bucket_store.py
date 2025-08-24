from __future__ import annotations

import json
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.core.config import BASE_DIR


class BucketStore:
    """Simple JSON-backed store for symbol buckets."""

    def __init__(self, path: Path | None = None) -> None:
        self._path = path or BASE_DIR / "data" / "buckets.json"
        self._lock = threading.Lock()
        self._ensure_file()

    def _ensure_file(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        if not self._path.exists():
            with self._path.open("w", encoding="utf-8") as handle:
                json.dump([], handle)

    def _load(self) -> list[dict[str, Any]]:
        with self._lock:
            with self._path.open("r", encoding="utf-8") as handle:
                try:
                    payload = json.load(handle)
                except json.JSONDecodeError:
                    payload = []
        if not isinstance(payload, list):
            return []
        return payload

    def _write(self, items: list[dict[str, Any]]) -> None:
        with self._lock:
            with self._path.open("w", encoding="utf-8") as handle:
                json.dump(items, handle, indent=2, sort_keys=True)

    def list(self) -> list[dict[str, Any]]:
        return self._load()

    def get(self, bucket_id: str) -> dict[str, Any] | None:
        bucket_id_lower = bucket_id.lower()
        for item in self._load():
            if str(item.get("id", "")).lower() == bucket_id_lower:
                return item
        return None

    def upsert(self, payload: dict[str, Any]) -> dict[str, Any]:
        items = self._load()
        bucket_id = str(payload.get("id"))
        bucket_id_lower = bucket_id.lower()
        replaced = False
        for idx, item in enumerate(items):
            if str(item.get("id", "")).lower() == bucket_id_lower:
                items[idx] = payload
                replaced = True
                break
        if not replaced:
            items.append(payload)
        self._write(items)
        return payload

    def delete(self, bucket_id: str) -> bool:
        items = self._load()
        bucket_id_lower = bucket_id.lower()
        filtered = [item for item in items if str(item.get("id", "")).lower() != bucket_id_lower]
        if len(filtered) == len(items):
            return False
        self._write(filtered)
        return True

    @staticmethod
    def utc_now() -> datetime:
        return datetime.now(timezone.utc)
