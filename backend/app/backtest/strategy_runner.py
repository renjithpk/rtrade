from typing import Iterable, List, Sequence
from app.strategies.base import Strategy, SignalData, Bar
from typing import Any, cast
import logging
from app.backtest.strategy_adapter import adapt_signals
from app.backtest.signals import Signal


def run_strategy(strategy: Strategy, bars: Iterable[Bar]) -> List[Signal]:
    """Run a Strategy over provided bars and return a list of backtest Signals.

    This helper keeps Strategy execution and signal adaptation in one place.
    """
    # Reset strategy to clear previous state
    strategy.reset()
    strategy.on_start()

    logger = logging.getLogger("app.backtest.strategy_runner")
    for i, b in enumerate(bars):
        # Caller MUST provide the canonical Bar model (`OHLCVRow`). Do not
        # perform dict coercion here — keep a strict, typed contract.
        # Update registered indicators before strategy.on_bar()
        try:
            inds = strategy.indicators
        except Exception:
            inds = ()
        for ind in inds:
            try:
                ind.on_new_bar(i, b)
            except Exception:
                # Avoid breaking strategy execution if an indicator fails; log later
                logger.exception("indicator %s on_new_bar failed at index %s", type(ind).__name__, i)

        # NOTE: per-bar indicator snapshots were removed to avoid noisy logs in
        # production. Keep indicator updates above and strategy logging inside
        # strategies themselves for targeted debugging.

        strategy.on_bar(b)

    strategy.on_end()

    # strategy.signals is a tuple[SignalData, ...]
    return adapt_signals(strategy.signals)
