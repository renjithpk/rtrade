from fastapi import APIRouter, Depends
from app.schemas.backtest import SMACrossParams, BacktestResult
from app.services.backtest import BacktestService
from app.api.deps import get_backtest_service

router = APIRouter(prefix="/backtest", tags=["backtest"])

@router.post("/sma", response_model=BacktestResult)
def run_sma(params: SMACrossParams, svc: BacktestService = Depends(get_backtest_service)):
    return svc.run_sma(params)
