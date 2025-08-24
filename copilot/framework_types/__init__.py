"""Minimal type definitions for the trading framework used for IDE support.

These are type-only stubs and not full runtime implementations. They allow
strategies in this repository to import from `app.*` or `framework_types.*`
for editor autocompletion and static checking.
"""
from .strategy import Strategy, StrategyAction, Bar, SignalData
from .params import StrategyCommonParams
from .market import OHLCVRow, Interval

__all__ = [
    "Strategy",
    "StrategyAction",
    "Bar",
    "SignalData",
    "StrategyCommonParams",
    "OHLCVRow",
    "Interval",
]
