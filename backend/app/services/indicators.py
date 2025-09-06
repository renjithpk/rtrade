from __future__ import annotations

from typing import Tuple

from app.schemas.indicators import (
    OHLCVRow,
    IndicatorInstance,
    IndicatorLine,
    IndicatorResult,
    IndicatorsComputeResponse,
    ErrorItem,
)

import pandas as _pd  # type: ignore
import pandas_ta as _ta  # type: ignore


def _sma(closes: list[float], period: int) -> list[float | None]:
    s = _pd.Series(closes, dtype=float)
    y = _ta.sma(s, length=period)
    # pandas-ta returns NaN for warm-up; convert to None
    return [None if _pd.isna(v) else float(v) for v in y.tolist()]


def _ema(closes: list[float], period: int) -> list[float | None]:
    s = _pd.Series(closes, dtype=float)
    y = _ta.ema(s, length=period)
    return [None if _pd.isna(v) else float(v) for v in y.tolist()]


def _bollinger(closes: list[float], period: int, mult: float) -> Tuple[list[float | None], list[float | None], list[float | None]]:
    s = _pd.Series(closes, dtype=float)
    bb = _ta.bbands(s, length=period, std=mult)
    if bb is None or bb.empty:
        n = len(closes)
        return [None] * n, [None] * n, [None] * n
    # pandas-ta columns default: BBL, BBM, BBU
    low = bb.get(bb.columns[0])
    mid = bb.get(bb.columns[1])
    up = bb.get(bb.columns[2])
    tolist = lambda ser: [None if _pd.isna(v) else float(v) for v in ser.tolist()]
    return tolist(mid), tolist(up), tolist(low)


def _pick_price(rows: list[OHLCVRow], price_field: str | None) -> list[float]:
    # default to close; allow "ac" when present
    if price_field == "ac":
        return [float(r.ac if r.ac is not None else r.c) for r in rows]
    return [float(r.c) for r in rows]


def compute_indicator(rows: list[OHLCVRow], inst: IndicatorInstance) -> tuple[IndicatorResult | None, ErrorItem | None]:
    price_field = str(inst.params.get("priceField", "c")).lower() if isinstance(inst.params, dict) else "c"
    closes = _pick_price(rows, price_field)
    x = [r.ts for r in rows]

    try:
        if inst.id == "sma":
            period = int(inst.params.get("period", 20))
            if period < 1:
                raise ValueError("period must be >= 1")
            y = _sma(closes, period)
            res = IndicatorResult(
                id="sma",
                params={"period": period, "priceField": price_field},
                kind="overlay",
                yAxis="price",
                x=x,
                lines=[
                    IndicatorLine(
                        name=f"SMA {period}",
                        y=y,
                        color=inst.style.color if inst.style else None,
                        dash=inst.style.dash if inst.style else None,
                        width=inst.style.width if inst.style else None,
                    )
                ],
            )
            return res, None

        if inst.id == "ema":
            period = int(inst.params.get("period", 20))
            if period < 1:
                raise ValueError("period must be >= 1")
            y = _ema(closes, period)
            res = IndicatorResult(
                id="ema",
                params={"period": period, "priceField": price_field},
                kind="overlay",
                yAxis="price",
                x=x,
                lines=[
                    IndicatorLine(
                        name=f"EMA {period}",
                        y=y,
                        color=inst.style.color if inst.style else None,
                        dash=inst.style.dash if inst.style else None,
                        width=inst.style.width if inst.style else None,
                    )
                ],
            )
            return res, None

        if inst.id == "bb":
            period = int(inst.params.get("period", 20))
            mult = float(inst.params.get("mult", 2.0))
            if period < 1 or mult < 0:
                raise ValueError("invalid params: period>=1, mult>=0")
            mid, up, low = _bollinger(closes, period, mult)
            res = IndicatorResult(
                id="bb",
                params={"period": period, "mult": mult, "priceField": price_field},
                kind="overlay",
                yAxis="price",
                x=x,
                lines=[
                    IndicatorLine(name=f"BB Upper ({period},{mult})", y=up),
                    IndicatorLine(name=f"BB Middle ({period})", y=mid),
                    IndicatorLine(name=f"BB Lower ({period},{mult})", y=low),
                ],
            )
            return res, None

        return None, ErrorItem(key=inst.key, code="unknown_indicator", message=f"Unknown indicator id: {inst.id}")

    except Exception as e:
        return None, ErrorItem(key=inst.key, code="invalid_params", message=str(e))


def compute(rows: list[OHLCVRow], instances: list[IndicatorInstance]) -> IndicatorsComputeResponse:
    out: dict[str, IndicatorResult] = {}
    errors: list[ErrorItem] = []
    for inst in instances:
        res, err = compute_indicator(rows, inst)
        if res:
            out[inst.key] = res
        if err:
            errors.append(err)
    return IndicatorsComputeResponse(indicators=out, errors=errors or None)


def get_catalog() -> dict:
    """Return a compact catalog of built-in indicators and their param schemas."""
    return {
        "catalogVersion": "1",
        "indicators": [
            {
                "id": "sma",
                "name": "Simple Moving Average",
                "kind": "overlay",
                "yAxis": "price",
                "lines": 1,
                "defaults": {"period": 20, "priceField": "c"},
                "paramsSchema": {
                    "type": "object",
                    "required": ["period"],
                    "properties": {
                        "period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20},
                        "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}
                    }
                }
            },
            {
                "id": "ema",
                "name": "Exponential Moving Average",
                "kind": "overlay",
                "yAxis": "price",
                "lines": 1,
                "defaults": {"period": 20, "priceField": "c"},
                "paramsSchema": {
                    "type": "object",
                    "required": ["period"],
                    "properties": {
                        "period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20},
                        "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}
                    }
                }
            },
            {
                "id": "bb",
                "name": "Bollinger Bands",
                "kind": "overlay",
                "yAxis": "price",
                "lines": 3,
                "defaults": {"period": 20, "mult": 2, "priceField": "c"},
                "paramsSchema": {
                    "type": "object",
                    "required": ["period", "mult"],
                    "properties": {
                        "period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20},
                        "mult": {"type": "number", "minimum": 0, "maximum": 10, "default": 2},
                        "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}
                    }
                }
            },
        ]
    }
