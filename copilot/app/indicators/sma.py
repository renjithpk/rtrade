"""A minimal SMA indicator useful for local testing and to satisfy imports."""
from __future__ import annotations
from typing import overload

class SMA:
    """Simple moving average indicator.

    This implementation keeps a sliding window of raw prices and appends the
    computed average to an internal values list. `__getitem__` returns the most
    recent average for index 0, previous averages for negative indices, and a
    slice of averages for slices.
    """

    def __init__(self, period: int):
        self.period = int(period)
        # recent raw prices used to compute the average
        self._prices: list[float] = []
        # computed SMA values (one per bar after enough samples)
        self._values: list[float] = []

    @overload
    def __getitem__(self, idx: int) -> float | None: ...

    @overload
    def __getitem__(self, idx: slice) -> list[float]: ...

    def __getitem__(self, idx: int | slice):
        if isinstance(idx, slice):
            return self._values[idx]
        if idx == 0:
            return self._values[-1] if self._values else None
        if idx < 0:
            i = len(self._values) + idx
            return self._values[i] if 0 <= i < len(self._values) else None
        raise IndexError

    def is_ready(self) -> bool:
        # indicator is "ready" once we have computed at least one SMA value
        return len(self._values) >= 1

    def on_new_bar(self, bar_index: int, bar) -> None:
        price = getattr(bar, 'c', None)
        if price is None:
            return
        p = float(price)
        self._prices.append(p)
        # keep only last `period` raw prices
        if len(self._prices) > self.period:
            self._prices = self._prices[-self.period:]

        # compute SMA only when we have enough prices
        if len(self._prices) >= self.period:
            avg = sum(self._prices[-self.period:]) / float(self.period)
            self._values.append(avg)

__all__ = ["SMA"]
