from __future__ import annotations

from datetime import datetime
from typing import Any, Annotated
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
    # yAxis: semantic hint for the UI. Possible values:
    #  - price: overlay on price scale
    #  - separate: separate linear axis (oscillators)
    #  - percent: percentage axis (0-100)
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


class IndicatorMeta(BaseModel):
    id: str
    params: dict[str, Any]
    kind: str = "overlay"
    yAxis: str = "price"
    length: int = 1
    seriesId: str | None = None
    style: IndicatorStyle | None = None


# Per-indicator parameter models (used to generate richer schemas in the catalog)
class SMAParams(BaseModel):
    period: int = Field(20, ge=1, description="Window length")
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c", description="Price field to use")


class EMAParams(BaseModel):
    period: int = Field(20, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class BollingerParams(BaseModel):
    period: int = Field(20, ge=1)
    mult: float = Field(2.0, ge=0.0)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class ATRParams(BaseModel):
    period: int = Field(14, ge=1)


class KCParams(BaseModel):
    period: int = Field(20, ge=1)
    mult: float = Field(2.0, ge=0.0)


class SupertrendParams(BaseModel):
    period: int = Field(10, ge=1)
    mult: float = Field(3.0, ge=0.0)


class VWAPParams(BaseModel):
    # VWAP has no parameters in our catalog
    pass


class WMAParams(BaseModel):
    period: int = Field(20, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class HMAParams(BaseModel):
    period: int = Field(20, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class TEMAParams(BaseModel):
    period: int = Field(20, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class VWMAParams(BaseModel):
    period: int = Field(20, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class RSIParams(BaseModel):
    period: int = Field(14, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class MACDParams(BaseModel):
    fast: int = Field(12, ge=1)
    slow: int = Field(26, ge=2)
    signal: int = Field(9, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class ADXParams(BaseModel):
    period: int = Field(14, ge=1)


class StochParams(BaseModel):
    k: int = Field(14, ge=1)
    d: int = Field(3, ge=1)
    smooth_k: int = Field(3, ge=1)


class CCIParams(BaseModel):
    period: int = Field(20, ge=1)


class WILLRParams(BaseModel):
    period: int = Field(14, ge=1)


class MFIParams(BaseModel):
    period: int = Field(14, ge=1)


class OBVParams(BaseModel):
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


class ROCParams(BaseModel):
    period: int = Field(12, ge=1)
    priceField: Annotated[str, Field(pattern="^(c|ac)$")] = Field("c")


# Catalog output models
class ParamsSchemaModel(BaseModel):
    type: str | None = None
    required: list[str] | None = None
    properties: dict | None = None


class IndicatorEntryModel(BaseModel):
    id: str
    name: str
    kind: str | None = None
    yAxis: str | None = None
    lines: int | None = None
    defaults: dict | None = None
    paramsSchema: ParamsSchemaModel | dict | None = None


class CatalogModel(BaseModel):
    catalogVersion: str
    indicators: list[IndicatorEntryModel]
