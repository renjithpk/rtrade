from fastapi import APIRouter
from app.schemas.indicators import IndicatorsComputeRequest, IndicatorsComputeResponse, CatalogModel
from app.services.indicators import compute, get_catalog

router = APIRouter(prefix="/indicators", tags=["indicators"])


@router.post("/compute", response_model=IndicatorsComputeResponse)
def indicators_compute(req: IndicatorsComputeRequest) -> IndicatorsComputeResponse:
    # Rows are expected to already be in the desired timezone by the client
    return compute(req.rows, req.indicators)


@router.get("/catalog", response_model=CatalogModel)
def indicators_catalog() -> CatalogModel:
    return get_catalog()  # get_catalog returns a mapping compatible with CatalogModel
