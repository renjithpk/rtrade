# app/services/backtest.py
from app.schemas.backtest import (
    BacktestRequest,
    BacktestResultOut,
    Trade,
    EquityPoint,
    Metrics,
    ExecutorResult,
    BatchBacktestRequest,
    BatchBacktestResponse,
    BatchBacktestRun,
    BatchBacktestSummaryEntry,
    PositionSizing,
    StrategySpec,
    BacktestJobStatus,
    SweepJobStatus,
    JobStatus,
)
from app.schemas.indicators import IndicatorMeta, IndicatorStyle
from app.services.market_data import MarketDataService
from app.strategies.registry import resolve, autodiscover
from app.schemas.market import Interval, Adjust
from app.core.timezone import parse_tz
from app.backtest.backtest_engine import BacktestEngine
from app.backtest.signals import Signal


def _coerce_interval(value: str | Interval) -> Interval:
    if isinstance(value, Interval):
        return value
    if isinstance(value, str):
        try:
            return Interval(value.lower())
        except ValueError as exc:
            raise ValueError(f"Unsupported interval '{value}'") from exc
    raise TypeError(f"Interval must be a str or Interval, got {type(value)!r}")
from app.backtest.executor import BacktestExecutor
from statistics import mean
from datetime import datetime
from math import isnan
from typing import Iterable, Sequence, Protocol, Literal, TypedDict, cast
from threading import Event
from app.strategies.base import Bar
from app.schemas.market import OHLCVRow
from app.backtest.strategy_runner import run_strategy
from app.services.job_manager import JobState, JobManager, job_manager
from app.services.job_store import job_store
import inspect
import logging
import hashlib
import json
from pydantic import BaseModel

_logger = logging.getLogger("app.services.backtest")

Numeric = int | float


class SweepRunCompletedEvent(BaseModel):
    completed: int
    total: int
    run: BatchBacktestRun


class SweepLeaderboardEvent(BaseModel):
    completed: int
    total: int
    summary: list[BatchBacktestSummaryEntry]


SweepEventPayload = SweepRunCompletedEvent | SweepLeaderboardEvent


class JobStoreRow(TypedDict):
    id: str
    kind: str
    status: str
    payload: dict[str, object] | None
    createdAt: str
    startedAt: str | None
    finishedAt: str | None
    result: dict[str, object] | None
    error: str | None


class BatchEventReporter(Protocol):
    def __call__(
        self,
        event_type: Literal["sweep.run_completed", "sweep.leaderboard"],
        payload: SweepEventPayload,
    ) -> None:
        """Emit a sweep progress event."""


