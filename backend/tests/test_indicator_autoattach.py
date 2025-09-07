from datetime import datetime
from typing import Any

from app.strategies.base import SimpleBuyAndHoldStrategy


class DummyIndicator:
    def __init__(self, data: Any = None):
        # indicators commonly expose a `data` attribute which may be None
        self.data = data
        self.events: list[str] = []

    def on_new_bar(self, bar_index: int, bar: Any) -> None:
        self.events.append(f"ind:{bar_index}")


class DummyData:
    def __init__(self, name: str):
        self.name = name


class AutoAttachStrategy(SimpleBuyAndHoldStrategy):
    def __init__(self, symbol: str, data: Any):
        super().__init__(symbol)
        # strategy exposes a `data` attribute as the primary feed
        self.data = data


def test_auto_attach_assigns_strategy_data():
    strat = AutoAttachStrategy("FOO", DummyData("primary"))
    ind = DummyIndicator()
    assert ind.data is None
    strat.register_indicator(ind)
    # indicator should have been auto-attached to strat.data
    assert getattr(ind, "data") is strat.data


def test_register_preserves_existing_indicator_data():
    strat = AutoAttachStrategy("FOO", DummyData("primary"))
    pre = DummyData("explicit")
    ind = DummyIndicator(data=pre)
    strat.register_indicator(ind)
    # existing data should not be overridden
    assert ind.data is pre
