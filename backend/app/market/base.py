from typing import Iterable
from app.schemas.market import Interval, Adjust, OHLCVRow, Quote, OHLCVResponse

class MarketDataProvider:
    # Providers are expected to return an OHLCVResponse object which contains
    # metadata and a list of typed OHLCVRow entries. Keep this signature so
    # concrete providers (CsvProvider, YahooProvider, ...) and consumers
    # (MarketDataService, API routes) agree on the contract.
    def ohlcv(self, symbol: str, interval: Interval, start=None, end=None,
              adjust: Adjust = Adjust.split) -> OHLCVResponse:
        raise NotImplementedError

    def quote(self, symbol: str) -> Quote:
        raise NotImplementedError
