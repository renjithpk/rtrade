from fastapi import APIRouter, Depends, Query, HTTPException
from app.api.deps import get_market_service
from app.schemas.market import Interval, Adjust, OHLCVResponse, Quote
from app.services.market_data import MarketDataService
import logging

router = APIRouter(prefix="/market", tags=["market"])

logger = logging.getLogger(__name__)

@router.get("/ohlcv", response_model=OHLCVResponse)
def get_ohlcv(
    symbol: str,
    interval: Interval = Interval.d1,
    start: str | None = Query(default=None, description="ISO8601"),
    end: str | None = Query(default=None, description="ISO8601"),
    adjust: Adjust = Adjust.split,
    svc: MarketDataService = Depends(get_market_service),
):
    try:
        logger.debug(f"Cache miss for {symbol} {interval.value} ({start} → {end}), fetching from provider")
        return svc.ohlcv(symbol, interval, start, end, adjust)
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Provider error: {e}")

@router.get("/quote", response_model=Quote)
def get_quote(symbol: str, svc: MarketDataService = Depends(get_market_service)):
    return svc.quote(symbol)
