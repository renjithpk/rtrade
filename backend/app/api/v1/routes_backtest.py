from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import backtrader as bt
import pandas as pd
from pathlib import Path
from app.core.config import settings

router = APIRouter()

class Req(BaseModel):
    symbol: str
    fast: int = 10
    slow: int = 30
    cash: float = 100000
    commission: float = 0.0005
    stake: int = 1

class SmaCross(bt.Strategy):
    params = dict(fast=10, slow=30, stake=1)

    def __init__(self):
        sma_f = bt.ind.SMA(period=self.p.fast)
        sma_s = bt.ind.SMA(period=self.p.slow)
        self.crossover = bt.ind.CrossOver(sma_f, sma_s)

    def next(self):
        if not self.position and self.crossover > 0:
            self.buy(size=self.p.stake)
        elif self.position and self.crossover < 0:
            self.close()

@router.post("/")
def run_bt(req: Req):
    data_dir = Path(settings.data_dir)
    f = data_dir / f"{req.symbol}.csv"

    # 1) file exists?
    if not f.exists():
        raise HTTPException(status_code=404, detail=f"CSV not found for symbol '{req.symbol}': {f}")

    # 2) read & validate CSV
    try:
        df = pd.read_csv(f)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to read CSV for '{req.symbol}': {type(e).__name__}: {e}")

    if df.empty:
        raise HTTPException(status_code=400, detail=f"CSV for '{req.symbol}' is empty: {f}")

    # normalize columns
    df.columns = [str(c).strip().lower() for c in df.columns]
    required = {"datetime", "open", "high", "low", "close", "volume"}
    missing = required - set(df.columns)
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"CSV missing columns: {sorted(missing)}. Found: {sorted(df.columns)}"
        )

    # parse datetime & sort
    try:
        df["datetime"] = pd.to_datetime(df["datetime"], errors="raise", utc=False)
    except Exception as e:
        raise HTTPException(
            status_code=400,
            detail=f"Failed to parse 'datetime' for '{req.symbol}': {type(e).__name__}: {e}"
        )
    df = df.sort_values("datetime").reset_index(drop=True)

    # 3) build Backtrader feed
    data = bt.feeds.PandasData(
        dataname=df,
        datetime="datetime",
        open="open", high="high", low="low", close="close",
        volume="volume", openinterest=None
    )

    # 4) run backtest
    cerebro = bt.Cerebro()
    cerebro.adddata(data)
    cerebro.addstrategy(SmaCross, fast=req.fast, slow=req.slow, stake=req.stake)
    cerebro.broker.setcash(req.cash)
    cerebro.broker.setcommission(commission=req.commission)

    cerebro.addanalyzer(bt.analyzers.DrawDown, _name="dd")
    cerebro.addanalyzer(bt.analyzers.TimeReturn, _name="rets", timeframe=bt.TimeFrame.NoTimeFrame)

    try:
        strat = cerebro.run()[0]
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Backtest failed: {type(e).__name__}: {e}")

    # 5) equity curve from returns
    rets = strat.analyzers.rets.get_analysis()
    eq, equity = [], 1.0
    for dt, r in rets.items():
        equity *= (1.0 + r)
        eq.append({"t": str(pd.to_datetime(dt)), "v": equity})

    stats = {
        "final_value": cerebro.broker.getvalue(),
        "max_dd": strat.analyzers.dd.get_analysis().get("max", {}).get("drawdown"),
    }
    return {"equity": eq, "stats": stats}
