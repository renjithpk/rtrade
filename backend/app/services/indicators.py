from __future__ import annotations

from typing import Tuple, Any, cast, TypedDict, Optional, Type, Mapping
from datetime import datetime
import inspect

from app.schemas.indicators import (
    OHLCVRow,
    IndicatorInstance,
    IndicatorLine,
    IndicatorResult,
    IndicatorsComputeResponse,
    ErrorItem,
    SMAParams,
    EMAParams,
    BollingerParams,
    ATRParams,
    KCParams,
    SupertrendParams,
    VWAPParams,
    WMAParams,
    HMAParams,
    TEMAParams,
    VWMAParams,
    RSIParams,
    MACDParams,
    ADXParams,
    StochParams,
    CCIParams,
    WILLRParams,
    MFIParams,
    OBVParams,
    ROCParams,
    CatalogModel,
    IndicatorEntryModel,
)
from pydantic import ValidationError
from pydantic import BaseModel

import pandas as _pd  # type: ignore
import pandas_ta as _ta  # type: ignore
import hashlib
import json


# TypedDicts for get_catalog() output
class ParamsSchema(TypedDict, total=False):
    type: str
    required: list[str]
    properties: dict


class IndicatorEntry(TypedDict, total=False):
    id: str
    name: str
    kind: str
    yAxis: str
    lines: int
    defaults: dict
    paramsSchema: ParamsSchema


class Catalog(TypedDict):
    catalogVersion: str
    indicators: list[IndicatorEntry]


def _sma(closes: list[float], period: int) -> list[float | None]:
    s = _pd.Series(closes, dtype=float)
    y = _ta.sma(s, length=period)
    if y is None:
        return cast(list[float | None], [None] * len(closes))
    return [None if _pd.isna(v) else float(v) for v in y.tolist()]


def _ema(closes: list[float], period: int) -> list[float | None]:
    s = _pd.Series(closes, dtype=float)
    y = _ta.ema(s, length=period)
    if y is None:
        return cast(list[float | None], [None] * len(closes))
    return [None if _pd.isna(v) else float(v) for v in y.tolist()]


def _bollinger(closes: list[float], period: int, mult: float) -> Tuple[list[float | None], list[float | None], list[float | None]]:
    s = _pd.Series(closes, dtype=float)
    from typing import Any, cast
    bb = _ta.bbands(s, length=period, std=cast(Any, mult))
    if bb is None or bb.empty:
        n = len(closes)
        return (
            cast(list[float | None], [None] * n),
            cast(list[float | None], [None] * n),
            cast(list[float | None], [None] * n),
        )
    low = bb.get(bb.columns[0])
    mid = bb.get(bb.columns[1])
    up = bb.get(bb.columns[2])
    def tolist(ser: _pd.Series | None) -> list[float | None]:
        if ser is None:
            # mypy/pyright infer [None] as list[None]; cast to the annotated union type
            return cast(list[float | None], [None] * len(closes))
        return [None if _pd.isna(v) else float(v) for v in ser.tolist()]

    return tolist(mid), tolist(up), tolist(low)


def _pick_price(rows: list[OHLCVRow], price_field: str | None) -> list[float]:
    # default to close; allow "ac" when present
    if price_field == "ac":
        return [float(r.ac if r.ac is not None else r.c) for r in rows]
    return [float(r.c) for r in rows]





class IndicatorSpec(TypedDict, total=False):
    fn: str
    mode: str
    kind: str
    yAxis: str


