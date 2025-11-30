"""Base strategy shim used by local strategies for imports.

This module intentionally keeps runtime minimal and points to `framework_types` for
type information used by the editor and type checkers.
"""

# Import runtime and type information from framework_types
from framework_types.strategy import Strategy, StrategyAction, Bar, SignalData

__all__ = ["Strategy", "StrategyAction", "Bar", "SignalData"]
