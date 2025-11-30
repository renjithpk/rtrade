"""Framework schemas for backtest system.

This module contains only framework-level schemas that are stable and should not 
change when adding new strategies. Strategy-specific parameter classes should be 
defined in their respective strategy files to maintain separation between framework 
and strategy implementations.

Framework principle: Strategies are independent plugins that should not require
modifications to the core framework.
"""

from __future__ import annotations

from pydantic import BaseModel, Field, field_validator, model_validator
from datetime import datetime
from enum import Enum
from typing import Literal, Any
from typing import TypedDict
from app.schemas.market import Interval, Adjust, OHLCVRow
from app.schemas.indicators import IndicatorMeta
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

    @staticmethod
    def _ensure_no_list_range_chars(obj: Any, *, ctx: str) -> None:
        """Reject strings containing ',' or ':' to avoid future shorthand conflicts.

        Applies recursively for dicts/lists.
        """
        if isinstance(obj, str):
            if ("," in obj) or (":" in obj):
                raise ValueError(
                    f"Invalid parameter value in {ctx}: strings must not contain ',' or ':' (got: {obj!r}). "
                    "These characters are reserved for sweep shorthand. Use typed values instead."
                )
        elif isinstance(obj, dict):
            for k, v in obj.items():
                StrategySpec._ensure_no_list_range_chars(v, ctx=f"{ctx}.{k}")
        elif isinstance(obj, list):
            for i, v in enumerate(obj):
                StrategySpec._ensure_no_list_range_chars(v, ctx=f"{ctx}[{i}]")

    @field_validator("params")
    @classmethod
    def validate_params_no_list_range_chars(cls, value: dict[str, Any]):
        # Validate all string values in params (recursively)
        cls._ensure_no_list_range_chars(value, ctx="strategy.params")
        return value


# Param expression models (typed) -------------------------------------------------
class ListExpr(BaseModel):
    kind: Literal["list"] = "list"
    """Explicit list of parameter values. Use numbers for numeric parameters."""
    values: list[Any]


class RangeExpr(BaseModel):
    kind: Literal["range"] = "range"
    """Numeric range expression. start and stop are inclusive. step defaults to 1."""
    start: float
    stop: float
    step: float = 1.0


class SingleExpr(BaseModel):
    kind: Literal["value"] = "value"
    """Single parameter value; treated as a singleton list during expansion."""
    value: Any


ParamExpr = ListExpr | RangeExpr | SingleExpr