_REGISTRY: dict[str, IndicatorSpec] = {
    # overlays
    "sma": {"fn": "sma", "mode": "series", "kind": "overlay", "yAxis": "price"},
    "ema": {"fn": "ema", "mode": "series", "kind": "overlay", "yAxis": "price"},
    "bb": {"fn": "bbands", "mode": "series", "kind": "overlay", "yAxis": "price"},
    "atr": {"fn": "atr", "mode": "hlc", "kind": "overlay", "yAxis": "price"},
    "vwap": {"fn": "vwap", "mode": "hlcv", "kind": "overlay", "yAxis": "price"},
    "kc": {"fn": "kc", "mode": "hlc", "kind": "overlay", "yAxis": "price"},
    "supertrend": {"fn": "supertrend", "mode": "hlc", "kind": "overlay", "yAxis": "price"},
    # oscillators
    "rsi": {"fn": "rsi", "mode": "series", "kind": "oscillator", "yAxis": "separate"},
    "macd": {"fn": "macd", "mode": "series", "kind": "oscillator", "yAxis": "separate"},
    "adx": {"fn": "adx", "mode": "hlc", "kind": "oscillator", "yAxis": "separate"},
    "stoch": {"fn": "stoch", "mode": "hlc", "kind": "oscillator", "yAxis": "separate"},
    "cci": {"fn": "cci", "mode": "hlc", "kind": "oscillator", "yAxis": "separate"},
    # more overlays
    "wma": {"fn": "wma", "mode": "series", "kind": "overlay", "yAxis": "price"},
    "hma": {"fn": "hma", "mode": "series", "kind": "overlay", "yAxis": "price"},
    "tema": {"fn": "tema", "mode": "series", "kind": "overlay", "yAxis": "price"},
    "vwma": {"fn": "vwma", "mode": "series", "kind": "overlay", "yAxis": "price"},
    # momentum/oscillators
    "willr": {"fn": "willr", "mode": "hlc", "kind": "oscillator", "yAxis": "separate"},
    "mfi": {"fn": "mfi", "mode": "hlcv", "kind": "oscillator", "yAxis": "separate"},
    "obv": {"fn": "obv", "mode": "series", "kind": "oscillator", "yAxis": "separate"},
    "roc": {"fn": "roc", "mode": "series", "kind": "oscillator", "yAxis": "separate"},
}

# mapping from indicator id to optional Pydantic params model
MODEL_MAP: dict[str, type[BaseModel]] = {
    "sma": SMAParams,
    "ema": EMAParams,
    "bb": BollingerParams,
    "atr": ATRParams,
    "kc": KCParams,
    "supertrend": SupertrendParams,
    "vwap": VWAPParams,
    "wma": WMAParams,
    "hma": HMAParams,
    "tema": TEMAParams,
    "vwma": VWMAParams,
    "rsi": RSIParams,
    "macd": MACDParams,
    "adx": ADXParams,
    "stoch": StochParams,
    "cci": CCIParams,
    "willr": WILLRParams,
    "mfi": MFIParams,
    "obv": OBVParams,
    "roc": ROCParams,
}

# Alias for parameter dicts used throughout this module. Use a module-level alias
# so static checkers accept it in annotations.
ParamsDict = dict[str, Any]


def _build_df(rows: list[OHLCVRow]) -> tuple[_pd.DataFrame, list[datetime]]:
    data = {
        "open": [float(r.o) for r in rows],
        "high": [float(r.h) for r in rows],
        "low": [float(r.l) for r in rows],
        "close": [float(r.c) for r in rows],
        "volume": [float(r.v) if r.v is not None else float("nan") for r in rows],
    }
    df = _pd.DataFrame(data)
    x = [r.ts for r in rows]
    return df, x


def _translate_params(params: ParamsDict) -> ParamsDict:
    out: ParamsDict = dict(params or {})
    if "period" in out and "length" not in out:
        out["length"] = out.pop("period")
    if "mult" in out and "std" not in out:
        out["std"] = out.pop("mult")
    if "mult" in out and "scalar" not in out:  # for Keltner Channels
        out.setdefault("scalar", out["mult"])  # harmless if unused
    if "multiplier" in out and "mult" not in out:
        out.setdefault("mult", out["multiplier"])  # supertrend alias
    out.pop("priceField", None)  # handled separately
    return out


