from __future__ import annotations
from datetime import datetime, timezone, timedelta
import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import pandas as pd


def parse_tz(tz_str: str | None):
    """Return a tzinfo for an IANA name (e.g. 'Asia/Kolkata') or an offset like '+05:30'.
    If tz_str is None or 'UTC', returns timezone.utc.
    Raises ValueError for unknown values.
    """
    if tz_str is None:
        return timezone.utc
    s = str(tz_str).strip()
    if s.upper() in ("UTC", "Z"):
        return timezone.utc
    # try IANA name
    try:
        return ZoneInfo(s)
    except Exception:
        # try offset like +05:30 or -0530
        m = re.match(r"^([+-])(\d{2}):?(\d{2})$", s)
        if m:
            sign = 1 if m.group(1) == "+" else -1
            hours = int(m.group(2))
            mins = int(m.group(3))
            return timezone(timedelta(hours=sign * hours, minutes=sign * mins))

    raise ValueError(f"Unknown timezone: {tz_str}")


def to_utc_iso(value: datetime | str | None) -> str:
    """Normalize input (datetime or string) to a canonical UTC ISO string with trailing Z.
    Returns empty string for None to keep cache keys concise.
    Naive datetimes/strings are treated as UTC.
    """
    if value is None:
        return ""

    if isinstance(value, datetime):
        dt = value
    else:
        # use pandas to get robust parsing similar to other loaders
        try:
            dt = pd.to_datetime(value)
            dt = dt.to_pydatetime()
        except Exception:
            # last resort: try simple cleanup
            s = str(value).replace("T", " ").replace("Z", "")
            dt = pd.to_datetime(s).to_pydatetime()

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)

    return dt.isoformat().replace("+00:00", "Z")
