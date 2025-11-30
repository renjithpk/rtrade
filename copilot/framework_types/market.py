"""Type stubs for market data structures."""
try:
    from pydantic import BaseModel
except Exception:  # pragma: no cover - fallback
    BaseModel = object  # type: ignore

from datetime import datetime
from enum import Enum


class Interval(str, Enum):
    m1 = "1m"
    m5 = "5m"
    m15 = "15m"
    h1 = "1h"
    d1 = "1d"
    w1 = "1wk"


class OHLCVRow:
    ts: datetime
    o: float
    h: float
    l: float
    c: float
    v: float