class BatchStrategySpec(BaseModel):
    """Strategy descriptor for batch backtests.

    `defaults` provides shared params merged into every entry in `paramsList`
    (caller-supplied values in `paramsList` win on conflict).
    """

    template: str
    # Caller provides parameter expressions in `params` to compactly describe
    # parameter ranges/lists which the server will expand into a concrete params list.
    # `params` is the canonical, typed parameter expression mapping.
    defaults: dict[str, Any] = Field(default_factory=dict)
    # Canonical typed param-expr mapping OR explicit paramsList for callers that
    # prefer to enumerate each run. Both are accepted; `expand_params_expr` will
    # prefer `paramsList` when provided.
    params: dict[str, ParamExpr] | None = None
    paramsList: list[dict[str, Any]] | None = None

    # Server-side safety limit for expansion; callers can request larger via server config
    EXPANSION_LIMIT: int = 2000

    # Example payload (used by docs/README) showing canonical typed forms for params
    EXAMPLE: dict = {
        "template": "sma-crossover",
        "params": {
            "fast": {"kind": "range", "start": 5, "stop": 10, "step": 1},
            "slow": {"kind": "list", "values": [20, 30]},
            "tag": {"kind": "value", "value": "A"},
        },
        "defaults": {"commission_bps": 5},
    }

    @field_validator("params")
    @classmethod
    def validate_params_shape(cls, value: dict[str, Any]):
        """Basic shape validation for `params` mapping.

        With typed ParamExpr, Pydantic will validate shapes; this hook exists
        to keep a consistent place for future checks.
        """
        return value

    @model_validator(mode="before")
    def normalize_params_shorthand(cls, values: dict[str, Any]):
        # If caller provided explicit paramsList (legacy shape), accept as-is
        if "paramsList" in values and values.get("paramsList") is not None:
            pl = values.get("paramsList")
            if not isinstance(pl, list):
                raise ValueError("paramsList must be an array of parameter objects")
            # Validate reserved chars in each entry
            for i, entry in enumerate(pl):
                StrategySpec._ensure_no_list_range_chars(entry, ctx=f"paramsList[{i}]")
            return values

        # Normalize shorthand shapes into typed ParamExpr models for `params`
        exprs = values.get("params")
        if exprs is None:
            return values

        if not isinstance(exprs, dict):
            raise ValueError("params must be an object mapping param->expression")

        normalized: dict[str, ParamExpr] = {}
        for k, v in exprs.items():
            # list shorthand -> ListExpr
            if isinstance(v, list):
                # ensure no reserved chars
                StrategySpec._ensure_no_list_range_chars(v, ctx=f"params.{k}")
                normalized[k] = ListExpr(values=v)
            # dict with 'range' key -> RangeExpr
            elif isinstance(v, dict) and "range" in v:
                rng = v["range"]
                if not isinstance(rng, dict):
                    raise ValueError(f"params.{k}.range must be an object")
                if ("start" not in rng) or ("stop" not in rng):
                    raise ValueError(f"params.{k}.range missing start/stop")
                step = rng.get("step", 1)
                normalized[k] = RangeExpr(start=rng["start"], stop=rng["stop"], step=step)
            # dict with 'values' key -> ListExpr (typed form without 'kind')
            elif isinstance(v, dict) and "values" in v:
                StrategySpec._ensure_no_list_range_chars(v["values"], ctx=f"params.{k}")
                normalized[k] = ListExpr(values=v["values"])
            # dict with 'value' key -> SingleExpr
            elif isinstance(v, dict) and "value" in v:
                normalized[k] = SingleExpr(value=v["value"])
            # Accept shorthand range object without a 'range' wrapper: check start/stop
            elif isinstance(v, dict) and ("start" in v and "stop" in v):
                step = v.get("step", 1)
                normalized[k] = RangeExpr(start=v["start"], stop=v["stop"], step=step)
            # Already typed models (if caller provided) - accept as-is
            elif isinstance(v, (ListExpr, RangeExpr, SingleExpr)):
                normalized[k] = v
            else:
                raise ValueError(f"Unsupported params expression type for {k}: {type(v)}")

        values["params"] = normalized
        return values

    def expand_params_expr(self) -> list[dict[str, Any]]:
        """Expand `params` into a concrete `paramsList`.

        Returns a list of param dicts. Enforces EXPANSION_LIMIT to avoid combinatorial explosion.
        """
        # If caller provided explicit paramsList, use it (after merging defaults)
        if getattr(self, "paramsList", None) is not None:
            pl = self.paramsList or []
            if not pl:
                raise ValueError("paramsList must contain at least one entry")
            if len(pl) > self.EXPANSION_LIMIT:
                raise ValueError(f"paramsList has {len(pl)} entries exceeding limit {self.EXPANSION_LIMIT}")
            combos = [{**self.defaults, **entry} for entry in pl]
            return combos

        if not self.params:
            raise ValueError("params must be provided and non-empty")

        # Build list of value lists for each parameter
        keys: list[str] = []
        value_lists: list[list[Any]] = []
        for k, expr in self.params.items():
            keys.append(k)
            # Expr is a parsed ParamExpr (ListExpr or RangeExpr or SingleExpr)
            if isinstance(expr, ListExpr):
                value_lists.append(expr.values)
            elif isinstance(expr, RangeExpr):
                start = expr.start
                stop = expr.stop
                step = expr.step
                # Support integer stepping primarily; if floats provided, generate with numeric steps
                vals = []
                # Use safe numeric iteration
                cur = start
                # Protect against infinite loops with bad steps
                if step == 0:
                    raise ValueError(f"params.{k}.range.step must be non-zero")
                if step > 0:
                    cond = lambda c: c <= stop
                else:
                    cond = lambda c: c >= stop
                # Iterate with a limit guard
                guard = 0
                while cond(cur):
                    vals.append(cur)
                    cur = cur + step
                    guard += 1
                    if guard > 1000000:
                        raise ValueError(f"params.{k}.range iteration exceeded guard limit")
                value_lists.append(vals)
            elif isinstance(expr, SingleExpr):
                value_lists.append([expr.value])

        # Compute Cartesian product size and enforce limit
        combo_count = 1
        for lst in value_lists:
            combo_count *= max(1, len(lst))
            if combo_count > self.EXPANSION_LIMIT:
                raise ValueError(f"params expands to {combo_count} combinations, exceeding limit {self.EXPANSION_LIMIT}")

        # Build combinations
        from itertools import product

        combos: list[dict[str, Any]] = []
        for prod in product(*value_lists):
            d = dict(zip(keys, prod))
            # Merge defaults (defaults win only where params missing)
            merged = {**self.defaults, **d}
            combos.append(merged)

        return combos

    @field_validator("defaults")
    @classmethod
    def validate_defaults_no_list_range_chars(cls, value: dict[str, Any]):
        StrategySpec._ensure_no_list_range_chars(value, ctx="strategy.defaults")
        return value


