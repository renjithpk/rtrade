from __future__ import annotations
import logging
from datetime import datetime
from typing import Any, cast
import pandas as pd
import yfinance as yf

logger = logging.getLogger(__name__)

def download_ohlcv(symbol: str, interval: str, start: datetime | str | None,
                   end: datetime | str | None, adjust: str = "split") -> pd.DataFrame:
    logger.info(f"[yf_loader] Downloading OHLCV: symbol={symbol}, interval={interval}, "
                f"start={start}, end={end}, adjust={adjust}")
    try:
        # normalize start/end: accept ISO strings (with T and Z) or datetimes
        def _norm(dt: datetime | str | None):
            if dt is None:
                return None
            if isinstance(dt, datetime):
                return dt
            # use pandas to_datetime for robust ISO parsing
            try:
                ts = pd.to_datetime(dt)
                return ts.to_pydatetime()
            except Exception:
                # last resort: try simple replacements (strip 'T' and trailing 'Z')
                try:
                    s = str(dt).replace('T', ' ').replace('Z', '')
                    ts = pd.to_datetime(s)
                    return ts.to_pydatetime()
                except Exception:
                    return dt

        yf_interval = {"1h": "60m"}.get(interval, interval)
        s_arg = _norm(start)
        e_arg = _norm(end)

        df: pd.DataFrame | None = yf.download(
            symbol,
            start=s_arg,
            end=e_arg,
            interval=yf_interval,
            auto_adjust=False,
            progress=False,
            threads=False
        )
        # yfinance may return None on failure; ensure we always return a DataFrame
        if df is None:
            df = pd.DataFrame()
        # help static checkers: df is now a DataFrame
        df = cast(pd.DataFrame, df)
        logger.info(f"[yf_loader] Downloaded dataframe shape={df.shape}")
        return df
    except Exception as e:
        # handle a common yfinance parsing error for ISO strings like '2025-08-27T10:00:00Z'
        if isinstance(e, ValueError) and "unconverted data remains" in str(e):
            logger.warning("[yf_loader] yfinance value error parsing dates, retrying with cleaned strings: %s", e)
            try:
                yf_interval = {"1h": "60m"}.get(interval, interval)
                s = None if start is None else str(start).replace('T', ' ').replace('Z', '')
                en = None if end is None else str(end).replace('T', ' ').replace('Z', '')
                df = yf.download(symbol, start=s, end=en, interval=yf_interval, auto_adjust=False, progress=False, threads=False)
                if df is None:
                    df = pd.DataFrame()
                df = cast(pd.DataFrame, df)
                logger.info(f"[yf_loader] Downloaded dataframe shape={df.shape} (retry)")
                return df
            except Exception:
                logger.exception(f"[yf_loader] Retry failed: {e}")
                raise

        logger.exception(f"[yf_loader] Error downloading data: {e}")
        raise

def get_quote(symbol: str) -> dict:
    t = yf.Ticker(symbol)
    q: Any = t.fast_info

    def _as_float(v: Any) -> float | None:
        try:
            return float(v) if v is not None else None
        except Exception:
            return None

    def _as_int(v: Any) -> int | None:
        try:
            return int(v) if v is not None else None
        except Exception:
            return None

    return {
        "symbol": symbol,
        "last": _as_float(getattr(q, "last_price", None)),
        "bid": _as_float(getattr(q, "bid", None)),
        "ask": _as_float(getattr(q, "ask", None)),
        "bid_size": _as_int(getattr(q, "bid_size", None)),
        "ask_size": _as_int(getattr(q, "ask_size", None)),
        "open": _as_float(getattr(q, "open", None)),
        "high": _as_float(getattr(q, "day_high", None)),
        "low": _as_float(getattr(q, "day_low", None)),
        "prev_close": _as_float(getattr(q, "previous_close", None)),
        "volume": _as_int(getattr(q, "last_volume", None)),
        "ts": None,
    }
