"""App shim package that re-exports framework type stubs for local development."""
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    # During type-checking, import the real types from framework_types
    from framework_types import (
        Strategy,
        StrategyAction,
        Bar,
        SignalData,
        StrategyCommonParams,
        OHLCVRow,
        Interval,
    )

# Runtime imports are lightweight re-exports to keep code runnable if framework_types exists
try:
    from framework_types import (
        Strategy,
        StrategyAction,
        Bar,
        SignalData,
        StrategyCommonParams,
        OHLCVRow,
        Interval,
    )
except Exception:
    # Provide minimal fallbacks so importing `app` doesn't raise at runtime in simple scripts
    Strategy = object
    StrategyAction = object
    Bar = object
    SignalData = object
    StrategyCommonParams = object
    OHLCVRow = object
    Interval = object

__all__ = [
    "Strategy",
    "StrategyAction",
    "Bar",
    "SignalData",
    "StrategyCommonParams",
    "OHLCVRow",
    "Interval",
]
