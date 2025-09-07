"""Framework schemas for backtest system.

This module contains only framework-level schemas that are stable and should not 
change when adding new strategies. Strategy-specific parameter classes should be 
defined in their respective strategy files to maintain separation between framework 
and strategy implementations.

Framework principle: Strategies are independent plugins that should not require
modifications to the core framework.
"""

from pydantic import BaseModel, Field, field_validator
from datetime import datetime
from typing import Literal, Any
from app.schemas.market import Interval, Adjust
from typing import Final

class PositionSizing(BaseModel):
    """Position sizing configuration for trades.
    
    Future support planned for:
    - use_all_capital: Use all available capital per trade (current)
    - fixed_amount: Fixed dollar amount per trade
    - percentage: Percentage of portfolio per trade
    """
    type: Literal["use_all_capital"] = "use_all_capital"

class StrategyCommonParams(BaseModel):
    """Base parameters inherited by all signal-based strategies."""
    model_config = {"extra": "forbid"}
    
    commission_bps: float = Field(0.0, description="Round-trip commission in basis points (1 bps = 0.01%)")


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
    # Commission bookkeeping (optional)
    entry_commission: float | None = None
    exit_commission: float | None = None
    total_commission: float | None = None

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
    # positionSizing is optional; default sizing behavior is 'use_all_capital'
    positionSizing: PositionSizing | None = None
    slippagePct: float | None = None
    commissionPerTrade: float | None = None
    response_tz: str | None = "Asia/Kolkata"

    @field_validator('strategy')
    @classmethod
    def validate_strategy_params(cls, v):
        # All strategies are now signal-based
        return v

class BacktestResultOut(BaseModel):
    trades: list[Trade]
    equitySeries: list[EquityPoint]
    metrics: Metrics
    summaryCsv: str | None = None
    errors: list[str] | None = None
    # Backtest payload now uses stateless indicator delivery.
    # Include OHLCV rows so the UI can compute series using `/indicators/compute`.
    ohlcvRows: list[Any] | None = None
    # Lightweight metadata for captured indicators keyed by stable key.
    # { key: { id, params, kind, yAxis, length } }
    indicatorMeta: dict[str, Any] | None = None
    indicatorErrors: list[str] | None = None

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
}
