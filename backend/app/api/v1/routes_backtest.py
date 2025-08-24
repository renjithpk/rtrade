from fastapi import APIRouter, Depends, Query
from app.schemas.backtest import (
    BacktestRequest,
    BacktestResultOut,
)
from app.services.backtest import BacktestService
from app.api.deps import get_backtest_service
from app.strategies.registry import autodiscover, list_specs

router = APIRouter(prefix="/backtest", tags=["backtest"])

@router.get("/strategies")
def list_strategies(view: str | None = Query(default=None, description="Set to 'full' to include schemas")):
    autodiscover()
    specs = list_specs()
    if (view or "").lower() == "full":
        return {"strategies": specs}
    minimal = [{
        "name": s.get("name"),
        "description": s.get("description"),
        "requestTemplate": s.get("requestTemplate"),
    } for s in specs]
    return {"strategies": minimal}

@router.get("/strategies/templates")
def list_strategy_templates():
    """Return only the minimal request template per strategy, preserving param order."""
    autodiscover()
    specs = list_specs()
    return {"templates": [s.get("requestTemplate") for s in specs]}


@router.post("", response_model=BacktestResultOut)
def run_backtest(req: BacktestRequest, svc: BacktestService = Depends(get_backtest_service)):
    return svc.run_generic(req)
