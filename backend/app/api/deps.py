# app/api/deps.py
from fastapi import Depends, Request

from app.core.config import settings
from app.market.providers.csv_provider import CsvProvider
from app.market.providers.yahoo_provider import YahooProvider
from app.services.backtest import BacktestService, BacktestJobService, BacktestSweepJobService
from app.services.bucket_evaluation import BucketEvaluationJobService
from app.services.bucket_store import BucketStore
from app.services.buckets import BucketService
from app.services.market_data import MarketDataService

def get_market_service(request: Request) -> MarketDataService:
    # Per-request provider selection via header (e.g., X-Provider: csv | yahoo)
    hdr = request.headers.get("x-provider") or request.headers.get("x-data-provider")
    if hdr and hdr.lower() in ("csv", "file"):
        data_dir = request.headers.get("x-data-dir") or settings.data_dir
        # Optional override for symbol list CSV used by search
        symbols_csv = request.headers.get("x-symbols-csv")
        return MarketDataService(provider=CsvProvider(data_dir), symbols_csv=symbols_csv)
    # default provider
    symbols_csv = request.headers.get("x-symbols-csv")
    return MarketDataService(provider=YahooProvider(), symbols_csv=symbols_csv)

def get_backtest_service(
    market: MarketDataService = Depends(get_market_service),
) -> BacktestService:
    # Inject MarketDataService if your backtests fetch OHLCV via the service
    return BacktestService(market=market)


def get_backtest_job_service(
    market: MarketDataService = Depends(get_market_service),
) -> BacktestJobService:
    svc = BacktestService(market=market)
    return BacktestJobService(backtest_service=svc)


def get_backtest_sweep_job_service(
    market: MarketDataService = Depends(get_market_service),
) -> BacktestSweepJobService:
    svc = BacktestService(market=market)
    return BacktestSweepJobService(backtest_service=svc)


_bucket_store = BucketStore()


def get_bucket_service(
    market: MarketDataService = Depends(get_market_service),
) -> BucketService:
    return BucketService(store=_bucket_store, market=market)


def get_bucket_evaluation_job_service(
    market: MarketDataService = Depends(get_market_service),
) -> BucketEvaluationJobService:
    bucket_service = BucketService(store=_bucket_store, market=market)
    backtest_service = BacktestService(market=market)
    return BucketEvaluationJobService(bucket_service=bucket_service, backtest_service=backtest_service)
