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
        yf_interval = {"1h": "60m"}.get(interval, interval)
        df = yf.download(
            symbol,
            start=start,
            end=end,
            interval=yf_interval,
            auto_adjust=False,
            progress=False,
            threads=False
        )
        logger.info(f"[yf_loader] Downloaded dataframe shape={df.shape}")
        return df
    except Exception as e:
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