class BatchBacktestRequest(BaseModel):
    symbol: str
    interval: Interval = Interval.d1
    adjust: Adjust = Adjust.split
    startDate: datetime | None = None
    endDate: datetime | None = None
    initialCapital: float = Field(100000, ge=0)
    positionSizing: PositionSizing | None = None
    response_tz: str | None = "Asia/Kolkata"
    includeDetails: bool = False
    topN: int | None = Field(default=None, ge=1)
    strategy: BatchStrategySpec


class BatchBacktestRun(BaseModel):
    params: dict[str, Any]
    metrics: Metrics | None = None
    trades: list[Trade] | None = None
    equitySeries: list[EquityPoint] | None = None
    errors: list[str] | None = None


class BatchBacktestSummaryEntry(BaseModel):
    rank: int
    params: dict[str, Any]
    metrics: Metrics | None = None


class BatchBacktestResponse(BaseModel):
    summary: list[BatchBacktestSummaryEntry]
    results: list[BatchBacktestRun] | None = None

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
    # Typed explicitly to the canonical OHLCVRow model so OpenAPI/docs generators
    # render a proper schema instead of an untyped array.
    ohlcvRows: list[OHLCVRow] | None = None
    # Lightweight metadata for captured indicators keyed by stable key.
    # { key: { id, params, kind, yAxis, length } }
    # Keep as plain mapping of dicts to match existing UI/tests expectations.
    indicatorMeta: dict[str, dict] | None = None
    indicatorErrors: list[str] | None = None


class ExecutorResult(TypedDict):
    """TypedDict for internal executor return value.

    Mirrors the minimal fields used by executors/backtest runners and
    can be mapped to `BacktestResultOut` when preparing API responses.
    """
    trades: list[Trade]
    equity: list[EquityPoint]
    final_cash: float
    final_shares: int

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


class JobStatus(str, Enum):
    pending = "pending"
    running = "running"
    completed = "completed"
    failed = "failed"
    cancelled = "cancelled"


class BacktestJobStatus(BaseModel):
    jobId: str
    status: JobStatus
    createdAt: datetime
    startedAt: datetime | None = None
    finishedAt: datetime | None = None
    result: BacktestResultOut | None = None
    error: str | None = None


class SweepJobStatus(BaseModel):
    jobId: str
    status: JobStatus
    createdAt: datetime
    startedAt: datetime | None = None
    finishedAt: datetime | None = None
    result: BatchBacktestResponse | None = None
    error: str | None = None

