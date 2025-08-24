from __future__ import annotations

from datetime import datetime
from pathlib import Path
from typing import Any, Iterable, cast

import time

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_bucket_evaluation_job_service, get_bucket_service
from app.main import create_app
from app.schemas.backtest import BacktestRequest, BacktestResultOut, Metrics
from app.schemas.buckets import (
    BucketAllocationConfig,
    BucketCreate,
    BucketEvaluationJobStatus,
    BucketStrategySpec,
)
from app.schemas.market import InstrumentType, Symbol, SymbolSearchResponse
from app.services.backtest import BacktestService
from app.services.bucket_store import BucketStore
from app.services.buckets import BucketService
from app.services.bucket_evaluation import BucketEvaluationJobService
from app.services.bucket_recommendations import BucketRecommendationStore
from app.services.market_data import MarketDataService
from app.services.job_store import job_store


class FakeMarketDataService:
    def __init__(self, known: Iterable[str]) -> None:
        self._known = {symbol.upper() for symbol in known}

    def search_symbols(  # type: ignore[override]
        self,
        q: str,
        *,
        exchange: str | None = None,
        instrument: str | None = None,
        exact: bool = False,
        limit: int = 50,
        offset: int = 0,
        include_inactive: bool = False,
        sort: str = "relevance",
        locale: str | None = None,
    ) -> SymbolSearchResponse:
        symbol = q.upper()
        if symbol in self._known:
            result = Symbol(symbol=symbol, instrument=InstrumentType.equity)
            return SymbolSearchResponse(total=1, limit=1, offset=0, results=[result])
        return SymbolSearchResponse(total=0, limit=1, offset=0, results=[])


@pytest.fixture
def bucket_service(tmp_path: Path) -> BucketService:
    store = BucketStore(path=tmp_path / "buckets.json")
    market = FakeMarketDataService({"INFY.NS", "TCS.NS", "HDFCBANK.NS"})
    return BucketService(store=store, market=cast(MarketDataService, market))


class DummyBacktestService(BacktestService):
    def __init__(self, net_map: dict[str, float]):
        self.market = None  # type: ignore[assignment]
        self.net_map = net_map

    def run_generic(self, req: BacktestRequest) -> BacktestResultOut:  # type: ignore[override]
        net = self.net_map.get(req.symbol, 0.0)
        metrics = Metrics(
            netProfit=net,
            maxDrawdown=0.1,
            winRate=0.6,
            totalTrades=1,
            avgTrade=net,
            winTrades=1,
            lossTrades=0,
            largestWin=net,
            largestLoss=0.0,
            CAGR=0.1,
        )
        return BacktestResultOut(
            trades=[],
            equitySeries=[],
            metrics=metrics,
            summaryCsv=None,
            errors=None,
        )


def _wait_for_bucket_job(client: TestClient, job_id: str, timeout: float = 5.0) -> dict[str, Any]:
    deadline = time.time() + timeout
    last_payload: dict[str, Any] | None = None
    while time.time() < deadline:
        resp = client.get(f"/api/v1/jobs/{job_id}")
        assert resp.status_code == 200
        payload = resp.json()
        last_payload = payload
        if payload["status"] in {"completed", "failed", "cancelled"}:
            return payload
        time.sleep(0.05)
    raise AssertionError(f"Bucket job {job_id} did not complete: {last_payload}")