class BacktestService:
    def __init__(self, market: MarketDataService):
        self.market = market

    def run_generic(self, req: BacktestRequest) -> BacktestResultOut:
        # Resolve strategy via registry and run it generically
        from app.strategies.registry import reload_discovery
        reload_discovery(force=True)  # ensure strategies are re-discovered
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
            interval=_coerce_interval(params_model.interval),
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
                    ctor_kwargs: dict[str, object] = {}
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
        signals: list[Signal] = []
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

        out: ExecutorResult = executor.run(signals, rows)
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
        ohlcv_rows_out: list[OHLCVRow] | None = None
        indicator_meta: dict[str, dict] | None = None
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
                    params: dict[str, Numeric | None] = {}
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

                    # Normalize style into IndicatorStyle if it's a bare dict
                    style_val = getattr(ind, 'style', None)
                    if isinstance(style_val, dict):
                        try:
                            style_val = IndicatorStyle.model_validate(style_val)
                        except Exception:
                            style_val = None

                    meta = IndicatorMeta(
                        id=ind_id,
                        params=params,
                        kind=getattr(ind, 'kind', 'overlay'),
                        yAxis=getattr(ind, 'yAxis', 'price'),
                        length=lines_count,
                        seriesId=series_id,
                        style=style_val,
                    )
                    # store as plain dict so downstream callers (UI/tests)
                    # that expect a mapping can use `.get()` and similar APIs
                    indicator_meta[key] = meta.model_dump()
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

    @staticmethod
    def _none_high(value: float | None, replacement: float = 1e9) -> float:
        return value if value is not None else replacement

    @classmethod
    def _build_summary(
        cls,
        runs: list[BatchBacktestRun],
        *,
        top_n: int | None = None,
    ) -> list[BatchBacktestSummaryEntry]:
        sortable: list[tuple[BatchBacktestRun, tuple[float, float, float]]] = []
        for run in runs:
            metrics = run.metrics
            net_profit = float(metrics.netProfit) if metrics and metrics.netProfit is not None else float("-inf")
            max_dd = float(metrics.maxDrawdown) if metrics and metrics.maxDrawdown is not None else None
            win_rate = float(metrics.winRate) if metrics and metrics.winRate is not None else 0.0
            sortable.append((run, (-net_profit, cls._none_high(max_dd), -win_rate)))

        sortable.sort(key=lambda item: item[1])

        summary: list[BatchBacktestSummaryEntry] = []
        for idx, (run, _) in enumerate(sortable, start=1):
            summary.append(
                BatchBacktestSummaryEntry(
                    rank=idx,
                    params=run.params,
                    metrics=run.metrics,
                )
            )

        if top_n is not None:
            summary = summary[: top_n]
        return summary

    def run_batch(
        self,
        req: BatchBacktestRequest,
        *,
        report_event: BatchEventReporter | None = None,
    ) -> BatchBacktestResponse:
        """Run a batch of backtests for a single strategy template.

        Mirrors the ranking semantics exposed via the MCP batch helpers so API
        and automation clients share identical behaviour.
        """

        autodiscover()
        defaults = dict(req.strategy.defaults or {})

        runs: list[BatchBacktestRun] = []
        params_list = req.strategy.expand_params_expr()
        total = len(params_list)

        if total == 0 and report_event is not None:
            report_event(
                "sweep.leaderboard",
                SweepLeaderboardEvent(completed=0, total=0, summary=[]),
            )

        for raw in params_list:
            base_params = dict(defaults)
            base_params.update(raw or {})

            try:
                model = BacktestRequest(
                    symbol=req.symbol,
                    interval=req.interval,
                    adjust=req.adjust,
                    startDate=req.startDate,
                    endDate=req.endDate,
                    strategy=StrategySpec(
                        template=req.strategy.template,
                        params=base_params,
                    ),
                    initialCapital=req.initialCapital,
                    positionSizing=req.positionSizing or PositionSizing(),
                    response_tz=req.response_tz,
                )
            except Exception as exc:
                run_record = BatchBacktestRun(
                    params=base_params,
                    metrics=None,
                    errors=[f"Invalid params {base_params}: {exc}"],
                )
                runs.append(run_record)
                if report_event is not None:
                    completed = len(runs)
                    summary_snapshot = self._build_summary(runs, top_n=req.topN)
                    report_event(
                        "sweep.run_completed",
                        SweepRunCompletedEvent(
                            completed=completed,
                            total=total,
                            run=run_record,
                        ),
                    )
                    report_event(
                        "sweep.leaderboard",
                        SweepLeaderboardEvent(
                            completed=completed,
                            total=total,
                            summary=summary_snapshot,
                        ),
                    )
                continue

            out = self.run_generic(model)
            trades = out.trades if req.includeDetails else None
            equity = out.equitySeries if req.includeDetails else None
            run_record = BatchBacktestRun(
                params=base_params,
                metrics=out.metrics,
                errors=out.errors,
                trades=trades,
                equitySeries=equity,
            )
            runs.append(run_record)

            if report_event is not None:
                completed = len(runs)
                summary_snapshot = self._build_summary(runs, top_n=req.topN)
                report_event(
                    "sweep.run_completed",
                    SweepRunCompletedEvent(
                        completed=completed,
                        total=total,
                        run=run_record,
                    ),
                )
                report_event(
                    "sweep.leaderboard",
                    SweepLeaderboardEvent(
                        completed=completed,
                        total=total,
                        summary=summary_snapshot,
                    ),
                )

        summary = self._build_summary(runs, top_n=req.topN)

        include_results_payload = req.includeDetails or any(run.errors for run in runs)
        results_payload = runs if include_results_payload else None

        return BatchBacktestResponse(summary=summary, results=results_payload)


