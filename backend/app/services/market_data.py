# app/services/market_data.py
from datetime import datetime
from app.schemas.market import Interval, Adjust, OHLCVResponse, OHLCVRow, Quote
from app.providers.base import MarketDataProvider
from app.services.storage import parquet_cache  # <-- now exists
import logging

logger = logging.getLogger(__name__)

class MarketDataService:
    def __init__(self, provider: MarketDataProvider):
        self.p = provider

    def ohlcv(self, symbol: str, interval: Interval, start: datetime | None, end: datetime | None,
              adjust: Adjust) -> OHLCVResponse:
        cache_key = f"{symbol}|{interval.value}|{start}|{end}|{adjust.value}"
        logger.debug(f"[MarketDataService] Looking up cache key={cache_key}")

        try:
            cached = parquet_cache.get(cache_key, ttl_seconds=None)
            if cached is not None:
                logger.info(f"[MarketDataService] Cache hit for {symbol} {interval.value} ({start}→{end})")
                rows = [OHLCVRow(**r) for r in cached]
                return OHLCVResponse(symbol=symbol, interval=interval, adjust=adjust, rows=rows)

            logger.info(f"[MarketDataService] Cache miss for {symbol} {interval.value} ({start}→{end}), calling provider")
            resp: OHLCVResponse = self.p.ohlcv(symbol, interval, start, end, adjust)

            # sanity filter
            filtered = [r for r in resp.rows if r.l <= r.o <= r.h and r.l <= r.c <= r.h]
            filtered.sort(key=lambda r: r.ts)

            logger.debug(f"[MarketDataService] Provider returned {len(resp.rows)} rows, {len(filtered)} after filter")
            parquet_cache.set(cache_key, [r.model_dump(mode="json") for r in filtered])
            logger.debug(f"[MarketDataService] Cached {len(filtered)} rows under key={cache_key}")

            return OHLCVResponse(symbol=symbol, interval=interval, adjust=adjust, rows=filtered)

        except Exception as e:
            logger.exception(f"[MarketDataService] Error in ohlcv for {symbol}: {e}")
            raise

    def quote(self, symbol: str) -> Quote:
        logger.debug(f"[MarketDataService] Fetching quote for {symbol}")
        return self.p.quote(symbol)
