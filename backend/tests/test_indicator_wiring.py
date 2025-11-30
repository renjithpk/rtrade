from datetime import datetime
from typing import Any

from app.strategies.base import SimpleBuyAndHoldStrategy
from app.backtest.strategy_runner import run_strategy
from app.schemas.market import OHLCVRow


class DummyIndicator:
    def __init__(self, events: list[str]):
        self.events = events

    def on_new_bar(self, bar_index: int, bar: Any) -> None:
        self.events.append(f"ind:{bar_index}")


class RecorderStrategy(SimpleBuyAndHoldStrategy):
    def __init__(self, symbol: str, events: list[str]):
        super().__init__(symbol)
        self.events = events

    def on_bar(self, bar: OHLCVRow) -> None:
        # record that strategy saw the bar
        self.events.append(f"str:{bar.ts}")
        super().on_bar(bar)


def make_bar(ts: str, close: float) -> OHLCVRow:
    return OHLCVRow(ts=datetime.fromisoformat(ts), o=close, h=close, l=close, c=close, v=0)


def test_indicator_wiring_order():
    events: list[str] = []
    strat = RecorderStrategy("FOO", events)
    ind = DummyIndicator(events)
    strat.register_indicator(ind)

    bars = [make_bar("2020-01-01T00:00:00+00:00", 100.0), make_bar("2020-01-02T00:00:00+00:00", 101.0)]
    run_strategy(strat, bars)

    # Expect the indicator to be called before the strategy's on_bar for each bar
    assert events[0].startswith("ind:")
    assert events[1].startswith("str:")
    assert events[2].startswith("ind:")
    assert events[3].startswith("str:")
