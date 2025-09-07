# app/api/deps.py
from fastapi import Depends, Request
from app.services.market_data import MarketDataService
from app.market.providers.yahoo_provider import YahooProvider
from app.services.backtest import BacktestService
from app.market.providers.csv_provider import CsvProvider
from app.core.config import settings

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
