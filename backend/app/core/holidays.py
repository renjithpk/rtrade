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
from zoneinfo import ZoneInfo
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
def session_hours(exchange: Optional[str], start: date, end: date, prefer_tz: Optional[str] = None) -> Optional[tuple[str, str, str]]:
    """Return (startHH:MM, endHH:MM, timezone) for typical regular session within [start, end].
    Uses exchange calendar. If prefer_tz is provided (IANA), session times are
    expressed in that timezone; otherwise uses the exchange calendar's tz or a
    sensible fallback. Returns None if unavailable.
    """
    try:
        code = _pmc_code(exchange)
        if not code:
            return None
        import pandas_market_calendars as mcal  # type: ignore
        import pandas as pd

        cal = mcal.get_calendar(code)
        sched = cal.schedule(start_date=start.isoformat(), end_date=end.isoformat())
        if sched is None or sched.empty:
            return None

        # Determine timezone robustly (cal.tz can be a tzinfo or a name); allow override
        tz = None
        tzname: Optional[str] = None
        if prefer_tz:
            try:
                tz = ZoneInfo(prefer_tz)
                tzname = prefer_tz
            except Exception:
                tz = None
                tzname = None
        cal_tz = getattr(cal, "tz", None)
        if tz is None and isinstance(cal_tz, str):
            tzname = cal_tz
            try:
                tz = ZoneInfo(tzname)
            except Exception:
                tz = None
        elif tz is None and cal_tz is not None:
            # tzinfo-like object
            try:
                tzname = getattr(cal_tz, "zone", None) or getattr(cal_tz, "key", None) or str(cal_tz)
            except Exception:
                tzname = None
            tz = cal_tz  # assume tzinfo-like
        if tz is None:
            # Fallback mapping
            tzname = "Asia/Kolkata" if (exchange or "").upper() in {"NSE", "BSE"} else "UTC"
            try:
                tz = ZoneInfo(tzname)
            except Exception:
                tzname = "UTC"
                tz = ZoneInfo("UTC")

        opens_local = pd.to_datetime(sched["market_open"]).dt.tz_convert(tz).dt.strftime("%H:%M").tolist()
        closes_local = pd.to_datetime(sched["market_close"]).dt.tz_convert(tz).dt.strftime("%H:%M").tolist()

        # Choose most common times within range
        from collections import Counter
        open_mode = Counter(opens_local).most_common(1)[0][0]
        close_mode = Counter(closes_local).most_common(1)[0][0]
        return open_mode, close_mode, tzname or "UTC"
    except Exception:
        return None
