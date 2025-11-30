from fastapi import APIRouter, Depends, Query, HTTPException
from app.api.deps import get_market_service
from app.schemas.market import Interval, Adjust, OHLCVResponse, Quote
from app.services.market_data import MarketDataService
import logging
from app.schemas.market import SymbolSearchResponse, InstrumentType
from fastapi import Query
from app.core.timezone import parse_tz
from datetime import datetime

router = APIRouter(prefix="/market", tags=["market"])

logger = logging.getLogger(__name__)

@router.get("/ohlcv", response_model=OHLCVResponse)
def get_ohlcv(
    symbol: str,
    interval: Interval = Interval.d1,
    start: str | None = Query(default=None, description="ISO8601"),
    end: str | None = Query(default=None, description="ISO8601"),
    adjust: Adjust = Adjust.split,
    response_tz: str = Query(default="UTC", description="Response timezone (IANA name e.g. Asia/Kolkata or offset +05:30)"),
    svc: MarketDataService = Depends(get_market_service),
):
    try:
        # validate response_tz early unless using special value to align with exchange tz
        if not (isinstance(response_tz, str) and response_tz.lower() in {"exchange", "market"}):
            _ = parse_tz(response_tz)
        logger.debug(f"Cache miss for {symbol} {interval.value} ({start} \u2192 {end}), fetching from provider, response_tz={response_tz}")
        # Normalize ISO string query parameters to datetime objects expected by service
        def _norm(dt: str | None) -> datetime | None:
            if dt is None:
                return None
            try:
                return datetime.fromisoformat(dt.replace('Z', '+00:00'))
            except Exception:
                return None

        s_dt = _norm(start)
        e_dt = _norm(end)
        return svc.ohlcv(symbol, interval, s_dt, e_dt, adjust, response_tz=response_tz)
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Provider error: {e}")

@router.get("/quote", response_model=Quote)
def get_quote(symbol: str, svc: MarketDataService = Depends(get_market_service)):
    return svc.quote(symbol)


@router.get("/search", response_model=SymbolSearchResponse)
def search_symbols(
    q: str = Query(..., min_length=1, description="Search term: symbol or company name"),
    exchange: str | None = Query(default=None),
    instrument: InstrumentType | None = Query(default=None),
    exact: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    include_inactive: bool = Query(default=False),
    sort: str = Query(default="relevance"),
    locale: str | None = Query(default=None),
    svc: MarketDataService = Depends(get_market_service),
):
    try:
        return svc.search_symbols(
            q,
            exchange=exchange,
            instrument=instrument.value if instrument is not None else None,
            exact=exact,
            limit=limit,
            offset=offset,
            include_inactive=include_inactive,
            sort=sort,
            locale=locale,
        )
    except Exception as e:
        raise HTTPException(status_code=503, detail=f"Search provider error: {e}")
