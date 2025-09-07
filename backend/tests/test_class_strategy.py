from datetime import datetime, timedelta
from app.strategies.base import SimpleBuyAndHoldStrategy
from app.backtest.strategy_adapter import adapt_signals
from app.backtest.backtest_engine import BacktestExecutor, BacktestEngine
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


def test_simple_buy_and_hold_backtest():
    symbol = "TEST"
    strat = SimpleBuyAndHoldStrategy(symbol)
    start = datetime.utcnow()
    bars = make_bars(5, start, 100.0, step=1.0)

    # Do not pre-run the strategy here; BacktestEngine.run_strategy will reset
    # and run the strategy across the bars.
    req = BacktestRequest(
        symbol=symbol,
        strategy=StrategySpec(template="simple"),
        initialCapital=10000.0,
    )

    engine = BacktestEngine(req)
    results = engine.run_strategy(strat, bars)
    assert "trades" in results
    assert len(results["trades"]) >= 1
