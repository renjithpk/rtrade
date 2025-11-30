from __future__ import annotations
import sys
from pathlib import Path
# ensure project root is on sys.path so `from app...` works when running under poetry
project_root = Path(__file__).resolve().parents[1]
if str(project_root) not in sys.path:
    sys.path.insert(0, str(project_root))

from datetime import datetime, timezone, timedelta
from app.services.market_data import MarketDataService
from app.schemas.market import Interval, Adjust, OHLCVRow, OHLCVResponse
from app.services.storage import parquet_cache


class FakeProvider:
    def __init__(self):
        self.call_count = 0

    def ohlcv(self, symbol, interval: Interval, start=None, end=None, adjust: Adjust = Adjust.split):
        self.call_count += 1
        # construct unsorted rows and one invalid row (o > h)
        rows = [
            OHLCVRow(ts=datetime(2025, 8, 27, 10, 2, tzinfo=timezone.utc), o=100.0, h=102.0, l=99.0, c=101.0, ac=None, v=1000),
            OHLCVRow(ts=datetime(2025, 8, 27, 10, 0, tzinfo=timezone.utc), o=98.0, h=105.0, l=97.0, c=102.0, ac=None, v=1500),
            # invalid row: o > h
            OHLCVRow(ts=datetime(2025, 8, 27, 10, 1, tzinfo=timezone.utc), o=110.0, h=109.0, l=108.0, c=109.5, ac=None, v=10),
        ]
        # return as OHLCVResponse
        return OHLCVResponse(symbol=symbol, interval=interval, adjust=adjust, rows=rows)

    def quote(self, symbol: str):
        return {
            "symbol": symbol,
            "last": 101.5,
            "ts": datetime.now(timezone.utc).isoformat(),
        }


def run():
    provider = FakeProvider()
    svc = MarketDataService(provider)

    # clear cache so we start fresh
    parquet_cache.clear()

    start = datetime(2025, 8, 27, 10, 0, tzinfo=timezone.utc)
    end = datetime(2025, 8, 27, 10, 3, tzinfo=timezone.utc)

    print("First call: should hit provider and cache results")
    resp1 = svc.ohlcv("TEST", Interval.m1, start, end, Adjust.split)
    print(f"provider.call_count={provider.call_count}")
    print(f"rows returned (after filter & sort)={len(resp1.rows)}")
    for r in resp1.rows:
        print(r.ts.isoformat(), r.o, r.h, r.l, r.c, r.v)

    print('\nSecond call: should be served from cache (provider.call_count unchanged)')
    resp2 = svc.ohlcv("TEST", Interval.m1, start, end, Adjust.split)
    print(f"provider.call_count={provider.call_count}")
    print(f"rows returned (from cache)={len(resp2.rows)}")
    for r in resp2.rows:
        print(r.ts.isoformat(), r.o, r.h, r.l, r.c, r.v)

    # verify order is ascending
    ts_list = [r.ts for r in resp2.rows]
    assert ts_list == sorted(ts_list), "Rows are not sorted by timestamp"
    print('\nAssertion passed: rows are sorted by timestamp')


if __name__ == '__main__':
    run()
