from __future__ import annotations

from typing import Any, List, Optional

from app.indicators.base import Indicator


class EMA(Indicator):
    """Exponential Moving Average.

    Seeds the first EMA value with the SMA of the first `period` values, then
    applies standard EMA recursion: ema = alpha * price + (1-alpha) * prev_ema
    """

    def __init__(self, data: Optional[List[Optional[float]]] = None, *, period: int = 10, name: Optional[str] = None) -> None:
        super().__init__(data=data, name=name)
        if period < 1:
            raise ValueError("period must be >= 1")
        self.period = period
        self.ema = self.add_line("ema")
        if data is not None:
            self._compute_from_sequence(list(data))

    def _compute_from_sequence(self, seq: List[Optional[float]]) -> None:
        alpha = 2.0 / (self.period + 1)
        prev: Optional[float] = None
        window: List[float] = []
        for v in seq:
            if v is None:
                self.ema.append(float('nan'))
                continue
            window.append(v)
            if prev is None:
                if len(window) < self.period:
                    self.ema.append(float('nan'))
                else:
                    # seed with SMA
                    prev = sum(window[-self.period:]) / self.period
                    self.ema.append(prev)
            else:
                prev = alpha * v + (1 - alpha) * prev
                self.ema.append(prev)

    def on_new_bar(self, bar_index: int, bar: Any) -> None:
        if hasattr(bar, "c"):
            v = getattr(bar, "c")
        elif hasattr(bar, "close"):
            v = getattr(bar, "close")
        else:
            v = bar

        if not hasattr(self, "_raw"):
            self._raw: List[Optional[float]] = []
        self._raw.append(v)

        # compute incremental
        alpha = 2.0 / (self.period + 1)
        if not hasattr(self, "_prev_ema"):
            # try to seed when we have enough raw values
            if len(self._raw) < self.period:
                self.ema.append(float('nan'))
                return
            seed = sum([x for x in self._raw[-self.period:] if x is not None]) / self.period
            self._prev_ema = seed
            self.ema.append(self._prev_ema)
            return

        self._prev_ema = alpha * v + (1 - alpha) * self._prev_ema
        self.ema.append(self._prev_ema)

    def is_ready(self) -> bool:
        return len(self.ema) >= self.period