def _call_ta(fn_name: str, mode: str, df: _pd.DataFrame, close_series: _pd.Series, params: Mapping[str, Any]):
    fn = getattr(_ta, fn_name, None)
    if fn is None:
        raise ValueError(f"Indicator function not found: {fn_name}")
    sig = inspect.signature(fn)
    kwargs: dict[str, Any] = {}
    # wire series inputs if function expects them
    if "close" in sig.parameters:
        kwargs["close"] = close_series
    if "high" in sig.parameters:
        kwargs["high"] = df["high"]
    if "low" in sig.parameters:
        kwargs["low"] = df["low"]
    if "open_" in sig.parameters:
        kwargs["open_"] = df["open"]
    if "volume" in sig.parameters:
        kwargs["volume"] = df["volume"]
    # user params
    kwargs.update(params)
    return fn(**kwargs)


def _series_from_rows(rows: list[OHLCVRow], price_field: str) -> _pd.Series:
    closes = _pick_price(rows, price_field)
    return _pd.Series(closes, dtype=float)


def compute_indicator_registry(df: _pd.DataFrame, x: list[datetime], rows: list[OHLCVRow], inst: IndicatorInstance) -> tuple[IndicatorResult | None, ErrorItem | None]:
    cfg: Optional[IndicatorSpec] = _REGISTRY.get(inst.id)
    if not cfg:
        return None, ErrorItem(key=inst.key, code="unknown_indicator", message=f"Unknown indicator id: {inst.id}")

    # Strict runtime validation of indicator params using per-indicator Pydantic models.
    # This enforces required fields and rejects unknown extras (no BC shims).
    # Use ParamsDict alias here to make future migration straightforward
    validated_params: ParamsDict = dict(inst.params or {})
    model_type = MODEL_MAP.get(inst.id)
    if model_type is not None:
        try:
            # Validate and get a normalized dict (fills defaults, coerces types)
            model_instance = model_type.model_validate(validated_params)
            validated_params = model_instance.model_dump()
            # Reject unknown extra keys not declared on the model
            allowed = set(model_type.model_fields.keys())
            extras = set(inst.params.keys()) - allowed
            if extras:
                raise ValueError(f"Unknown params for indicator '{inst.id}': {sorted(list(extras))}")
        except ValidationError as ve:
            return None, ErrorItem(key=inst.key, code="invalid_params", message=str(ve))
        except Exception as e:
            return None, ErrorItem(key=inst.key, code="invalid_params", message=str(e))

    # Use validated params (may include defaults); handle priceField separately
    price_field = str(validated_params.get("priceField", "c")).lower()
    close_series = _series_from_rows(rows, price_field)
    params = _translate_params(validated_params)

    try:
        fn_name = cfg.get("fn")
        if not fn_name:
            raise ValueError("Indicator spec missing 'fn' entry")
        res = _call_ta(fn_name, cfg.get("mode", "series"), df, close_series, params)
        lines: list[IndicatorLine] = []
        if res is None:
            res = _pd.Series([float("nan")] * len(x))

        # Compute deterministic seriesId from timestamps + params for client caching/dedupe
        try:
            x_iso = [str(v) for v in x]
            hash_input = json.dumps({"x": x_iso, "params": {**validated_params, "priceField": price_field}}, sort_keys=True, separators=(',', ':'), default=str)
            series_id = hashlib.sha256(hash_input.encode('utf-8')).hexdigest()
        except Exception:
            series_id = None

        # helper: deterministic style per-line using series_id + line name
        def _token_int(seed: str | None, key: str) -> int:
            if not seed:
                seed = f"{inst.key}:{inst.id}"
            h = hashlib.sha256((seed + '::' + key).encode('utf-8')).digest()
            # use first 4 bytes for an int
            return int.from_bytes(h[:4], 'big')

        def _style_for_line(seed: str | None, name: str, idx: int) -> dict:
            t = _token_int(seed, name or str(idx))
            # color: HSL-based deterministic
            hue = t % 360
            sat = 65
            light = 45
            color = f"hsl({hue},{sat}%,{light}%)"
            # dash pattern: primary solid, others alternate
            if idx == 0:
                dash = "solid"
                width = 2
            else:
                dash = "dash" if (t % 2 == 0) else "dot"
                width = 1
            return {"color": color, "dash": dash, "width": width}

        if isinstance(res, _pd.Series):
            y = [None if _pd.isna(v) else float(v) for v in res.tolist()]
            name = f"{inst.id.upper()} {params.get('length') or params.get('fast') or ''}".strip()
            style = _style_for_line(series_id, name, 0)
            lines.append(IndicatorLine(name=name, y=y, color=style.get('color'), dash=style.get('dash'), width=style.get('width')))
        else:
            # DataFrame: one line per column
            for idx, col in enumerate(res.columns):
                ser = res[col]
                y = [None if _pd.isna(v) else float(v) for v in ser.tolist()]
                style = _style_for_line(series_id, str(col), idx)
                lines.append(IndicatorLine(name=str(col), y=y, color=style.get('color'), dash=style.get('dash'), width=style.get('width')))

        # Compute deterministic seriesId from timestamps + params for client caching/dedupe
        try:
            x_iso = [str(v) for v in x]
            hash_input = json.dumps({"x": x_iso, "params": {**inst.params, "priceField": price_field}}, sort_keys=True, separators=(',', ':'), default=str)
            series_id = hashlib.sha256(hash_input.encode('utf-8')).hexdigest()
        except Exception:
            series_id = None

        result = IndicatorResult(
            id=inst.id,
            params={**validated_params, "priceField": price_field},
            kind=cfg.get("kind", "overlay"),
            yAxis=cfg.get("yAxis", "price"),
            x=x,
            lines=lines,
            seriesId=series_id,
        )
        return result, None
    except Exception as e:
        return None, ErrorItem(key=inst.key, code="invalid_params", message=str(e))


