from __future__ import annotations

from typing import Any, List, Optional

from app.indicators.base import Indicator


class ATR(Indicator):
    """Average True Range indicator.

    Lines:
      - tr: True Range values
      - atr: ATR values (Wilder smoothing by default)

    Usage: ATR(period=14)
    """

    def __init__(self, period: int = 14, *, name: Optional[str] = None) -> None:
        super().__init__(name=name)
        if period < 1:
            raise ValueError("period must be >= 1")
        self.period = period
        self.tr = self.add_line("tr")
        self.atr = self.add_line("atr")
        self._prev_close: Optional[float] = None

    def _compute_tr(self, high: float, low: float, prev_close: Optional[float]) -> float:
        if prev_close is None:
            return high - low
        a = high - low
        b = abs(high - prev_close)
        c = abs(low - prev_close)
        return max(a, b, c)

    def on_new_bar(self, bar_index: int, bar: Any) -> None:
        # Accept pydantic OHLC row or simple object with .h/.high, .l/.low, .c/.close
        if hasattr(bar, "h"):
            high = float(getattr(bar, "h"))
        elif hasattr(bar, "high"):
            high = float(getattr(bar, "high"))
        else:
            raise TypeError("bar must have high/h attribute")

        if hasattr(bar, "l"):
            low = float(getattr(bar, "l"))
        elif hasattr(bar, "low"):
            low = float(getattr(bar, "low"))
        else:
            raise TypeError("bar must have low/l attribute")

        if hasattr(bar, "c"):
            close = float(getattr(bar, "c"))
        elif hasattr(bar, "close"):
            close = float(getattr(bar, "close"))
        else:
            close = None

        tr = self._compute_tr(high, low, self._prev_close)
        self.tr.append(tr)

        # ATR warm-up handling
        if len(self.tr) < self.period:
            self.atr.append(float("nan"))
        elif len(self.tr) == self.period:
            # first ATR is simple average of first N TRs
            first = sum([v for v in self.tr.as_list()[-self.period:] if v is not None]) / self.period
            self.atr.append(first)
        else:
            # Wilder smoothing
            prev_atr = self.atr[-1]
            # prev_atr may be NaN; coerce to float and handle NaN defensively
            # prev_atr may be None or NaN; handle both cases
            import math

            if prev_atr is None:
                prev_atr_f = float("nan")
            else:
                prev_atr_f = float(prev_atr)
                if math.isnan(prev_atr_f):
                    # fall back to using the simple average of recent TRs
                    recent = [v for v in self.tr.as_list()[-self.period:] if v is not None]
                    if recent:
                        prev_atr_f = sum(recent) / len(recent)
                    else:
                        prev_atr_f = float("nan")
            new_atr = ((prev_atr_f * (self.period - 1)) + tr) / self.period
            self.atr.append(new_atr)

        # advance prev_close for next bar
        if close is not None:
            self._prev_close = close

    def is_ready(self) -> bool:
        return len(self.atr) >= self.period and self.atr[-1] == self.atr[-1]
