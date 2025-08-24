from datetime import datetime
from pydantic import Field
from app.strategies.base import Strategy, StrategyAction, Bar
from app.schemas.backtest import StrategyCommonParams


class ExampleParams(StrategyCommonParams):
    fast: int = Field(8, ge=1, description="Fast lookback period")
    slow: int = Field(21, ge=1, description="Slow lookback period")


class ExampleStrategy(Strategy):
    template = "example-skeleton"
    params_model = ExampleParams
    description = "A minimal example strategy used as canonical reference"

    def __init__(self, symbol: str, data: object | None = None, **params):
        super().__init__(symbol)
        if data is not None:
            self.data = data
        self.params = params

    def on_bar(self, bar: Bar) -> None:
        ts = bar.ts
        if isinstance(ts, str):
            ts = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        price = float(bar.c)

        # Emit a buy on the first seen bar, otherwise no-op.  
        # This is intentionally minimal so Copilot can iterate from a working baseline.
        if not self.signals:
            self.emit_signal(ts, StrategyAction.BUY, price, reason="example_first_bar")
