from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field


class OHLCVRow(BaseModel):
    ts: datetime
    o: float
    h: float
    l: float
    c: float
    v: float | None = None
    ac: float | None = Field(default=None, description="Adjusted close, optional")


class IndicatorStyle(BaseModel):
    color: str | None = None
    dash: str | None = None
    width: int | None = None


class IndicatorInstance(BaseModel):
    key: str = Field(description="Stable unique key for this instance")
    id: str = Field(description="Indicator id, e.g. 'sma' | 'ema' | 'bb'")
    params: dict[str, Any] = Field(default_factory=dict)
    style: IndicatorStyle | None = None


class IndicatorLine(BaseModel):
    name: str
    y: list[float | None]
    color: str | None = None
    dash: str | None = None
    width: int | None = None


class IndicatorResult(BaseModel):
    id: str
    params: dict[str, Any]
    kind: str = "overlay"  # overlay | oscillator (future)
    yAxis: str = "price"    # price | separate | percent (hint)
    x: list[datetime]
    lines: list[IndicatorLine]
    seriesId: str | None = None


class IndicatorsComputeRequest(BaseModel):
    version: int | None = Field(default=1)
    rows: list[OHLCVRow]
    indicators: list[IndicatorInstance]
    response_tz: str | None = Field(default=None, description="Rows are expected in desired tz; kept for parity")


class ErrorItem(BaseModel):
    key: str | None = None
    code: str
    message: str


class IndicatorsComputeResponse(BaseModel):
    version: int = 1
    indicators: dict[str, IndicatorResult]
    errors: list[ErrorItem] | None = None