def test_bucket_crud_flow(bucket_service: BucketService) -> None:
    app = create_app()
    app.dependency_overrides[get_bucket_service] = lambda: bucket_service

    try:
        with TestClient(app) as client:
            resp = client.get("/api/v1/buckets")
            assert resp.status_code == 200
            assert resp.json() == []

            payload: dict[str, Any] = {
                "id": "it-midcap",
                "name": "IT Mid-cap",
                "symbols": ["INFY.NS", "TCS.NS"],
                "allocation": {"method": "equal_weight", "topN": 2},
            }
            resp = client.post("/api/v1/buckets", json=payload)
            assert resp.status_code == 201
            created = resp.json()
            assert created["id"] == "it-midcap"
            assert created["symbols"] == ["INFY.NS", "TCS.NS"]
            assert created["allocation"]["topN"] == 2
            assert "createdAt" in created and "updatedAt" in created

            resp = client.get("/api/v1/buckets/it-midcap")
            assert resp.status_code == 200
            detail = resp.json()
            assert detail["name"] == "IT Mid-cap"

            update_payload = {"symbols": ["INFY.NS", "TCS.NS", "HDFCBANK.NS"], "notes": "Watch closely"}
            resp = client.put("/api/v1/buckets/it-midcap", json=update_payload)
            assert resp.status_code == 200
            updated = resp.json()
            assert updated["notes"] == "Watch closely"
            assert len(updated["symbols"]) == 3
            assert datetime.fromisoformat(updated["updatedAt"]) >= datetime.fromisoformat(created["updatedAt"])

            resp = client.delete("/api/v1/buckets/it-midcap")
            assert resp.status_code == 204

            resp = client.get("/api/v1/buckets")
            assert resp.status_code == 200
            assert resp.json() == []
    finally:
        app.dependency_overrides.pop(get_bucket_service, None)


def test_bucket_rejects_unknown_symbol(bucket_service: BucketService) -> None:
    app = create_app()
    app.dependency_overrides[get_bucket_service] = lambda: bucket_service

    try:
        with TestClient(app) as client:
            payload = {
                "id": "invalid-bucket",
                "name": "Invalid",
                "symbols": ["UNKNOWN.NS"],
            }
            resp = client.post("/api/v1/buckets", json=payload)
            assert resp.status_code == 400
            assert "Unknown symbols" in resp.json()["detail"]
    finally:
        app.dependency_overrides.pop(get_bucket_service, None)


def test_bucket_evaluation_job_streams_events(bucket_service: BucketService, tmp_path: Path) -> None:
    job_store.reset()

    bucket_service.create_bucket(
        BucketCreate(
            id="tech-alpha",
            name="Tech Alpha",
            symbols=["INFY.NS", "TCS.NS"],
            strategy=BucketStrategySpec(template="dummy", params={}),
            allocation=BucketAllocationConfig(method="equal_weight", topN=1),
        )
    )

    backtest_stub = DummyBacktestService({"INFY.NS": 5.0, "TCS.NS": 1.0})
    recommendation_store = BucketRecommendationStore(path=tmp_path / "recommendations.json")
    eval_service = BucketEvaluationJobService(
        bucket_service=bucket_service,
        backtest_service=backtest_stub,
        recommendations=recommendation_store,
    )

    app = create_app()
    app.dependency_overrides[get_bucket_service] = lambda: bucket_service
    app.dependency_overrides[get_bucket_evaluation_job_service] = lambda: eval_service

    try:
        with TestClient(app) as client:
            resp = client.post("/api/v1/buckets/tech-alpha/evaluate")
            assert resp.status_code == 202
            job_data = BucketEvaluationJobStatus.model_validate(resp.json())
            job_id = job_data.jobId

            status_payload = _wait_for_bucket_job(client, job_id)
            assert status_payload["status"] == "completed"

            result = status_payload["result"]
            assert result["summary"][0]["symbol"] == "INFY.NS"
            assert len(result["summary"]) == 1  # topN=1 keeps highest ranked symbol
            assert result["results"] is None
            allocation = result["allocation"]
            assert allocation is not None
            assert len(allocation) == 1
            assert allocation[0]["symbol"] == "INFY.NS"
            assert allocation[0]["weight"] == pytest.approx(1.0)

            events_resp = client.get(f"/api/v1/jobs/{job_id}/events")
            assert events_resp.status_code == 200
            event_types = {event["type"] for event in events_resp.json()}
            assert {
                "bucket.progress",
                "bucket.symbol_completed",
                "bucket.summary",
                "bucket.recommendation",
            }.issubset(event_types)

            stored = recommendation_store.get("tech-alpha")
            assert stored is not None
            assert stored.selected[0].symbol == "INFY.NS"
    finally:
        app.dependency_overrides.pop(get_bucket_service, None)
        app.dependency_overrides.pop(get_bucket_evaluation_job_service, None)
        job_store.reset()