class BacktestJobService:
    """Adapter to execute backtests via the shared JobManager."""

    def __init__(
        self,
        backtest_service: BacktestService,
        manager: JobManager | None = None,
    ):
        self._backtest = backtest_service
        self._jobs = manager or job_manager

    def submit(self, request: BacktestRequest) -> BacktestJobStatus:
        payload = {
            "symbol": request.symbol,
            "template": request.strategy.template,
            "start": request.startDate.isoformat() if request.startDate else None,
            "end": request.endDate.isoformat() if request.endDate else None,
        }
        job_id_box: list[str] = []
        job_id_ready = Event()

        def _run() -> BacktestResultOut:
            # Ensure we have job id before opening file
            job_id_ready.wait()
            # Per-run strategy log file
            import os, logging
            from logging.handlers import RotatingFileHandler
            template = (request.strategy.template or "strategy").strip().lower().replace("/", "-")
            logger = logging.getLogger("app.strategies")
            handler = None
            try:
                # Resolve logs directory relative to backend root
                base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
                runs_dir = os.path.join(base_dir, "logs", "strategies", "runs")
                os.makedirs(runs_dir, exist_ok=True)
                path = os.path.join(runs_dir, f"{template}__{job_id_box[0]}.log")
                handler = RotatingFileHandler(path, maxBytes=5*1024*1024, backupCount=1, encoding="utf-8")
                handler.setLevel(logging.DEBUG)
                handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))
                logger.addHandler(handler)
            except Exception:
                logging.getLogger(__name__).exception("Failed to initialize per-run strategy logger")
            try:
                return self._backtest.run_generic(request)
            finally:
                if handler is not None:
                    try:
                        logger.removeHandler(handler)
                        handler.close()
                    except Exception:
                        pass

        job = self._jobs.submit("backtest", _run, payload=payload)
        job_id_box.append(job.id)
        job_id_ready.set()
        return self._to_status(job)

    def get(self, job_id: str) -> BacktestJobStatus:
        job = self._jobs.get(job_id)
        if job is not None:
            return self._to_status(job)

        payload = job_store.get_job(job_id)
        if payload is None:
            raise KeyError(f"Unknown job_id: {job_id}")
        return self._from_store(cast(JobStoreRow, payload))

    def _to_status(self, job) -> BacktestJobStatus:
        if isinstance(job.status, JobState):
            status = JobStatus(job.status.value)
        else:  # pragma: no cover - defensive conversion
            status = JobStatus(str(job.status))

        result = job.result
        if isinstance(result, BacktestResultOut):
            result_model = result
        elif isinstance(result, dict):
            result_model = BacktestResultOut(**result)
        elif result is None:
            result_model = None
        else:  # pragma: no cover - unexpected payload
            result_model = BacktestResultOut.model_validate(result)

        return BacktestJobStatus(
            jobId=job.id,
            status=status,
            createdAt=job.created_at,
            startedAt=job.started_at,
            finishedAt=job.finished_at,
            result=result_model,
            error=job.error,
        )

    def _from_store(self, payload: JobStoreRow) -> BacktestJobStatus:
        status = JobStatus(payload["status"])

        def _parse_dt(value: str | None) -> datetime | None:
            if value is None:
                return None
            return datetime.fromisoformat(value)

        result_data = payload.get("result")
        if result_data is None:
            result_model = None
        else:
            result_model = BacktestResultOut.model_validate(cast(dict[str, object], result_data))

        created_at = _parse_dt(payload.get("createdAt"))
        if created_at is None:
            raise KeyError("Persisted job is missing createdAt timestamp")

        return BacktestJobStatus(
            jobId=payload["id"],
            status=status,
            createdAt=created_at,
            startedAt=_parse_dt(payload.get("startedAt")),
            finishedAt=_parse_dt(payload.get("finishedAt")),
            result=result_model,
            error=payload.get("error"),
        )


