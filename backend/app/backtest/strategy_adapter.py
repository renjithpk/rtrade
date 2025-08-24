from typing import List, Dict, Any, Union, Iterable, Mapping, Optional
from datetime import datetime, timezone
from collections.abc import Sized
from app.backtest.signals import Signal, SignalAction
from app.strategies.base import SignalData
import logging

_logger = logging.getLogger("app.backtest.strategy_adapter")

SignalLike = Union[SignalData, Mapping[str, Any]]


def adapt_signals(raw_signals: Iterable[SignalLike]) -> List[Signal]:
    """Convert typed SignalData or legacy dicts to `Signal` models.

    Accept any iterable (lists, tuples, generators) of SignalData or mapping-like
    dicts to keep the API flexible and covariant.
    """
    out: List[Signal] = []
    # Attempt to get a length if raw_signals is a Sized sequence
    count: Optional[int]
    try:
        count = len(raw_signals) if isinstance(raw_signals, Sized) else None
    except Exception:
        count = None
    _logger.debug("adapt_signals called, raw_signals_count=%s", count)
    def _ensure_aware(dt: Optional[Any]) -> datetime:
        if dt is None:
            # mypy expects a datetime; use epoch as safe fallback (UTC)
            return datetime.fromtimestamp(0, tz=timezone.utc)
        if isinstance(dt, str):
            # parse string-ish timestamps defensively
            parsed = datetime.fromisoformat(dt.replace('Z', '+00:00'))
            dt = parsed
        if dt.tzinfo is None or dt.tzinfo.utcoffset(dt) is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)

    for s in raw_signals:
        _logger.debug("adapting signal raw=%r", s)
        if isinstance(s, SignalData):
            ts = _ensure_aware(s.ts)
            # StrategyAction -> convert to backtest SignalAction by name/value
            action = SignalAction(s.action.value) if hasattr(s.action, 'value') else SignalAction(s.action)
            price = s.price
            symbol = s.symbol
            metadata = s.metadata or {}
        else:
            # Mapping[str, Any]
            ts_raw = s["ts"]
            ts = _ensure_aware(ts_raw)
            action = SignalAction(s["action"]) if isinstance(s["action"], str) else s["action"]
            price = float(s["price"])
            symbol = s["symbol"]
            metadata = s.get("metadata", {})

        converted = Signal(ts=ts, action=action, price=price, symbol=symbol, metadata=metadata)
        out.append(converted)
        try:
            _logger.debug("adapted -> %s", converted)
        except Exception:
            pass
    return out