def compute(rows: list[OHLCVRow], instances: list[IndicatorInstance]) -> IndicatorsComputeResponse:
    df, x = _build_df(rows)
    out: dict[str, IndicatorResult] = {}
    errors: list[ErrorItem] = []
    for inst in instances:
        res, err = compute_indicator_registry(df, x, rows, inst)
        if res:
            out[inst.key] = res
        if err:
            errors.append(err)
    return IndicatorsComputeResponse(indicators=out, errors=errors or None)


def get_catalog() -> CatalogModel:
    """Return a compact catalog of built-in indicators and their param schemas."""
    catalog_dict = {
        "catalogVersion": "2",
        "indicators": []  # will contain IndicatorEntryModel-compatible dicts
    }
    add = cast(list[dict], catalog_dict["indicators"]).append

    # prefer the module-level MODEL_MAP when available
    model_map = MODEL_MAP

    def sch(title: str, props: dict, required: list[str] | None = None, defaults: dict | None = None, kind: str = "overlay", yAxis: str = "price", lines: int = 1, id: str = "", name: str = ""):
        # Prefer Pydantic JSON schema when available, but normalize it so
        # callers (and rjsf on the frontend) never receive null for
        # `required` or `properties` which breaks default computation.
        if id and id in model_map and model_map[id] is not None:
            raw = cast(dict, model_map[id].model_json_schema())
            # ensure we provide a simple object schema compatible with rjsf expectations
            rs_required = raw.get("required") or []
            rs_properties = raw.get("properties") or {}
            rs_type = raw.get("type") or "object"
            params_schema: ParamsSchema = {"type": rs_type, "required": list(rs_required), "properties": dict(rs_properties)}
        else:
            params_schema = {"type": "object", "required": required or [], "properties": props}
        entry: dict = {
            "id": id,
            "name": name or title,
            "kind": kind,
            "yAxis": yAxis,
            "lines": lines,
            "defaults": defaults or {},
            "paramsSchema": params_schema,
        }
        add(entry)

    # overlays
    sch(
        id="sma", name="Simple Moving Average", title="SMA",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 20, "priceField": "c"}, lines=1
    )
    sch(
        id="ema", name="Exponential Moving Average", title="EMA",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 20, "priceField": "c"}, lines=1
    )
    sch(
        id="bb", name="Bollinger Bands", title="BB",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "mult": {"type": "number", "minimum": 0, "maximum": 10, "default": 2}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period", "mult"], defaults={"period": 20, "mult": 2, "priceField": "c"}, lines=3
    )
    sch(
        id="atr", name="Average True Range", title="ATR",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 14}},
        required=["period"], defaults={"period": 14}, lines=1
    )
    sch(
        id="kc", name="Keltner Channels", title="KC",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "mult": {"type": "number", "minimum": 0, "maximum": 10, "default": 2}},
        required=["period", "mult"], defaults={"period": 20, "mult": 2}, lines=3
    )
    sch(
        id="supertrend", name="Supertrend", title="Supertrend",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 10}, "mult": {"type": "number", "minimum": 0, "maximum": 10, "default": 3}},
        required=["period", "mult"], defaults={"period": 10, "mult": 3}, lines=2
    )
    sch(
        id="vwap", name="VWAP", title="VWAP",
        props={}, required=[], defaults={}, lines=1
    )

    sch(
        id="wma", name="Weighted Moving Average", title="WMA",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 20, "priceField": "c"}, lines=1
    )
    sch(
        id="hma", name="Hull Moving Average", title="HMA",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 20, "priceField": "c"}, lines=1
    )
    sch(
        id="tema", name="Triple EMA (TEMA)", title="TEMA",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 20, "priceField": "c"}, lines=1
    )
    sch(
        id="vwma", name="Volume-Weighted MA", title="VWMA",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 20, "priceField": "c"}, lines=1
    )

    # oscillators
    sch(
        id="rsi", name="Relative Strength Index", title="RSI",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 14}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 14, "priceField": "c"}, kind="oscillator", yAxis="separate", lines=1
    )
    sch(
        id="macd", name="MACD", title="MACD",
        props={"fast": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 12}, "slow": {"type": "integer", "minimum": 2, "maximum": 10000, "default": 26}, "signal": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 9}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["fast", "slow", "signal"], defaults={"fast": 12, "slow": 26, "signal": 9, "priceField": "c"}, kind="oscillator", yAxis="separate", lines=3
    )
    sch(
        id="adx", name="ADX", title="ADX",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 14}},
        required=["period"], defaults={"period": 14}, kind="oscillator", yAxis="separate", lines=1
    )
    sch(
        id="stoch", name="Stochastic", title="Stochastic",
        props={"k": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 14}, "d": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 3}, "smooth_k": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 3}},
        required=["k"], defaults={"k": 14, "d": 3, "smooth_k": 3}, kind="oscillator", yAxis="separate", lines=2
    )
    sch(
        id="cci", name="CCI", title="CCI",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 20}},
        required=["period"], defaults={"period": 20}, kind="oscillator", yAxis="separate", lines=1
    )

    sch(
        id="willr", name="Williams %R", title="WILLR",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 14}},
        required=["period"], defaults={"period": 14}, kind="oscillator", yAxis="separate", lines=1
    )
    sch(
        id="mfi", name="Money Flow Index", title="MFI",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 14}},
        required=["period"], defaults={"period": 14}, kind="oscillator", yAxis="separate", lines=1
    )
    sch(
        id="obv", name="On Balance Volume", title="OBV",
        props={"priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=[], defaults={"priceField": "c"}, kind="oscillator", yAxis="separate", lines=1
    )
    sch(
        id="roc", name="Rate of Change", title="ROC",
        props={"period": {"type": "integer", "minimum": 1, "maximum": 10000, "default": 12}, "priceField": {"type": "string", "enum": ["c", "ac"], "default": "c"}},
        required=["period"], defaults={"period": 12, "priceField": "c"}, kind="oscillator", yAxis="separate", lines=1
    )

    # Construct IndicatorEntryModel items so static checkers see the concrete types
    entries = [IndicatorEntryModel(**cast(dict, e)) for e in catalog_dict["indicators"]]
    return CatalogModel(catalogVersion=cast(str, catalog_dict["catalogVersion"]), indicators=entries)
