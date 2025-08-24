from __future__ import annotations

from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
import time

from app.api.deps import get_backtest_service, get_backtest_job_service, get_backtest_sweep_job_service
from app.schemas.backtest import (
    BacktestRequest,
    BatchBacktestRequest,
    BatchStrategySpec,
    BatchBacktestResponse,
    Metrics,
    BacktestResultOut,
)
from app.services.backtest import BacktestService, BacktestJobService, BacktestSweepJobService


class DummyBatchService(BacktestService):
    """BacktestService stub that derives metrics from strategy params."""

    def __init__(self) -> None:  # pragma: no cover - trivial
        self.market = None  # type: ignore[assignment]

    def run_generic(self, req: BacktestRequest) -> BacktestResultOut:  # type: ignore[override]
        params = req.strategy.params or {}
        if params.get("error"):
            metrics = Metrics(
                netProfit=0.0,
                maxDrawdown=None,
                winRate=None,
                totalTrades=0,
                avgTrade=None,
                winTrades=0,
                lossTrades=0,
                largestWin=None,
                largestLoss=None,
                CAGR=None,
            )
            return BacktestResultOut(trades=[], equitySeries=[], metrics=metrics, errors=["boom"], summaryCsv=None)

        net = float(params.get("net", 0.0))
        drawdown = params.get("maxDrawdown", 0.1)
        win_rate = params.get("winRate", 0.5)
        metrics = Metrics(
            netProfit=net,
            maxDrawdown=float(drawdown) if drawdown is not None else None,
            winRate=float(win_rate) if win_rate is not None else None,
            totalTrades=1,
            avgTrade=net,
            winTrades=1,
            lossTrades=0,
            largestWin=net,
            largestLoss=0.0,
            CAGR=0.1,
        )
        return BacktestResultOut(trades=[], equitySeries=[], metrics=metrics, summaryCsv=None, errors=None)


@pytest.fixture(autouse=True)
def _silence_autodiscover(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.services.backtest.autodiscover", lambda: None)


def test_run_batch_ranking_and_defaults() -> None:
    service = DummyBatchService()
    request = BatchBacktestRequest(
        symbol="TEST",
        initialCapital=100_000,
        strategy=BatchStrategySpec(
            template="dummy",
            defaults={"commission_bps": 10},
            paramsList=[
                {"net": 100.0, "maxDrawdown": 0.2, "winRate": 0.4},
                {"net": 100.0, "maxDrawdown": 0.1, "winRate": 0.3},
                {"net": 100.0, "maxDrawdown": 0.1, "winRate": 0.6},
            ],
        ),
        includeDetails=False,
    )

    response = service.run_batch(request)
    assert isinstance(response, BatchBacktestResponse)

    # Verify ranking: smaller drawdown wins, then higher win rate
    ordered_win_rates = [entry.params["winRate"] for entry in response.summary]
    assert ordered_win_rates == [0.6, 0.3, 0.4]

    # Defaults should be merged into every params entry
    for entry in response.summary:
        assert entry.params["commission_bps"] == 10

    # No errors and includeDetails disabled => results omitted
    assert response.results is None


def test_run_batch_returns_results_on_error() -> None:
    service = DummyBatchService()
    request = BatchBacktestRequest(
        symbol="TEST",
        initialCapital=100_000,
        strategy=BatchStrategySpec(
            template="dummy",
            paramsList=[{"net": 1.0}, {"error": True}],
        ),
        includeDetails=False,
    )

    response = service.run_batch(request)
    assert response.results is not None
    error_runs = [r for r in response.results if r.errors]
    assert len(error_runs) == 1
    assert error_runs[0].errors == ["boom"]


def test_batch_endpoint_returns_ranked_summary() -> None:
    service = DummyBatchService()
    app = create_app()
    app.dependency_overrides[get_backtest_service] = lambda: service

    payload: dict[str, Any] = {
        "symbol": "TEST",
        "initialCapital": 100000,
        "strategy": {
            "template": "dummy",
            "paramsList": [
                {"net": 1.0, "winRate": 0.4},
                {"net": 3.0, "winRate": 0.7},
            ],
        },
        "includeDetails": True,
    }

    with TestClient(app) as client:
        resp = client.post("/api/v1/backtest/sweeps_sync", json=payload)

    assert resp.status_code == 200
    data = resp.json()
    assert [item["params"]["net"] for item in data["summary"]] == [3.0, 1.0]
    assert "results" in data and len(data["results"]) == 2


def _wait_for_sweep_completion(client: TestClient, job_id: str, timeout: float = 5.0) -> dict[str, Any]:
    deadline = time.time() + timeout
    last_payload: dict[str, Any] | None = None
    while time.time() < deadline:
        resp = client.get(f"/api/v1/backtest/sweeps/{job_id}")
        assert resp.status_code == 200
        payload = resp.json()
        last_payload = payload
        if payload["status"] in {"completed", "failed", "cancelled"}:
            return payload
        time.sleep(0.05)
    raise AssertionError(f"Sweep job {job_id} did not complete: {last_payload}")


def test_sweep_job_streams_progress_events() -> None:
    service = DummyBatchService()
    app = create_app()
    app.dependency_overrides[get_backtest_service] = lambda: service
    app.dependency_overrides[get_backtest_job_service] = lambda: BacktestJobService(backtest_service=service)
    app.dependency_overrides[get_backtest_sweep_job_service] = lambda: BacktestSweepJobService(backtest_service=service)

    payload: dict[str, Any] = {
        "symbol": "TEST",
        "initialCapital": 100000,
        "strategy": {
            "template": "dummy",
            "paramsList": [
                {"net": 1.0, "winRate": 0.4},
                {"net": 3.0, "winRate": 0.7},
            ],
        },
        "includeDetails": False,
    }

    try:
        with TestClient(app) as client:
            resp = client.post("/api/v1/backtest/sweeps", json=payload)
            assert resp.status_code == 202
            job_id = resp.json()["jobId"]

            status_payload = _wait_for_sweep_completion(client, job_id)
            assert status_payload["status"] == "completed"
            assert status_payload["result"]["summary"][0]["params"]["net"] == 3.0

            events_resp = client.get(f"/api/v1/jobs/{job_id}/events")
            assert events_resp.status_code == 200
            events = events_resp.json()
            event_types = [ev["type"] for ev in events]
            assert "sweep.run_completed" in event_types
            assert "sweep.leaderboard" in event_types

            leaderboard_events = [ev for ev in events if ev["type"] == "sweep.leaderboard"]
            assert leaderboard_events, "expected at least one leaderboard event"
            final_board = leaderboard_events[-1]["data"]
            assert final_board["completed"] == len(payload["strategy"]["paramsList"])
            assert final_board["summary"][0]["rank"] == 1
    finally:
        app.dependency_overrides.pop(get_backtest_service, None)
        app.dependency_overrides.pop(get_backtest_job_service, None)
        app.dependency_overrides.pop(get_backtest_sweep_job_service, None)