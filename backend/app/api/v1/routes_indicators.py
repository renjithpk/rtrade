from fastapi import APIRouter
from app.schemas.indicators import IndicatorsComputeRequest, IndicatorsComputeResponse
from app.services.indicators import compute, get_catalog

router = APIRouter(prefix="/indicators", tags=["indicators"])


@router.post("/compute", response_model=IndicatorsComputeResponse)
def indicators_compute(req: IndicatorsComputeRequest) -> IndicatorsComputeResponse:
    # Rows are expected to already be in the desired timezone by the client
    return compute(req.rows, req.indicators)


@router.get("/catalog")
def indicators_catalog():
    return get_catalog()
