from datetime import datetime
from enum import Enum
from pydantic import BaseModel, Field

class Interval(str, Enum):
    m1="1m"; m5="5m"; m15="15m"; h1="1h"; d1="1d"; wk1="1wk"

class Adjust(str, Enum):
    none="none"; split="split"; div="div"; all="all"

class OHLCVRow(BaseModel):
    ts: datetime
    o: float; h: float; l: float; c: float
    ac: float | None = None
    v: int = Field(..., ge=0)

class MarketSession(BaseModel):
    start: str  # HH:MM in local exchange time
    end: str    # HH:MM in local exchange time


class MarketMeta(BaseModel):
    exchange: str | None = None
    timezone: str
    tradingWeekdays: list[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5])
    sessionLocal: MarketSession
    holidays: list[str] | None = None
    nonTradingDates: list[str] | None = None


class OHLCVResponse(BaseModel):
    symbol: str
    interval: Interval
    adjust: Adjust
    rows: list[OHLCVRow]
    # Optional market session metadata for UI filtering
    marketMeta: MarketMeta | None = None

class Quote(BaseModel):
    symbol: str
    last: float
    bid: float | None = None; ask: float | None = None
    bid_size: int | None = None; ask_size: int | None = None
    open: float | None = None; high: float | None = None; low: float | None = None
    prev_close: float | None = None
    volume: int | None = None
    ts: datetime


class InstrumentType(str, Enum):
    equity = "equity"
    etf = "etf"
    future = "future"
    option = "option"
    crypto = "crypto"
    bond = "bond"


class Symbol(BaseModel):
    symbol: str
    display_name: str | None = None
    exchange: str | None = None
    instrument: InstrumentType | None = None
    currency: str | None = None
    isin: str | None = None
    country: str | None = None
    market_cap: float | None = None
    active: bool = True
    score: float | None = None
    metadata: dict | None = None


class SymbolSearchResponse(BaseModel):
    total: int
    limit: int
    offset: int
    results: list[Symbol]
