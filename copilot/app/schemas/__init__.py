"""Schemas shim re-exporting minimal pydantic models for local development."""
try:
    from .backtest import StrategyCommonParams
    from .market import OHLCVRow, Interval
except Exception:
    StrategyCommonParams = object
    OHLCVRow = object
    Interval = object

__all__ = ["StrategyCommonParams", "OHLCVRow", "Interval"]
