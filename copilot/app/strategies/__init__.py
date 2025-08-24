"""Strategy package shim re-exporting base strategy types."""
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from framework_types.strategy import Strategy, StrategyAction, Bar, SignalData

try:
    from framework_types.strategy import Strategy, StrategyAction, Bar, SignalData
except Exception:
    Strategy = object
    StrategyAction = object
    Bar = object
    SignalData = object

__all__ = ["Strategy", "StrategyAction", "Bar", "SignalData"]
