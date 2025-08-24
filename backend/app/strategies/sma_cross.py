"""SMA Crossover strategy (registry-registered adapter).

Template: "sma-crossover"
Params model: SMACrossParams (inherits StrategyCommonParams: commission_bps, stake)
Adapter signature: (params_model, rows) -> dict
"""

from typing import List, Dict, Any
import pandas as pd
from app.schemas.backtest import SMACrossParams
from app.strategies.registry import register


def _sma(series: pd.Series, window: int) -> pd.Series:
	return series.rolling(window=window, min_periods=window).mean()


@register(
	"sma-crossover",
	params_model=SMACrossParams,
	description=(
		"Simple moving average crossover strategy. Buys when fast SMA crosses above slow;"
		" closes when fast drops below slow."
	),
)
def run(params: SMACrossParams, rows: List[Dict[str, Any]]) -> Dict[str, Any]:
	# Defensive: empty input → empty output
	if not rows:
		return {"params": params.model_dump(), "equity": [], "trades": []}

	df = pd.DataFrame(rows)
	df["ts"] = pd.to_datetime(df["ts"])  # preserve tz if present
	df.sort_values("ts", inplace=True)
	df.set_index("ts", inplace=True)

	fast = int(params.fast)
	slow = int(params.slow)
	cash = float(params.cash)
	stake = int(params.stake)
	commission_bps = float(params.commission_bps)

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
			position = 0
			exit_price = price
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
