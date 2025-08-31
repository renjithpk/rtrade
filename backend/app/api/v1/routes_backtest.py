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
def list_strategy_templates(view: str | None = Query(default=None, description="Set to 'full' to include schema metadata")):
    """Return strategy request templates. Use view=full for enriched param metadata."""
    autodiscover()
    specs = list_specs()

    # Legacy/minimal format (backward compatible)
    if (view or "").lower() != "full":
        return {"templates": [s.get("requestTemplate") for s in specs]}

    # Enriched format includes per-parameter metadata
    templates = []
    for s in specs:
        tmpl = (s.get("requestTemplate") or {}).copy()
        ui_schema = s.get("uiParamsSchema") or {}
        props: dict = (ui_schema.get("properties") or {})
        required: list[str] = (ui_schema.get("required") or [])

        params: dict = tmpl.get("params") or {}
        meta: dict[str, dict] = {}
        for k in (tmpl.get("paramOrder") or list(params.keys())):
            if k in props and isinstance(props[k], dict):
                m = props[k].copy()
                m["required"] = k in required
                meta[k] = m

        tmpl["paramsMeta"] = meta
        templates.append(tmpl)

    return {"templates": templates}


@router.post("", response_model=BacktestResultOut)
def run_backtest(req: BacktestRequest, svc: BacktestService = Depends(get_backtest_service)):
    return svc.run_generic(req)
