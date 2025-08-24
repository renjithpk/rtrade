# app/services/backtest.py
from app.schemas.backtest import (
    SMACrossParams,
    BacktestRequest,
    BacktestResultOut,
    Trade,
    Metrics,
)
from app.services.market_data import MarketDataService
from app.strategies.registry import resolve, autodiscover
from app.schemas.market import Interval, Adjust
from app.core.timezone import parse_tz
from statistics import mean
from datetime import datetime
from math import isnan

class BacktestService:
    def __init__(self, market: MarketDataService):
        self.market = market

    # Note: Legacy run_sma removed in favor of registry-based generic adapter

    def run_generic(self, req: BacktestRequest) -> BacktestResultOut:
        # Resolve strategy via registry and run it generically
        autodiscover()  # ensure strategies are imported
        try:
            spec = resolve(req.strategy.template)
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
        try:
            params_model = spec.params_model(**merged)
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
        rows = [r.model_dump(mode="json") for r in ohlcv.rows]

        # Call adapter
        out = spec.adapter(params_model, rows) if callable(getattr(spec, "adapter", None)) else {}

        # Normalize output to our response models
        trades: list[Trade] = []
        net_pnl = 0.0
        wins = losses = 0
        for i, t in enumerate(out.get("trades", []) or [], start=1):
            pnl = float(t.get("pnl", 0.0) or 0.0)
            if pnl > 0:
                wins += 1
            elif pnl < 0:
                losses += 1
            net_pnl += pnl
            trades.append(Trade(
                id=t.get("id", f"t{i}"),
                entryTs=t.get("entryTs"),
                exitTs=t.get("exitTs"),
                entryPrice=float(t.get("entryPrice")),
                exitPrice=float(t.get("exitPrice")) if t.get("exitPrice") is not None else None,
                size=int(t.get("size", 1)),
                pnl=pnl,
                side=t.get("side", "long"),
                status=t.get("status", "closed"),
            ))

        equity_series = out.get("equity", []) or []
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
                peak = equity_series[0]["equity"]
                max_dd_val = 0.0
                for pt in equity_series:
                    val = float(pt.get("equity", 0.0) or 0.0)
                    if val > peak:
                        peak = val
                    drawdown = (val - peak) / peak if peak else 0.0
                    if drawdown < max_dd_val:
                        max_dd_val = drawdown
                max_dd = abs(max_dd_val)
                # CAGR
                start_val = float(equity_series[0]["equity"]) or 0.0
                end_val = float(equity_series[-1]["equity"]) or 0.0
                start_ts = equity_series[0]["ts"]
                end_ts = equity_series[-1]["ts"]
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

        return BacktestResultOut(
            trades=trades,
            equitySeries=equity_series,
            metrics=metrics,
            summaryCsv=None,
            errors=None,
        )
