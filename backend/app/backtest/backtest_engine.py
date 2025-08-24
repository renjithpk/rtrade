"""Backtest execution engine orchestrator (copied from app/engine/backtest_engine.py)."""

from typing import List, Dict, Any, Protocol, Iterable, cast, Sequence, runtime_checkable
from app.backtest.signals import Signal
from app.backtest.portfolio import PortfolioState
from app.backtest.position_sizer import PositionSizer
from app.backtest.executor import BacktestExecutor
from app.backtest.strategy_runner import run_strategy
from app.strategies.base import Strategy, Bar
from app.schemas.backtest import BacktestRequest, Trade, EquityPoint


class StrategySignalGenerator(Protocol):
    """Protocol for strategy functions that generate signals."""
    def __call__(self, params: Any, rows: Sequence[Bar]) -> List[Signal]: ...


@runtime_checkable
class PydanticModelLike(Protocol):
    """A minimal Protocol describing Pydantic model instances used in the engine."""
    def model_dump(self) -> Dict[str, Any]: ...
    # optional attribute used by some strategies
    commission_bps: float


class BacktestEngine:
    """Main backtest execution engine that coordinates signals with trade execution."""
    
    def __init__(self, request: BacktestRequest):
        self.request = request
        self.position_sizer = PositionSizer(
            position_sizing=request.positionSizing,
            commission_bps=0.0  # Will be overridden by strategy params
        )
    
    def run_strategy_signals(self, strategy_fn: StrategySignalGenerator, params: PydanticModelLike, rows: Sequence[Bar]) -> Dict[str, Any]:
        """Run backtest using strategy that generates signals."""
        # Generate signals from strategy
        signals = strategy_fn(params, rows)
        # Initialize executor with commission from params and run
        # params is expected to be a Pydantic model instance
        if not isinstance(params, PydanticModelLike):
            # runtime_checkable Protocol allows isinstance checks; give a clear error
            raise TypeError("params must be a Pydantic model instance with model_dump()")

        commission_bps = getattr(params, 'commission_bps', 0.0)
        self.position_sizer.commission_bps = commission_bps

        position_sizing = getattr(self.position_sizer, 'position_sizing', None)

        executor = BacktestExecutor(
            initial_capital=float(self.request.initialCapital),
            commission_bps=commission_bps,
            position_sizing=position_sizing,
        )

        # Ensure signals are chronological before running
        sorted_signals = sorted(signals, key=lambda s: s.ts) if isinstance(signals, list) else signals

        results = executor.run(sorted_signals, rows)

        return {
            "params": params.model_dump(),
            "equity": results.get('equity', []),
            "trades": results.get('trades', []),
        }

    def run_strategy(self, strategy: 'Strategy', price_data: Sequence[Bar]) -> Dict[str, Any]:
        """Run a Strategy instance directly through the backtest executor.

        price_data is a sequence of `Bar` (OHLCVRow) Pydantic models. We pass
        them directly to the strategy; strategies that build DataFrames should
        be prepared to accept model objects (they can call .model_dump() if needed).
        """
        signals = run_strategy(strategy, cast(Iterable[Bar], price_data))

        commission_bps = getattr(self.request, 'commission_bps', 0.0)
        self.position_sizer.commission_bps = commission_bps

        position_sizing = getattr(self.position_sizer, 'position_sizing', None)

        executor = BacktestExecutor(
            initial_capital=float(self.request.initialCapital),
            commission_bps=commission_bps,
            position_sizing=position_sizing,
        )

        # executor.run expects a list of Signal and the price rows
        results = executor.run(signals, price_data)

        return {
            "params": {},
            "equity": results.get('equity', []),
            "trades": results.get('trades', []),
        }
