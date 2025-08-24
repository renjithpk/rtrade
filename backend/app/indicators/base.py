from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence


class NotReadyError(RuntimeError):
    pass


class Line:
    """A simple time-series line for indicator outputs.

    Stores computed values in a list where the last element is the most recent (index 0).
    Supports indexing with offsets: 0 -> current, -1 -> previous, etc.
    """

    def __init__(self, name: str) -> None:
        self.name: str = name
        self._values: List[Optional[float]] = []

    def append(self, value: Optional[float]) -> None:
        self._values.append(value)

    def __getitem__(self, offset: int) -> Optional[float]:
        # list-style indexing: 0 -> first element, negative indexes allowed (-1 last)
        if not self._values:
            raise IndexError("line is empty")
        if offset >= 0:
            if offset >= len(self._values):
                raise IndexError("index out of range")
            return self._values[offset]
        # negative index
        idx = len(self._values) + offset
        if idx < 0:
            raise IndexError("requested offset beyond stored history")
        return self._values[idx]

    def __len__(self) -> int:
        return len(self._values)

    def as_list(self) -> List[Optional[float]]:
        """Return a copy of stored values."""
        return list(self._values)


class Indicator:
    def __init__(self, data: Optional[Any] = None, *, name: Optional[str] = None) -> None:
        self.data: Optional[Any] = data
        self.name: str = name or self.__class__.__name__
        self.lines: Dict[str, Line] = {}

    def add_line(self, name: str) -> Line:
        line = Line(name)
        self.lines[name] = line
        return line

    def get_line(self, name: str) -> Line:
        return self.lines[name]

    def is_ready(self) -> bool:  # override in subclasses
        return True

    # Hook for engine to push new bar values (subclasses should override)
    def on_new_bar(self, bar_index: int, bar: Any) -> None:  # pragma: no cover - overridden
        raise NotImplementedError()

    # Convenience single-line indexing for single-line indicators
    def __getitem__(self, offset: int) -> Optional[float]:
        if not self.lines:
            raise IndexError("indicator has no lines")
        # use first line as default
        first = next(iter(self.lines.values()))
        # semantic: indicator[0] -> current (last element), indicator[-1] -> previous
        # Map offsets relative to the "current" (last element):
        #   indicator[0]  -> line[-1]
        #   indicator[-1] -> line[-2]
        #   indicator[-2] -> line[-3]
        if offset == 0:
            return first[-1]
        if offset < 0:
            # translate offset so negative n maps to line[(n-1)]
            return first[offset - 1]
        raise IndexError("positive offsets unsupported; use 0 or negative offsets")
