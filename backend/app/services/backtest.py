# app/services/backtest.py
from app.schemas.backtest import SMACrossParams, BacktestResult
from app.services.market_data import MarketDataService
from app.engine.backtest_runner import run_sma_cross  # adapter you added

class BacktestService:
    def __init__(self, market: MarketDataService):
        self.market = market

    def run_sma(self, params: SMACrossParams) -> BacktestResult:
        # If run_sma_cross already pulls data internally, just pass params
        result = run_sma_cross(params.model_dump())
        return BacktestResult(**result)
