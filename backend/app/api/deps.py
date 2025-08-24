# app/api/deps.py
from fastapi import Depends
from app.services.market_data import MarketDataService
from app.providers.yahoo_provider import YahooProvider
from app.services.backtest import BacktestService

def get_market_service() -> MarketDataService:
    # Later you can switch providers via config
    return MarketDataService(provider=YahooProvider())

def get_backtest_service(
    market: MarketDataService = Depends(get_market_service),
) -> BacktestService:
    # Inject MarketDataService if your backtests fetch OHLCV via the service
    return BacktestService(market=market)
