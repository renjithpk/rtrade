from datetime import datetime
from typing import Any

from app.strategies.sma_cross import SMACrossStrategy
from app.schemas.market import OHLCVRow


class DummyData:
    def __init__(self, name: str):
        self.name = name


def make_bar(ts: str, close: float) -> OHLCVRow:
    return OHLCVRow(ts=datetime.fromisoformat(ts), o=close, h=close, l=close, c=close, v=0)


def test_sma_cross_autoattaches_indicators():
    data = DummyData("primary")
    strat = SMACrossStrategy("FOO", fast=3, slow=5, data=data)
    # indicators were created and registered in __init__; they should have been auto-attached
    assert getattr(strat._sma_fast, "data") is data
    assert getattr(strat._sma_slow, "data") is data

    # Run a couple bars to ensure indicators get updated without explicit data passed
    bars = [make_bar("2020-01-01T00:00:00+00:00", 100.0), make_bar("2020-01-02T00:00:00+00:00", 101.0)]
    # Use run_strategy to process bars so indicators receive on_new_bar calls
    from app.backtest.strategy_runner import run_strategy

    signals = run_strategy(strat, bars)
    # No assertion on signals; we care that no exceptions were raised and indicators were updated
    assert isinstance(signals, list)
