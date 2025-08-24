"""RSI Pullback strategy (registry-registered adapter).

Template: "rsi-pullback"
Params: RSIPullbackParams (inherits StrategyCommonParams: commission_bps, stake)
Entry: RSI crosses up above `oversold`.
Exit: RSI crosses down below 50, or crosses above `overbought` (take-profit exit).
"""

from typing import List, Dict, Any
from datetime import datetime
import pandas as pd
from pydantic import BaseModel, Field

from app.schemas.market import Interval
from app.schemas.backtest import StrategyCommonParams
from app.strategies.registry import register


class RSIPullbackParams(StrategyCommonParams):
	symbol: str
	cash: float = Field(100000, ge=0, description="Starting capital")
	period: int = Field(14, ge=2, description="RSI lookback length")
	oversold: int = Field(30, ge=1, le=50, description="Buy when RSI crosses up from below this")
	overbought: int = Field(70, ge=50, le=99, description="Optional take-profit threshold")
	start: datetime | None = None
	end: datetime | None = None
	interval: Interval = Interval.d1


def _rsi(series: pd.Series, period: int) -> pd.Series:
	delta = series.diff()
	gain = delta.clip(lower=0)
	loss = -delta.clip(upper=0)
	avg_gain = gain.ewm(alpha=1 / period, adjust=False, min_periods=period).mean()
	avg_loss = loss.ewm(alpha=1 / period, adjust=False, min_periods=period).mean()
	rs = avg_gain / avg_loss.replace(0, pd.NA)
	rsi = 100 - (100 / (1 + rs))
	# When avg_loss == 0, RSI should be 100; fill NAs accordingly
	return rsi.fillna(100.0)


@register(
	"rsi-pullback",
	params_model=RSIPullbackParams,
	description=(
		"RSI pullback: enters on RSI cross up above oversold; exits on cross down below 50 "
		"or when RSI crosses above overbought (take-profit)."
	),
)
def run(params: RSIPullbackParams, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
	if not rows:
		return {"params": params.model_dump(), "equity": [], "trades": []}

	df = pd.DataFrame(rows)
	df["ts"] = pd.to_datetime(df["ts"])  # preserve tz
	df.sort_values("ts", inplace=True)
	df.set_index("ts", inplace=True)

	price = df["c"].astype(float)
	rsi = _rsi(price, int(params.period))
	df["rsi"] = rsi

	equity_series: List[Dict[str, Any]] = []
	trades: List[Dict[str, Any]] = []
	equity = float(params.cash)
	position = 0
	entry_price = None

	oversold = int(params.oversold)
	overbought = int(params.overbought)
	stake = int(params.stake)
	commission_bps = float(params.commission_bps)

	prev_rsi = None
	for ts, row in df.iterrows():
		p = float(row["c"])
		cur_rsi = float(row["rsi"]) if pd.notna(row["rsi"]) else None

		# record MTM equity each bar
		mtm = equity + position * stake * p
		equity_series.append({"ts": ts.to_pydatetime(), "equity": float(mtm)})

		if cur_rsi is None:
			prev_rsi = cur_rsi
			continue

		# Entry: RSI crosses up above oversold
		if position == 0 and prev_rsi is not None and prev_rsi <= oversold < cur_rsi:
			position = 1
			entry_price = p
			trades.append({
				"id": f"t{len(trades) + 1}",
				"entryTs": ts.to_pydatetime(),
				"entryPrice": p,
				"size": stake,
				"side": "long",
				"status": "open",
			})

		# Exit conditions when in a long position
		if position == 1 and prev_rsi is not None:
			exit_signal = False
			# Take-profit: crosses above overbought
			if prev_rsi <= overbought < cur_rsi:
				exit_signal = True
			# Mean-reversion exit: crosses down below 50
			if prev_rsi >= 50 > cur_rsi:
				exit_signal = True

			if exit_signal:
				position = 0
				exit_price = p
				gross_pnl = (exit_price - (entry_price or exit_price)) * stake
				comm = (commission_bps / 10000.0) * (exit_price + (entry_price or exit_price)) * stake
				pnl = gross_pnl - comm
				# close last open trade
				for t in reversed(trades):
					if t["status"] == "open":
						t["exitTs"] = ts.to_pydatetime()
						t["exitPrice"] = exit_price
						t["pnl"] = float(pnl)
						t["status"] = "closed"
						break
				equity += pnl
				entry_price = None

		prev_rsi = cur_rsi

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
		"params": params.model_dump(),
		"equity": equity_series,
		"trades": trades,
	}

