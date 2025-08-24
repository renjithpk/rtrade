from __future__ import annotations
import logging
from datetime import datetime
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

        df = yf.download(
            symbol,
            start=s_arg,
            end=e_arg,
            interval=yf_interval,
            auto_adjust=False,
            progress=False,
            threads=False
        )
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
                logger.info(f"[yf_loader] Downloaded dataframe shape={df.shape} (retry)")
                return df
            except Exception:
                logger.exception(f"[yf_loader] Retry failed: {e}")
                raise

        logger.exception(f"[yf_loader] Error downloading data: {e}")
        raise

def get_quote(symbol: str) -> dict:
    t = yf.Ticker(symbol)
    q = t.fast_info
    return {
        "symbol": symbol,
        "last": float(q.last_price) if getattr(q, "last_price", None) is not None else None,
        "bid": float(q.bid) if getattr(q, "bid", None) is not None else None,
        "ask": float(q.ask) if getattr(q, "ask", None) is not None else None,
        "bid_size": int(q.bid_size) if getattr(q, "bid_size", None) is not None else None,
        "ask_size": int(q.ask_size) if getattr(q, "ask_size", None) is not None else None,
        "open": float(q.open) if getattr(q, "open", None) is not None else None,
        "high": float(q.day_high) if getattr(q, "day_high", None) is not None else None,
        "low": float(q.day_low) if getattr(q, "day_low", None) is not None else None,
        "prev_close": float(q.previous_close) if getattr(q, "previous_close", None) is not None else None,
        "volume": int(q.last_volume) if getattr(q, "last_volume", None) is not None else None,
        "ts": None,
    }
