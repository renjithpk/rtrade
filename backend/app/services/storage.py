# app/services/storage.py
from __future__ import annotations
import json, gzip, hashlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Optional

# If you have app.core.config.settings, use it; else default to ./data/cache
try:
    from app.core.config import settings
    BASE_DIR = Path(getattr(settings, "DATA_DIR", "data")) / "cache"
except Exception:
    BASE_DIR = Path("data") / "cache"

BASE_DIR.mkdir(parents=True, exist_ok=True)

def _key_to_path(key: str) -> Path:
    # safe filename based on sha1 of the key
    h = hashlib.sha1(key.encode("utf-8")).hexdigest()
    return BASE_DIR / f"{h}.json.gz"

class FileCache:
    """Simple gzipped JSON cache with optional TTL (seconds)."""

    def __init__(self, base: Path):
        self.base = base

    def get(self, key: str, ttl_seconds: Optional[int] = None) -> Optional[Any]:
        p = _key_to_path(key)
        if not p.exists():
            return None
        # TTL check
        if ttl_seconds is not None:
            mtime = datetime.fromtimestamp(p.stat().st_mtime, tz=timezone.utc)
            if datetime.now(timezone.utc) - mtime > timedelta(seconds=ttl_seconds):
                return None
        try:
            with gzip.open(p, "rt", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            # Corrupt cache – ignore
            return None

    def set(self, key: str, value: Any) -> None:
        p = _key_to_path(key)
        tmp = p.with_suffix(".tmp")
        with gzip.open(tmp, "wt", encoding="utf-8") as f:
            json.dump(value, f, separators=(",", ":"))
        tmp.replace(p)

    def delete(self, key: str) -> None:
        p = _key_to_path(key)
        if p.exists():
            p.unlink(missing_ok=True)

    def clear(self) -> None:
        for f in self.base.glob("*.json.gz"):
            f.unlink(missing_ok=True)

# Export the name your service imports
parquet_cache = FileCache(BASE_DIR)
