"""Type stubs for strategy framework - IDE support only."""
from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Protocol, Any, Dict, Optional, Tuple, overload
from datetime import datetime
from enum import Enum
from dataclasses import dataclass


class StrategyAction(str, Enum):
    BUY = "BUY"
    SELL = "SELL"
    CLOSE = "CLOSE"


@dataclass
class SignalData:
    # Allow ts to be datetime or ISO string to match common usage in strategies
    ts: datetime | str
    action: StrategyAction
    price: float
    symbol: str
    metadata: Optional[Dict[str, Any]] = None


class IndicatorLike(Protocol):
    def on_new_bar(self, bar_index: int, bar: Any) -> None: ...


class Strategy(ABC):
    template: str
    params_model: type
    description: str

    def __init__(self, symbol: str) -> None:
        self.symbol = symbol
        self._signals: list[SignalData] = []
        self._indicators: list[IndicatorLike] = []

    @abstractmethod
    def on_bar(self, bar: Any) -> None: ...

    def emit_signal(self, ts: datetime | str, action: StrategyAction | str, price: float, **metadata: Any) -> None: ...

    def register_indicator(self, indicator: Any) -> None: ...

    def unregister_indicator(self, indicator: Any) -> None: ...

    @property
    def signals(self) -> Tuple[SignalData, ...]:
        return tuple(self._signals)

    @property
    def indicators(self) -> Tuple[IndicatorLike, ...]:
        return tuple(self._indicators)

    def on_start(self) -> None: ...

    def on_end(self) -> None: ...

    def reset(self) -> None:
        self._signals = []


class Bar:
    ts: datetime | str
    o: float
    h: float
    l: float
    c: float
    v: float
