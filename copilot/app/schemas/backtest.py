"""Minimal backtest schema shim to satisfy imports in local strategies."""
try:
    from pydantic import BaseModel
except Exception:  # pragma: no cover - fallback
    BaseModel = object  # type: ignore

    def Field(default=None, **kwargs):  # minimal fallback
        return default

from typing import Optional


class StrategyCommonParams:
    commission_bps: float = 0.0
    symbol: Optional[str] = None


__all__ = ["StrategyCommonParams"]
