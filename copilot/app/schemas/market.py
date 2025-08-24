"""Minimal market schema shim to satisfy imports in local strategies."""
from pydantic import BaseModel
from datetime import datetime
from enum import Enum

class Interval(str, Enum):
    m1 = "1m"
    m5 = "5m"
    m15 = "15m"
    h1 = "1h"
    d1 = "1d"
    w1 = "1wk"

class OHLCVRow(BaseModel):
    ts: datetime
    o: float
    h: float
    l: float
    c: float
    v: float

__all__ = ["OHLCVRow", "Interval"]
