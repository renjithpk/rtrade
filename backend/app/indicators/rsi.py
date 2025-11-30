from __future__ import annotations

from typing import Any, List, Optional

from app.indicators.base import Indicator


class RSI(Indicator):
    """Relative Strength Index (classic Wilder smoothing).

    Produces a single line 'rsi' in range [0,100], warm-up until period filled.
    """

    def __init__(self, data: Optional[List[Optional[float]]] = None, *, period: int = 14, name: Optional[str] = None) -> None:
        super().__init__(data=data, name=name)
        if period < 1:
            raise ValueError("period must be >= 1")
        self.period = period
        self.rsi = self.add_line("rsi")
        if data is not None:
            self._compute_from_sequence(list(data))

    def _compute_from_sequence(self, seq: List[Optional[float]]) -> None:
        gains = []
        losses = []
        prev = None
        avg_gain = None
        avg_loss = None
        for v in seq:
            if v is None:
                self.rsi.append(float('nan'))
                prev = None
                continue
            if prev is None:
                self.rsi.append(float('nan'))
                prev = v
                continue
            change = v - prev
            gain = max(change, 0.0)
            loss = max(-change, 0.0)
            gains.append(gain)
            losses.append(loss)
            if avg_gain is None:
                if len(gains) < self.period:
                    self.rsi.append(float('nan'))
                else:
                    avg_gain = sum(gains[-self.period:]) / self.period
                    avg_loss = sum(losses[-self.period:]) / self.period
                    if avg_loss != 0:
                        rs = avg_gain / avg_loss
                        self.rsi.append(100 - 100 / (1 + rs))
                    else:
                        self.rsi.append(100.0)
            else:
                assert avg_gain is not None and avg_loss is not None
                avg_gain = (avg_gain * (self.period - 1) + gain) / self.period
                avg_loss = (avg_loss * (self.period - 1) + loss) / self.period
                if avg_loss != 0:
                    rs = avg_gain / avg_loss
                    self.rsi.append(100 - 100 / (1 + rs))
                else:
                    self.rsi.append(100.0)
            prev = v

    def on_new_bar(self, bar_index: int, bar: Any) -> None:
        if hasattr(bar, "c"):
            v = getattr(bar, "c")
        elif hasattr(bar, "close"):
            v = getattr(bar, "close")
        else:
            v = bar

        if not hasattr(self, "_prev"):
            self._prev = None
            self._gains: List[float] = []
            self._losses: List[float] = []
            self._avg_gain: Optional[float] = None
            self._avg_loss: Optional[float] = None

        if self._prev is None:
            self.rsi.append(float('nan'))
            self._prev = v
            return

        change = v - self._prev
        gain = max(change, 0.0)
        loss = max(-change, 0.0)
        self._gains.append(gain)
        self._losses.append(loss)

        if self._avg_gain is None:
            if len(self._gains) < self.period:
                self.rsi.append(float('nan'))
            else:
                self._avg_gain = sum(self._gains[-self.period:]) / self.period
                self._avg_loss = sum(self._losses[-self.period:]) / self.period
                if self._avg_loss != 0:
                    rs = self._avg_gain / self._avg_loss
                    self.rsi.append(100 - 100 / (1 + rs))
                else:
                    self.rsi.append(100.0)
        else:
            assert self._avg_gain is not None and self._avg_loss is not None
            # narrow to local floats
            ag: float = self._avg_gain
            al: float = self._avg_loss
            ag = (ag * (self.period - 1) + gain) / self.period
            al = (al * (self.period - 1) + loss) / self.period
            self._avg_gain = ag
            self._avg_loss = al
            if al != 0:
                rs = ag / al
                self.rsi.append(100 - 100 / (1 + rs))
            else:
                self.rsi.append(100.0)

        self._prev = v

    def is_ready(self) -> bool:
        return len(self.rsi) >= self.period
