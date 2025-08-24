import time

from fastapi.testclient import TestClient

from app.api.deps import get_market_service
from app.core.config import settings
from app.main import app
from app.market.providers.csv_provider import CsvProvider
from app.services.market_data import MarketDataService
from app.services import jobs as job_service


def _mk_csv_service() -> MarketDataService:
    return MarketDataService(provider=CsvProvider(settings.data_dir))


def _wait_for_completion(client: TestClient, job_id: str, timeout: float = 5.0) -> dict:
    deadline = time.time() + timeout
    last_payload: dict | None = None
    while time.time() < deadline:
        resp = client.get(f"/api/v1/backtest/jobs/{job_id}")
        assert resp.status_code == 200
        payload = resp.json()
        last_payload = payload
        if payload["status"] in {"completed", "failed", "cancelled"}:
            return payload
        time.sleep(0.05)
    raise AssertionError(f"Job {job_id} did not complete: {last_payload}")


def test_jobs_listing_and_events():
    app.dependency_overrides[get_market_service] = _mk_csv_service
    try:
        client = TestClient(app)
        payload = {
            "symbol": "INFY.NS",
            "interval": "1d",
            "strategy": {"template": "sma-crossover", "params": {"fast": 5, "slow": 10}},
            "initialCapital": 100000,
        }
        resp = client.post("/api/v1/backtest", json=payload)
        assert resp.status_code == 202
        job_id = resp.json()["jobId"]

        status_payload = _wait_for_completion(client, job_id)
        assert status_payload["status"] in {"completed", "failed", "cancelled"}

        jobs_resp = client.get("/api/v1/jobs")
        assert jobs_resp.status_code == 200
        jobs_payload = jobs_resp.json()
        assert any(job["id"] == job_id for job in jobs_payload)

        job_resp = client.get(f"/api/v1/jobs/{job_id}")
        assert job_resp.status_code == 200
        job_data = job_resp.json()
        assert job_data["id"] == job_id
        assert job_data["kind"] == "backtest"
        assert job_data["status"] == status_payload["status"]

        events_resp = client.get(f"/api/v1/jobs/{job_id}/events")
        assert events_resp.status_code == 200
        events = events_resp.json()
        event_types = [ev["type"] for ev in events]
        assert "job.created" in event_types
        assert any(ev in event_types for ev in {"job.completed", "job.failed", "job.cancelled"})

        all_events = job_service.list_all_events()
        assert any(ev["jobId"] == job_id for ev in all_events)

    finally:
        app.dependency_overrides.pop(get_market_service, None)
