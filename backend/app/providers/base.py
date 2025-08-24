from typing import Iterable
from app.schemas.market import Interval, Adjust, OHLCVRow, Quote

class MarketDataProvider:
    def ohlcv(self, symbol: str, interval: Interval, start=None, end=None,
              adjust: Adjust = Adjust.split) -> Iterable[OHLCVRow]:
        raise NotImplementedError
    def quote(self, symbol: str) -> Quote:
        raise NotImplementedError
