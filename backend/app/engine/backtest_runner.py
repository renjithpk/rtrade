import pandas as pd
from datetime import datetime
from typing import List, Dict, Any


def _sma(series: pd.Series, window: int) -> pd.Series:
  return series.rolling(window=window, min_periods=window).mean()


def run_sma_cross(params: dict) -> dict:
  """
  Minimal SMA crossover backtest using OHLC provided in params["ohlcv"].
  Expected keys in params:
    symbol, cash, fast, slow, commission_bps, stake, start, end, ohlcv
  Where ohlcv is a list of dict rows with keys: ts, o, h, l, c, v (ac optional).
  Returns dict: { params, equity: [{ts, equity}], trades: [...] }
  """
  rows = params.get("ohlcv")
  if not rows:
    return {"params": params, "equity": [], "trades": []}

  df = pd.DataFrame(rows)
  # ensure ts is datetime (preserve tzinfo if present) and sorted
  df["ts"] = pd.to_datetime(df["ts"])  # do not force UTC; preserve response_tz
  df.sort_values("ts", inplace=True)
  df.set_index("ts", inplace=True)

  fast = int(params.get("fast", 10))
  slow = int(params.get("slow", 30))
  cash = float(params.get("cash", 100000))
  stake = int(params.get("stake", 1))
  commission_bps = float(params.get("commission_bps", 0.0))

  df["sma_fast"] = _sma(df["c"], fast)
  df["sma_slow"] = _sma(df["c"], slow)

  position = 0
  entry_price = None
  trades: List[Dict[str, Any]] = []
  equity_series: List[Dict[str, Any]] = []
  equity = cash

  for ts, row in df.iterrows():
    price = float(row["c"])  # close price
    sf = row["sma_fast"]
    ss = row["sma_slow"]

    # record MTM equity each bar
    mtm = equity + position * stake * price
    equity_series.append({"ts": ts.to_pydatetime(), "equity": float(mtm)})

    # can only generate signals when both SMAs exist
    if pd.isna(sf) or pd.isna(ss):
      continue

    # golden cross: fast crosses above slow -> buy if flat
    if position == 0 and sf > ss:
      position = 1
      entry_price = price
      trades.append({
        "id": f"t{len(trades)+1}",
        "entryTs": ts.to_pydatetime(),
        "entryPrice": price,
        "size": stake,
        "side": "long",
        "status": "open",
      })
    # death cross: fast below slow -> sell/close if long
    elif position == 1 and sf < ss:
      # close
      position = 0
      exit_price = price
      gross_pnl = (exit_price - (entry_price or exit_price)) * stake
      # commissions on entry+exit
      comm = (commission_bps / 10000.0) * (exit_price + (entry_price or exit_price)) * stake
      pnl = gross_pnl - comm
      # update last open trade
      for t in reversed(trades):
        if t["status"] == "open":
          t["exitTs"] = ts.to_pydatetime()
          t["exitPrice"] = exit_price
          t["pnl"] = float(pnl)
          t["status"] = "closed"
          break
      equity += pnl
      entry_price = None

  # If open at the end, mark-to-market close at last price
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

  return {
    "params": params,
    "equity": equity_series,
    "trades": trades,
  }
# Note: The registry-registered SMA adapter now lives in app/strategies/sma_cross.py
