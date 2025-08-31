from pydantic import BaseModel, Field
from datetime import datetime
from typing import Literal, Any
from app.schemas.market import Interval, Adjust
from typing import Final

class StrategyCommonParams(BaseModel):
    commission_bps: float = Field(0.0, description="Round-trip commission in basis points (1 bps = 0.01%)")
    stake: int = Field(1, ge=1, description="Units per trade")


class SMACrossParams(StrategyCommonParams):
    symbol: str
    cash: float = Field(100000, ge=0, description="Starting capital")
    fast: int = Field(10, ge=1, description="Fast SMA length")
    slow: int = Field(30, ge=2, description="Slow SMA length")
    start: datetime | None = None
    end: datetime | None = None
    interval: Interval = Interval.d1

class EquityPoint(BaseModel):
    ts: datetime
    equity: float


# Generic UI-aligned contracts (non-breaking additions)

class StrategySpec(BaseModel):
    template: str
    params: dict[str, Any] = {}

class Trade(BaseModel):
    id: str
    entryTs: datetime
    exitTs: datetime | None = None
    entryPrice: float
    exitPrice: float | None = None
    size: int
    pnl: float | None = None
    side: Literal["long", "short"] = "long"
    status: Literal["open", "closed", "stopped", "cancelled"] = "closed"

class Metrics(BaseModel):
    netProfit: float
    maxDrawdown: float | None = None
    winRate: float | None = None
    totalTrades: int
    avgTrade: float | None = None
    winTrades: int | None = None
    lossTrades: int | None = None
    largestWin: float | None = None
    largestLoss: float | None = None
    CAGR: float | None = None

class BacktestRequest(BaseModel):
    symbol: str
    interval: Interval = Interval.d1
    adjust: Adjust = Adjust.split
    startDate: datetime | None = None
    endDate: datetime | None = None
    strategy: StrategySpec
    initialCapital: float = Field(100000, ge=0)
    slippagePct: float | None = None
    commissionPerTrade: float | None = None
    response_tz: str | None = "Asia/Kolkata"

class BacktestResultOut(BaseModel):
    trades: list[Trade]
    equitySeries: list[EquityPoint]
    metrics: Metrics
    summaryCsv: str | None = None
    errors: list[str] | None = None

# Shared constants used by registry/service for param handling
INJECTED_FIELDS: Final[set[str]] = {
    "symbol",  # from BacktestRequest.symbol
    "cash",    # from BacktestRequest.initialCapital
    "start",   # from BacktestRequest.startDate
    "end",     # from BacktestRequest.endDate
    "interval" # from BacktestRequest.interval
}

COMMON_FIELDS: Final[set[str]] = {
    "commission_bps",
    "stake",
}
