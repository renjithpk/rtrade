## Add a Strategy (class-based discovery)

Goal: Drop one file into `app/strategies/` and it’s auto‑discovered by the class-based discovery system. No service edits.

Overview
 - New approach: strategies are implemented as subclasses of `app.strategies.base.Strategy`.
 - Discovery will automatically find `Strategy` subclasses in `app.strategies` and expose them to the API UI endpoints.
 - Each strategy class must declare minimal metadata so the UI can build a request template and JSON schema.

Contract (what you must provide)
 1) A Pydantic params model for your strategy parameters. It should extend `StrategyCommonParams` from `app.schemas.backtest` to inherit common knobs such as `commission_bps` and `stake`.
 2) A `Strategy` subclass that implements `on_bar(self, bar: Bar)`. Use `self.emit_signal(ts, action, price, **metadata)` to record signals.
 3) Class metadata: each strategy class must expose the following class attributes:
	- `template: str` — canonical template name (e.g. "sma-crossover")
	- `params_model: type` — the Pydantic model class for params
	- `description: str | None` — short description for the UI (optional)

Minimal example
```python
from datetime import datetime
from typing import Optional
import pandas as pd
from pydantic import Field
from app.schemas.backtest import StrategyCommonParams
from app.strategies.base import Strategy, StrategyAction, Bar


class RSIPullbackParams(StrategyCommonParams):
	symbol: str
	cash: float = Field(100000, ge=0, description="Starting capital")
	period: int = Field(14, ge=2, description="RSI lookback")
	oversold: int = Field(30, ge=1, le=50)
	overbought: int = Field(70, ge=50, le=99)


class RSIPullbackStrategy(Strategy):
	# discovery metadata
	template = "rsi-pullback"
	params_model = RSIPullbackParams
	description = "RSI oversold bounce"

	def __init__(self, symbol: str, period: int = 14):
		super().__init__(symbol)
		self.period = period

	def on_bar(self, bar: Bar) -> None:
		# simple example: emit BUY on first bar with oversold placeholder
		ts = bar["ts"]
		if isinstance(ts, str):
			ts = datetime.fromisoformat(ts.replace("Z", "+00:00"))
		price = float(bar["c"])
		# placeholder logic: first bar -> buy
		if not self.signals:
			self.emit_signal(ts, StrategyAction.BUY, price, reason="first_bar")
```

Signals
 - Add signals via `self.emit_signal(ts, action, price, **metadata)` inside `on_bar`.
 - `action` must be a `StrategyAction` (BUY, SELL, CLOSE) or the equivalent string.
 - Callers (the backtest engine) will convert emitted SignalData into engine signals.

Params injection and API contract
 - Top-level backtest fields (`symbol`, `initialCapital`, `startDate`, `endDate`, `interval`, `response_tz`) are provided by the POST body to `/api/v1/backtest` and will be injected into the strategy params before running the strategy.
 - Do not repeat `symbol`, `cash` (initialCapital), `start`, `end`, or `interval` inside `strategy.params` in the request; top-level values take precedence.
 - Example request shape (unchanged):
```json
{
  "symbol": "INFY.NS",
  "interval": "1d",
  "startDate": null,
  "endDate": null,
  "strategy": {
	"template": "rsi-pullback",
	"params": {"commission_bps": 5, "stake": 1, "period": 14}
  },
  "initialCapital": 100000,
  "response_tz": "Asia/Kolkata"
}
```

Discovery & UI
 - The API endpoints remain the same, but discovery now enumerates class-based strategies.
 - `GET /api/v1/backtest/strategies` returns minimal listing `{ strategies: [{ name, description, requestTemplate }] }`.
 - `GET /api/v1/backtest/strategies/templates` returns templates used by the UI: `{ templates: [{ template, version, params, paramOrder }] }`.
 - When `view=full` is requested the API will include JSON schema generated from the Pydantic `params_model`.

Response shape (engine)
 - Backtest response includes `equitySeries`, `trades`, and `metrics` as before. Implementations should return consistent shapes, but the engine will always normalise Strategy signals into the canonical `trades` + `equitySeries` output.

Developer tips
 - Keep `Field(..., description="...")` on Pydantic fields: descriptions are surfaced in the UI when `view=full`.
 - For quick debugging you can run strategies locally by importing the class and calling `app.backtest.strategy_runner.run_strategy` with a CSV/rows list.
 - Avoid heavy imports at module top-level that require optional packages unless they are present; discovery imports all modules under `app.strategies` and failing imports will be skipped.

Indicators & auto-attach
- The framework supports lightweight indicators that can be created inside a strategy and registered with `self.register_indicator(ind)` so the backtest runner will call `ind.on_new_bar(bar_index, bar)` automatically.
- Auto-attach behaviour: when an indicator object exposes a `data` attribute and it is currently `None`, calling `self.register_indicator(indicator)` will attempt to set `indicator.data = self.data` if the strategy exposes a `data` attribute. This lets strategy authors write compact initialization code such as:

```python
class MyStrategy(Strategy):
	def __init__(self, symbol: str, data: object | None = None):
		super().__init__(symbol)
		# expose the primary feed so indicators without explicit data auto-attach
		if data is not None:
			self.data = data

		# create indicators without passing a series; register them
		self.sma_fast = SMA(period=10)
		self.sma_slow = SMA(period=30)
		self.register_indicator(self.sma_fast)
		self.register_indicator(self.sma_slow)
```

- Explicit data is still supported; pass a series to the indicator constructor when you want it to use a different feed:

```python
self.sma = SMA(self.data.close, period=20)  # explicit series
```

- Runtime behaviour: the backtest runner updates all registered indicators before calling your strategy's `on_bar()` method. That means indicators will have received the latest bar when `on_bar()` runs and you can safely read `indicator[0]` (current) and `indicator[-1]` (previous) inside `on_bar()` - subject to warm-up checks (`indicator.is_ready()`).

Notes
 - The old decorator-based registration approach was intentionally removed: implement strategies as classes with the metadata described above.
 - If you need helpers to surface extra UI metadata (per-param UI hints), add a `ui_schema` attribute on the params model or augment the discovery metadata; the discovery code will prefer Pydantic JSON schema when available.

That's it — drop a file in `app/strategies/` implementing the above contract and it will be picked up automatically.



