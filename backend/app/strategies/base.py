from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, asdict, is_dataclass
from typing import List, Dict, Any, Optional, Sequence, Protocol, cast
from datetime import datetime
from enum import Enum
import logging
from app.schemas.market import OHLCVRow


class StrategyAction(str, Enum):
    BUY = "BUY"
    SELL = "SELL"
    CLOSE = "CLOSE"


# Use the canonical OHLCVRow Pydantic model as the strategy "Bar" type
Bar = OHLCVRow


# Minimal protocol describing the methods the backtest runner expects from
# registered indicators. Placed at module level to avoid circular imports.
class IndicatorLike(Protocol):
    def on_new_bar(self, bar_index: int, bar: Bar) -> None:  # pragma: no cover - simple protocol
        ...


@dataclass
class SignalData:
    ts: datetime
    action: StrategyAction
    price: float
    symbol: str
    metadata: Optional[Dict[str, Any]] = None


class Strategy(ABC):
    """Base class for class-based strategies.

    Concrete strategies should implement `on_bar` which is called for every bar
    and may append signals into the internal list via `emit_signal`.
    After running over data, callers can access `signals`.
    """

    def __init__(self, symbol: str):
        self.symbol = symbol
        # keep runtime assignment; type is expressed on the property
        # annotate _signals to satisfy static type checkers
        from typing import List
        self._signals: List[SignalData] = []
        self._started = False
        self._logger = logging.getLogger(f"app.strategies.{self.__class__.__name__}")
        # indicator registry: list of indicator-like objects with on_new_bar
        # Use a Protocol to express the required interface to satisfy static checkers.
        from typing import List
        self._indicators: List[IndicatorLike] = []

    @abstractmethod
    def on_bar(self, bar: Bar) -> None:
        """Process a single bar (in place)."""

    def emit_signal(self, ts: datetime, action: StrategyAction | str, price: float, **metadata) -> None:
        act = StrategyAction(action) if isinstance(action, str) else action
        sig = SignalData(ts=ts, action=act, price=price, symbol=self.symbol, metadata=metadata or {})
        self._signals.append(sig)
        try:
            self._logger.debug("emit_signal: %s", sig)
        except Exception:
            # Avoid raising from logging during strategy execution
            pass
        # Light-weight heuristic to catch suspicious empty trades during debugging
        try:
            import math

            if price == 0 or math.isnan(price):
                self._logger.warning("emit_signal: suspicious price=%s for signal %s", price, sig)
        except Exception:
            # Guard against weird types in price/debugging
            pass

    @property
    def signals(self) -> tuple[SignalData, ...]:
        # Return an immutable tuple to convey the read-only contract and
        # avoid accidental caller-side mutation of the strategy's internal list.
        try:
            self._logger.debug("signals requested, count=%d", len(self._signals))
        except Exception:
            pass
        return tuple(self._signals)

    # Lifecycle hooks
    def on_start(self) -> None:
        """Called once before the first bar is processed."""
        self._started = True

    def on_end(self) -> None:
        """Called once after the last bar is processed."""
        self._started = False

    def reset(self) -> None:
        """Reset internal state and signals."""
        self._signals = []
        self._started = False
        # do not clear registered indicators on reset; registration is explicit
        # but strategy implementations may choose to clear indicator state if needed

    # Indicator registration API
    def register_indicator(self, indicator: object) -> None:
        """Register an indicator-like object to receive on_new_bar(bar_index, bar).

        The registered object must implement `on_new_bar(bar_index: int, bar: Bar)`.
        Duplicate registrations are ignored.
        """
        # runtime check: ensure indicator implements on_new_bar
        if not hasattr(indicator, "on_new_bar"):
            raise TypeError("indicator must implement on_new_bar(bar_index, bar)")
        # Auto-attach: if the indicator exposes a `data` attribute and it is
        # currently unset, prefer the strategy's primary `data` attribute when
        # present. This keeps the registration API simple (no extra params) and
        # implements the 'auto-attach to data' requirement from the design doc.
        try:
            if hasattr(indicator, "data") and getattr(indicator, "data", None) is None:
                strat_data = getattr(self, "data", None)
                if strat_data is not None:
                    try:
                        setattr(indicator, "data", strat_data)
                    except Exception:
                        # non-fatal: avoid interrupting registration for indicators
                        # that may manage data differently.
                        try:
                            self._logger.debug("auto-attach failed for %s", type(indicator).__name__, exc_info=True)
                        except Exception:
                            pass
        except Exception:
            # Defensive: do not allow weird attribute access to break registration
            pass

        if indicator not in self._indicators:
            self._indicators.append(cast(IndicatorLike, indicator))

    def unregister_indicator(self, indicator: object) -> None:
        """Unregister a previously registered indicator."""
        try:
            # cast to IndicatorLike for statically-typed container remove
            self._indicators.remove(cast(IndicatorLike, indicator))
        except ValueError:
            pass

    @property
    def indicators(self) -> tuple[IndicatorLike, ...]:
        """Return registered indicators as an immutable tuple."""
        return tuple(self._indicators)


class SimpleBuyAndHoldStrategy(Strategy):
    """Example strategy that buys on the first bar and holds until end."""

    def __init__(self, symbol: str):
        super().__init__(symbol)
        self._bought = False

    def on_bar(self, bar: Bar) -> None:
        if not self._bought:
            ts = bar.ts
            # OHLCVRow.ts is already a datetime per schema; accept strings defensively
            if isinstance(ts, str):
                str_ts = str(ts)
                ts = datetime.fromisoformat(str_ts.replace('Z', '+00:00'))
            self.emit_signal(ts, StrategyAction.BUY, float(bar.c))
            self._bought = True