class BacktestSweepJobService:
    """Adapter to execute batch backtests (sweeps) as async jobs with streaming events."""

    def __init__(
        self,
        backtest_service: BacktestService,
        manager: JobManager | None = None,
    ) -> None:
        self._backtest = backtest_service
        self._jobs = manager or job_manager

    def submit(self, request: BatchBacktestRequest) -> SweepJobStatus:
        job_payload = {
            "symbol": request.symbol,
            "template": request.strategy.template,
            "interval": request.interval.value,
            "adjust": request.adjust.value,
            "total": len(request.strategy.expand_params_expr()),
        }

        job_id_box: list[str] = []
        job_id_ready = Event()

        def runner() -> BatchBacktestResponse:
            job_id_ready.wait()
            job_id = job_id_box[0]

            def reporter(
                event_type: Literal["sweep.run_completed", "sweep.leaderboard"],
                payload: SweepEventPayload,
            ) -> None:
                job_store.append_event(
                    job_id,
                    event_type,
                    payload.model_dump(mode="json"),
                )

            # Per-sweep log file capturing all strategies under the sweep
            import os, logging
            from logging.handlers import RotatingFileHandler
            strat_logger = logging.getLogger("app.strategies")
            handler = None
            try:
                base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
                runs_dir = os.path.join(base_dir, "logs", "strategies", "runs")
                os.makedirs(runs_dir, exist_ok=True)
                tmpl = (request.strategy.template or "strategy").strip().lower().replace("/", "-")
                path = os.path.join(runs_dir, f"{tmpl}__sweep__{job_id}.log")
                handler = RotatingFileHandler(path, maxBytes=5*1024*1024, backupCount=1, encoding="utf-8")
                handler.setLevel(logging.DEBUG)
                handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))
                strat_logger.addHandler(handler)
            except Exception:
                handler = None
            try:
                return self._backtest.run_batch(request, report_event=reporter)
            finally:
                if handler is not None:
                    try:
                        strat_logger.removeHandler(handler)
                        handler.close()
                    except Exception:
                        pass

            def reporter(
                event_type: Literal["sweep.run_completed", "sweep.leaderboard"],
                payload: SweepEventPayload,
            ) -> None:
                job_store.append_event(
                    job_id,
                    event_type,
                    payload.model_dump(mode="json"),
                )

            return self._backtest.run_batch(request, report_event=reporter)

        job = self._jobs.submit("backtest-sweep", runner, payload=job_payload)
        job_id_box.append(job.id)
        job_id_ready.set()
        return self._to_status(job)

    def get(self, job_id: str) -> SweepJobStatus:
        job = self._jobs.get(job_id)
        if job is not None:
            return self._to_status(job)

        payload = job_store.get_job(job_id)
        if payload is None:
            raise KeyError(f"Unknown job_id: {job_id}")
        return self._from_store(cast(JobStoreRow, payload))

    def _to_status(self, job) -> SweepJobStatus:
        if isinstance(job.status, JobState):
            status = JobStatus(job.status.value)
        else:  # pragma: no cover - defensive conversion
            status = JobStatus(str(job.status))

        result = job.result
        if isinstance(result, BatchBacktestResponse):
            result_model = result
        elif isinstance(result, dict):
            result_model = BatchBacktestResponse.model_validate(cast(dict[str, object], result))
        elif result is None:
            result_model = None
        else:  # pragma: no cover - unexpected payload
            result_model = BatchBacktestResponse.model_validate(result)

        return SweepJobStatus(
            jobId=job.id,
            status=status,
            createdAt=job.created_at,
            startedAt=job.started_at,
            finishedAt=job.finished_at,
            result=result_model,
            error=job.error,
        )

    def _from_store(self, payload: JobStoreRow) -> SweepJobStatus:
        status = JobStatus(payload["status"])

        def _parse_dt(value: str | None) -> datetime | None:
            if value is None:
                return None
            return datetime.fromisoformat(value)

        result_data = payload.get("result")
        if result_data is None:
            result_model = None
        else:
            result_model = BatchBacktestResponse.model_validate(cast(dict[str, object], result_data))

        created_at = _parse_dt(payload.get("createdAt"))
        if created_at is None:
            raise KeyError("Persisted job is missing createdAt timestamp")

        return SweepJobStatus(
            jobId=payload["id"],
            status=status,
            createdAt=created_at,
            startedAt=_parse_dt(payload.get("startedAt")),
            finishedAt=_parse_dt(payload.get("finishedAt")),
            result=result_model,
            error=payload.get("error"),
        )
