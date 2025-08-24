from pydantic import BaseModel, Field
from datetime import datetime

class SMACrossParams(BaseModel):
    symbol: str
    cash: float = Field(100000, ge=0)
    fast: int = Field(10, ge=1)
    slow: int = Field(30, ge=2)
    commission_bps: float = 0.0
    stake: int = Field(1, ge=1)
    start: datetime | None = None
    end: datetime | None = None

class EquityPoint(BaseModel):
    ts: datetime
    equity: float

class BacktestResult(BaseModel):
    params: SMACrossParams
    equity: list[EquityPoint]
    trades: list[dict] = []  # we can type this later
