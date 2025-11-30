from __future__ import annotations

from typing import Any, Iterable, List, Optional

from app.indicators.base import Indicator


class SMA(Indicator):
    """Simple Moving Average indicator.

    Usage:
      SMA(period=10)                # attach later or auto-attach to strategy feed
      SMA(self.data.close, period=10)  # explicitly pass a series

    The SMA stores values in a single line named 'sma'.
    """

    def __init__(self, data: Optional[Iterable[float]] = None, *, period: int = 10, name: Optional[str] = None) -> None:
        super().__init__(data=data, name=name)
        if period < 1:
            raise ValueError("period must be >= 1")
        self.period = period
        self.sma = self.add_line("sma")
        # if data is a pre-populated iterable, compute whole series
        if data is not None:
            self._compute_from_sequence(list(data))

    def _compute_from_sequence(self, seq: List[Optional[float]]) -> None:
        window: List[float] = []
        for v in seq:
            if v is None:
                window.append(float('nan'))
                self.sma.append(float('nan'))
                continue
            window.append(v)
            if len(window) > self.period:
                window.pop(0)
            if len(window) < self.period:
                # warm-up
                self.sma.append(float('nan'))
            else:
                self.sma.append(sum(window) / len(window))

    def on_new_bar(self, bar_index: int, bar: Any) -> None:
        # bar may be a numeric close value or an object with .c or .close
        if hasattr(bar, "c"):
            v = getattr(bar, "c")
        elif hasattr(bar, "close"):
            v = getattr(bar, "close")
        else:
            v = bar
        # compute next value
        # reuse last (len-1 .. ) values to compute window
        # extract recent raw closes from the sma line length context isn't stored here, so we keep a small buffer
        # For simplicity, we will compute using previous SMA history and previous raw values stored on the indicator
        if not hasattr(self, "_raw_values"):
            self._raw_values: List[Optional[float]] = []
        self._raw_values.append(v)
        seq = self._raw_values
        # compute only the newly appended value
        if len(seq) < self.period:
            self.sma.append(float('nan'))
        else:
            window = [x for x in seq[-self.period:] if x is not None]
            if len(window) < self.period:
                self.sma.append(float('nan'))
            else:
                self.sma.append(sum(window) / self.period)

    def is_ready(self) -> bool:
        return len(self.sma) >= self.period
