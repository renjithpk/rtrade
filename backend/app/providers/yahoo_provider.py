import logging
from datetime import datetime, timezone
import pandas as pd
from app.providers.base import MarketDataProvider
from app.data.loaders.yf_loader import download_ohlcv, get_quote
from app.schemas.market import OHLCVRow, OHLCVResponse, Quote, Interval, Adjust

logger = logging.getLogger(__name__)

class YahooProvider(MarketDataProvider):
    def ohlcv(self, symbol, interval: Interval, start=None, end=None, adjust: Adjust = Adjust.split) -> OHLCVResponse:
        logger.info(f"[YahooProvider] ohlcv called with symbol={symbol}, interval={interval}, "
                    f"start={start}, end={end}, adjust={adjust}")

        try:
            df: pd.DataFrame = download_ohlcv(symbol, interval.value, start, end, adjust.value)

            if df.empty:
                logger.warning(f"[YahooProvider] No data returned for {symbol}")
                return OHLCVResponse(symbol=symbol, interval=interval, adjust=adjust, rows=[])

            # enforce UTC
            if df.index.tz is None:
                df = df.tz_localize("UTC")
            else:
                df = df.tz_convert("UTC")

            # flatten MultiIndex if present
            if isinstance(df.columns, pd.MultiIndex):
                df.columns = [c[0] for c in df.columns]

            # rename Yahoo → internal
            df = df.rename(columns={
                "Open": "o",
                "High": "h",
                "Low": "l",
                "Close": "c",
                "Adj Close": "ac",
                "Volume": "v"
            })

            # select required cols and reset index
            df = df[["o", "h", "l", "c", "ac", "v"]].reset_index()

            # ensure all col names are strings
            df.columns = [c if isinstance(c, str) else "_".join([str(x) for x in c if x]) for c in df.columns]

            # rename the first column (date) to ts
            df = df.rename(columns={df.columns[0]: "ts"})

            rows = [OHLCVRow(**rec) for rec in df.to_dict("records")]
            logger.info(f"[YahooProvider] Returning {len(rows)} rows for {symbol}")

            return OHLCVResponse(
                symbol=symbol,
                interval=interval,
                adjust=adjust,
                rows=rows
            )
        except Exception as e:
            logger.exception(f"[YahooProvider] Error in ohlcv: {e}")
            raise

    def quote(self, symbol: str) -> Quote:
        logger.info(f"[YahooProvider] quote called with symbol={symbol}")
        try:
            q = get_quote(symbol)
            # ensure ts is present per schema
            q.setdefault("ts", datetime.now(timezone.utc))
            return Quote(**q)
        except Exception as e:
            logger.exception(f"[YahooProvider] Error in quote: {e}")
            raise
