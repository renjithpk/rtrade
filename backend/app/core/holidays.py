"""
Holiday calendar helpers using pandas_market_calendars.

- Provides exchange → calendar mapping (NSE→XNSE, BSE→XBOM).
- load_holidays: returns exchange holiday dates (YYYY-MM-DD) within a range.
- trading_days: returns exchange trading session dates within a range.

If a calendar is unavailable or inputs are insufficient, functions return None.
"""

from __future__ import annotations

from functools import lru_cache
from datetime import date
from typing import List, Optional
import logging


logger = logging.getLogger(__name__)


def _pmc_code(exchange: str | None) -> Optional[str]:
    if not exchange:
        return None
    ex = exchange.upper()
    if ex == "NSE":
        return "XNSE"
    if ex == "BSE":
        return "XBOM"
    return None


@lru_cache(maxsize=256)
def load_holidays(exchange: Optional[str], start: Optional[date], end: Optional[date]) -> Optional[List[str]]:
    """
    Return sorted list of holiday dates (YYYY-MM-DD) for the given exchange
    within [start, end]. Tries pandas_market_calendars first; falls back to
    CSV-based lists. Returns None if nothing available.
    """
    if not exchange:
        return None

    # Try pandas_market_calendars for authoritative trading holidays/closures
    try:
        code = _pmc_code(exchange)
        if code and start is not None and end is not None:
            # Lazy imports to avoid hard dependency at import time
            import pandas_market_calendars as mcal  # type: ignore
            import pandas as pd  # ensure available per project deps

            cal = mcal.get_calendar(code)
            sched = cal.schedule(start_date=start.isoformat(), end_date=end.isoformat())
            trading_days = set(pd.to_datetime(sched.index).date)
            all_weekdays = list(pd.date_range(start=start, end=end, freq="B").date)
            hol = [d.isoformat() for d in all_weekdays if d not in trading_days]
            return sorted(hol)
    except Exception:
        # Ignore and return None
        return None


@lru_cache(maxsize=256)
def trading_days(exchange: Optional[str], start: date, end: date) -> Optional[List[date]]:
    """Return list of trading session dates (as date objects) for [start, end].
    Uses pandas_market_calendars when available. Returns None if unavailable.
    """
    try:
        code = _pmc_code(exchange)
        if not code:
            return None
        import pandas_market_calendars as mcal  # type: ignore
        import pandas as pd
        cal = mcal.get_calendar(code)
        sched = cal.schedule(start_date=start.isoformat(), end_date=end.isoformat())
        return list(pd.to_datetime(sched.index).date)
    except Exception:
        return None


@lru_cache(maxsize=256)
def session_hours(exchange: Optional[str], start: date, end: date) -> Optional[tuple[str, str, str]]:
    """Return (startHH:MM, endHH:MM, timezone) for typical regular session within [start, end].
    Uses exchange calendar. Returns None if unavailable.
    """
    try:
        code = _pmc_code(exchange)
        if not code:
            return None
        import pandas_market_calendars as mcal  # type: ignore
        import pandas as pd
        import pytz

        cal = mcal.get_calendar(code)
        sched = cal.schedule(start_date=start.isoformat(), end_date=end.isoformat())
        if sched is None or sched.empty:
            return None

        # Determine timezone: prefer calendar tz if present, else sensible default
        tzname = getattr(cal, "tz", None)
        if not tzname:
            # Fallback mapping
            tzname = "Asia/Kolkata" if (exchange or "").upper() in {"NSE", "BSE"} else "UTC"
        try:
            tz = pytz.timezone(tzname)
        except Exception:
            tzname = "UTC"
            tz = pytz.UTC

        opens_local = pd.to_datetime(sched["market_open"]).dt.tz_convert(tz).dt.strftime("%H:%M").tolist()
        closes_local = pd.to_datetime(sched["market_close"]).dt.tz_convert(tz).dt.strftime("%H:%M").tolist()

        # Choose most common times within range
        from collections import Counter
        open_mode = Counter(opens_local).most_common(1)[0][0]
        close_mode = Counter(closes_local).most_common(1)[0][0]
        return open_mode, close_mode, tzname
    except Exception:
        return None
