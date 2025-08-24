"""Bollinger Band Breakout strategy (registry-registered adapter).

Template: "bollinger-breakout"
Params: period (SMA window), mult (std dev multiplier), plus common commission_bps, stake.
Entry: close crosses above Upper Band.
Exit: close crosses below Middle Band (SMA). Final bar marks open trade to market.
"""

from typing import List, Dict, Any
from datetime import datetime
import pandas as pd
from pydantic import BaseModel, Field

from app.schemas.market import Interval
from app.schemas.backtest import StrategyCommonParams
from app.strategies.registry import register


class BBBreakoutParams(StrategyCommonParams):
    symbol: str
    cash: float = Field(100000, ge=0, description="Starting capital")
    period: int = Field(20, ge=2, description="SMA lookback for bands")
    mult: float = Field(2.0, ge=0, description="Std dev multiplier for bands")
    start: datetime | None = None
    end: datetime | None = None
    interval: Interval = Interval.d1


def _bollinger(close: pd.Series, period: int, mult: float) -> pd.DataFrame:
    sma = close.rolling(window=period, min_periods=period).mean()
    std = close.rolling(window=period, min_periods=period).std(ddof=0)
    upper = sma + mult * std
    lower = sma - mult * std
    return pd.DataFrame({"mid": sma, "upper": upper, "lower": lower})


@register(
    "bollinger-breakout",
    params_model=BBBreakoutParams,
    description=(
        "Bollinger Band breakout: enters on close above upper band; exits on close below mid band (SMA)."
    ),
)
def run(params: BBBreakoutParams, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    if not rows:
        return {"params": params.model_dump(), "equity": [], "trades": []}

    df = pd.DataFrame(rows)
    df["ts"] = pd.to_datetime(df["ts"])  # preserve tz
    df.sort_values("ts", inplace=True)
    df.set_index("ts", inplace=True)
    close = df["c"].astype(float)

    bands = _bollinger(close, int(params.period), float(params.mult))
    df = df.join(bands)

    equity_series: List[Dict[str, Any]] = []
    trades: List[Dict[str, Any]] = []
    equity = float(params.cash)
    position = 0
    entry_price = None
    stake = int(params.stake)
    commission_bps = float(params.commission_bps)

    for ts, row in df.iterrows():
        p = float(row["c"])
        mid = row.get("mid")
        upper = row.get("upper")

        # mark-to-market equity
        mtm = equity + position * stake * p
        equity_series.append({"ts": ts.to_pydatetime(), "equity": float(mtm)})

        # can't trade until bands exist
        if pd.isna(mid) or pd.isna(upper):
            continue

        # Entry: close crosses above upper band
        if position == 0 and p > float(upper):
            position = 1
            entry_price = p
            trades.append({
                "id": f"t{len(trades)+1}",
                "entryTs": ts.to_pydatetime(),
                "entryPrice": p,
                "size": stake,
                "side": "long",
                "status": "open",
            })
        # Exit: close below mid band (SMA)
        elif position == 1 and p < float(mid):
            position = 0
            exit_price = p
            gross_pnl = (exit_price - (entry_price or exit_price)) * stake
            comm = (commission_bps / 10000.0) * (exit_price + (entry_price or exit_price)) * stake
            pnl = gross_pnl - comm
            for t in reversed(trades):
                if t["status"] == "open":
                    t["exitTs"] = ts.to_pydatetime()
                    t["exitPrice"] = exit_price
                    t["pnl"] = float(pnl)
                    t["status"] = "closed"
                    break
            equity += pnl
            entry_price = None

    # Close any open position at last price
    if position == 1 and len(df) > 0:
        ts = df.index[-1]
        last_price = float(df.iloc[-1]["c"])
        gross_pnl = (last_price - (entry_price or last_price)) * stake
        comm = (commission_bps / 10000.0) * (last_price + (entry_price or last_price)) * stake
        pnl = gross_pnl - comm
        for t in reversed(trades):
            if t["status"] == "open":
                t["exitTs"] = ts.to_pydatetime()
                t["exitPrice"] = last_price
                t["pnl"] = float(pnl)
                t["status"] = "closed"
                break
        equity += pnl

    return {"params": params.model_dump(), "equity": equity_series, "trades": trades}
