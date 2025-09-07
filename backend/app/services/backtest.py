# app/services/backtest.py
from app.schemas.backtest import (
    BacktestRequest,
    BacktestResultOut,
    Trade,
    EquityPoint,
    Metrics,
)
from app.services.market_data import MarketDataService
from app.strategies.registry import resolve, autodiscover
from app.schemas.market import Interval, Adjust
from app.core.timezone import parse_tz
from app.backtest.backtest_engine import BacktestEngine
from app.backtest.signals import Signal
from app.backtest.executor import BacktestExecutor
from statistics import mean
from datetime import datetime
from math import isnan
from typing import List, Dict, Any, Iterable, cast, Sequence
from app.strategies.base import Bar
from app.backtest.strategy_runner import run_strategy
import inspect
import logging
import hashlib
import json

_logger = logging.getLogger("app.services.backtest")

class BacktestService:
    def __init__(self, market: MarketDataService):
        self.market = market

    def run_generic(self, req: BacktestRequest) -> BacktestResultOut:
        # Resolve strategy via registry and run it generically
        autodiscover()  # ensure strategies are imported
        try:
            spec = resolve(req.strategy.template)
            _logger.debug("resolved spec: %s", getattr(spec, 'name', spec))
        except KeyError:
            return BacktestResultOut(
                trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0), errors=[
                    f"Unknown strategy template: {req.strategy.template}"
                ]
            )

        # Build params model from request
        merged = {
            **(req.strategy.params or {}),
            "symbol": req.symbol,
            "cash": req.initialCapital,
            "start": req.startDate,
            "end": req.endDate,
            "interval": req.interval,
        }
        # Ensure the spec exposes a params_model callable/class
        params_model_cls = getattr(spec, 'params_model', None)
        if params_model_cls is None:
            return BacktestResultOut(
                trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0), errors=[
                    f"Strategy spec {getattr(spec, 'name', '<unknown>')} has no params_model"
                ]
            )
        try:
            params_model = params_model_cls(**merged)
            _logger.debug("built params_model: %s", params_model)
        except Exception as e:
            return BacktestResultOut(
                trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0), errors=[
                    f"Invalid params for template {spec.name}: {e}"
                ]
            )

        # Fetch OHLCV rows (preserve requested tz)
        ohlcv = self.market.ohlcv(
            symbol=params_model.symbol,
            interval=params_model.interval,
            start=params_model.start,
            end=params_model.end,
            adjust=Adjust.split,
            response_tz=req.response_tz or "UTC",
        )
        # We now use OHLCVRow (Pydantic) objects directly as Bars. `ohlcv.rows`
        # is already a list[OHLCVRow], so pass it through to strategies/executor.
        rows = ohlcv.rows

        # All strategies are now signal-based - use execution engine
        adapter = getattr(spec, "adapter", None)
        strategy_inst = None
        raw_signals = None
        if callable(adapter):
            try:
                raw_signals = adapter(params_model, rows)
                _logger.debug("adapter returned raw_signals type=%s", type(raw_signals))
            except Exception as e:
                _logger.exception("adapter raised exception: %s", e)
                return BacktestResultOut(trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0), errors=[f"Adapter error: {e}"])
        else:
            # If a Strategy class is provided, instantiate it and run it
            cls = getattr(spec, "strategy_class", None)
            if cls is not None:
                try:
                    ctor_sig = inspect.signature(cls.__init__)
                    ctor_kwargs: Dict[str, Any] = {}
                    # params_model is expected to be a Pydantic model class validated by the registry
                    pm_dict = params_model.model_dump()
                    for name in list(ctor_sig.parameters.keys()):
                        if name == 'self':
                            continue
                        if name in pm_dict:
                            ctor_kwargs[name] = pm_dict[name]
                    strategy_inst = cls(**ctor_kwargs)

                    # rows are already converted to Bar above; reuse them
                    raw_signals = run_strategy(strategy_inst, cast(Iterable[Bar], rows))
                    _logger.debug("strategy_class produced raw_signals count=%s", len(raw_signals) if hasattr(raw_signals, '__len__') else None)
                except Exception as e:
                    _logger.exception("strategy_class execution failed: %s", e)
                    return BacktestResultOut(trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0), errors=[f"Strategy execution error: {e}"])
            else:
                raw_signals = []
                _logger.debug("no adapter or strategy_class for spec %s; raw_signals empty", getattr(spec, 'name', None))

        # Strict: adapters/strategies MUST return Signal instances (or None).
        signals: List[Signal] = []
        try:
            if raw_signals is None:
                signals = []
            elif isinstance(raw_signals, Signal):
                signals = [raw_signals]
            elif isinstance(raw_signals, list):
                # element must be Signal; reject dicts/other types to surface
                # integrations that still return non-typed payloads.
                for idx, s in enumerate(raw_signals, start=1):
                    if not isinstance(s, Signal):
                        return BacktestResultOut(
                            trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0),
                            errors=[f"Adapter returned non-typed signal at index {idx}: {type(s)}"],
                        )
                signals = list(raw_signals)
            else:
                return BacktestResultOut(trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0), errors=[f"Adapter returned unexpected type for signals: {type(raw_signals)}"])
            _logger.debug("normalized signals count=%d", len(signals))
        except Exception as e:
            return BacktestResultOut(trades=[], equitySeries=[], metrics=Metrics(netProfit=0, totalTrades=0), errors=[f"Invalid signals from adapter: {e}"])
        
        executor = BacktestExecutor(
            initial_capital=req.initialCapital,
            commission_bps=params_model.commission_bps,
            position_sizing=req.positionSizing,
        )

        out = executor.run(signals, rows)
        try:
            _logger.debug("executor.run returned keys=%s", list(out.keys()))
        except Exception:
            pass

        # Strict: executor MUST return typed BacktestTrade instances.
        raw_trades = out.get("trades", []) or []
        trades: list[Trade] = []
        net_pnl = 0.0
        wins = losses = 0
        for i, t in enumerate(raw_trades, start=1):
            if not isinstance(t, Trade):
                # Surface an explicit error to the caller so the integration
                # point that still returns dicts is discovered quickly.
                return BacktestResultOut(
                    trades=[],
                    equitySeries=[],
                    metrics=Metrics(netProfit=0, totalTrades=0),
                    errors=[f"Executor returned non-typed trade at index {i}: {type(t)}"],
                )
            pnl = float(t.pnl or 0.0)
            if pnl > 0:
                wins += 1
            elif pnl < 0:
                losses += 1
            net_pnl += pnl
            trades.append(t)

        # Normalize equity series into typed EquityPoint models so downstream
        # code and the API return a consistent, typed shape.
        raw_equity = out.get("equity", []) or []
        equity_series: list[EquityPoint] = []
        for i, pt in enumerate(raw_equity, start=1):
            if not isinstance(pt, EquityPoint):
                return BacktestResultOut(
                    trades=[],
                    equitySeries=[],
                    metrics=Metrics(netProfit=0, totalTrades=0),
                    errors=[f"Executor returned non-typed equity point at index {i}: {type(pt)}"],
                )
            equity_series.append(pt)
        total_trades = len(trades)
        avg_trade = (net_pnl / total_trades) if total_trades else 0.0
        largest_win = max((t.pnl for t in trades if t.pnl is not None), default=0.0)
        largest_loss = min((t.pnl for t in trades if t.pnl is not None), default=0.0)
        win_rate = (wins / total_trades) if total_trades else 0.0

        # Compute max drawdown and CAGR if equity series is present
        max_dd = None
        cagr = None
        try:
            if equity_series and len(equity_series) > 1:
                # Max drawdown
                peak = float(equity_series[0].equity)
                max_dd_val = 0.0
                for pt in equity_series:
                    val = float(pt.equity or 0.0)
                    if val > peak:
                        peak = val
                    drawdown = (val - peak) / peak if peak else 0.0
                    if drawdown < max_dd_val:
                        max_dd_val = drawdown
                max_dd = abs(max_dd_val)
                # CAGR
                start_val = float(equity_series[0].equity) or 0.0
                end_val = float(equity_series[-1].equity) or 0.0
                start_ts = equity_series[0].ts
                end_ts = equity_series[-1].ts
                if hasattr(start_ts, "timestamp") and hasattr(end_ts, "timestamp") and start_val > 0 and end_val > 0:
                    years = max((end_ts - start_ts).days / 365.25, 0.0001)
                    cagr = (end_val / start_val) ** (1 / years) - 1 if years > 0 else None
        except Exception:
            max_dd = None
            cagr = None

        metrics = Metrics(
            netProfit=float(net_pnl),
            maxDrawdown=max_dd,
            winRate=float(win_rate),
            totalTrades=total_trades,
            avgTrade=float(avg_trade),
            winTrades=wins,
            lossTrades=losses,
            largestWin=float(largest_win),
            largestLoss=float(largest_loss),
            CAGR=cagr,
        )

        # Capture runtime indicators metadata (lightweight) from the strategy instance when available.
        # We no longer embed full indicator series in the backtest response. Instead we provide
        # `ohlcvRows` and `indicatorMeta` so the UI can call `/api/v1/indicators/compute` to obtain
        # full series on-demand.
        ohlcv_rows_out: list[Any] | None = None
        indicator_meta: dict[str, Any] | None = None
        indicator_errors: list[str] | None = None
        try:
            if 'strategy_inst' in locals() and strategy_inst is not None:
                # Build ohlcvRows for the UI (Pydantic models are JSON-serializable)
                ohlcv_rows_out = rows

                # Create reverse map: object id -> attribute name(s)
                obj_to_names: dict[int, list[str]] = {}
                for name, val in list(strategy_inst.__dict__.items()):
                    obj_to_names.setdefault(id(val), []).append(name)

                indicator_meta = {}
                for idx, ind in enumerate(strategy_inst.indicators, start=1):
                    # Determine key: prefer attribute name if mapped
                    names = obj_to_names.get(id(ind), [])
                    if names:
                        key = names[0]
                    else:
                        # fallback deterministic key
                        key = f"{getattr(spec, 'template', getattr(spec, 'name', 'strategy'))}:{ind.__class__.__name__}:{idx}"

                    # Try to infer id and params from common attributes
                    ind_id = getattr(ind, 'name', ind.__class__.__name__).lower()
                    params: dict[str, Any] = {}
                    # common param extraction heuristics
                    if hasattr(ind, 'period'):
                        params['period'] = getattr(ind, 'period')
                    if hasattr(ind, 'fast'):
                        params['fast'] = getattr(ind, 'fast')
                    if hasattr(ind, 'slow'):
                        params['slow'] = getattr(ind, 'slow')

                    # Determine number of lines the indicator exposes
                    lines_count = 1
                    try:
                        lines_count = len(getattr(ind, 'lines', {}) or {})
                        if lines_count == 0:
                            lines_count = 1
                    except Exception:
                        lines_count = 1

                    # Build deterministic seriesId hash from timestamps + params so clients can dedupe/cache
                    try:
                        x_ts_for_hash = [r.ts.isoformat() for r in rows]
                        hash_input = json.dumps({"x": x_ts_for_hash, "params": params}, sort_keys=True, separators=(',', ':'), default=str)
                        series_id = hashlib.sha256(hash_input.encode('utf-8')).hexdigest()
                    except Exception:
                        series_id = None

                    indicator_meta[key] = {
                        "id": ind_id,
                        "params": params,
                        "kind": getattr(ind, 'kind', 'overlay'),
                        "yAxis": getattr(ind, 'yAxis', 'price'),
                        "length": lines_count,
                        "seriesId": series_id,
                    }
        except Exception as e:
            # Strict failure: surface as backtest error
            _logger.exception("Failed to capture runtime indicators metadata: %s", e)
            return BacktestResultOut(
                trades=[],
                equitySeries=[],
                metrics=Metrics(netProfit=0, totalTrades=0),
                errors=[f"Indicator capture error: {e}"],
            )

        return BacktestResultOut(
            trades=trades,
            equitySeries=equity_series,
            metrics=metrics,
            summaryCsv=None,
            errors=None,
            ohlcvRows=ohlcv_rows_out,
            indicatorMeta=indicator_meta,
            indicatorErrors=indicator_errors,
        )
