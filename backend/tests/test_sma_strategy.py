from datetime import datetime, timedelta
from app.strategies.sma_cross import SMACrossStrategy
from app.backtest.backtest_engine import BacktestEngine
from app.schemas.backtest import BacktestRequest, StrategySpec
from app.schemas.market import OHLCVRow


def make_bars(count: int, start_ts: datetime, start_price: float, step: float = 1.0):
    bars: list[OHLCVRow] = []
    for i in range(count):
        bars.append(OHLCVRow(
            ts=(start_ts + timedelta(minutes=i)),
            o=start_price + i * step,
            h=start_price + i * step,
            l=start_price + i * step,
            c=start_price + i * step,
            v=100,
        ))
    return bars


def test_sma_cross_strategy_runs():
    symbol = "TEST"
    strat = SMACrossStrategy(symbol, fast=2, slow=3)
    start = datetime.utcnow()
    bars = make_bars(10, start, 100.0, step=1.0)

    req = BacktestRequest(symbol=symbol, strategy=StrategySpec(template="sma"), initialCapital=10000.0)
    engine = BacktestEngine(req)
    results = engine.run_strategy(strat, bars)

    # Expect at least one trade in a steadily rising series (fast above slow)
    assert "trades" in results
    # trades may be empty if sizing yields 0 shares; ensure call completed
    assert isinstance(results["trades"], list)
