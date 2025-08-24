import time
from fastapi.testclient import TestClient
from app.main import app


def _wait_for_completion(client: TestClient, job_id: str, timeout: float = 5.0):
	deadline = time.time() + timeout
	last_payload = None
	while time.time() < deadline:
		r = client.get(f"/api/v1/backtest/jobs/{job_id}")
		assert r.status_code == 200
		payload = r.json()
		last_payload = payload
		if payload["status"] in {"completed", "failed", "cancelled"}:
			return payload
		time.sleep(0.05)
	raise AssertionError(f"Job {job_id} did not complete: {last_payload}")


def test_backtest_endpoint_smoke():
	client = TestClient(app)
	payload = {
		"symbol": "AAPL",
		"interval": "1d",
		"startDate": None,
		"endDate": None,
		"strategy": {"template": "sma-crossover", "params": {"fast": 5, "slow": 10}},
		"initialCapital": 100000,
	}
	r = client.post("/api/v1/backtest", json=payload)
	assert r.status_code in (202, 503)  # allow provider error if offline
	if r.status_code == 202:
		job = r.json()
		assert "jobId" in job and job["status"] in {"pending", "running"}
		status_payload = _wait_for_completion(client, job["jobId"])
		if status_payload["status"] == "completed":
			result = status_payload["result"]
			assert "trades" in result and isinstance(result["trades"], list)
			assert "equitySeries" in result and isinstance(result["equitySeries"], list)
			assert "metrics" in result and isinstance(result["metrics"], dict)
from app.api.deps import get_market_service
from app.services.market_data import MarketDataService
from app.market.providers.csv_provider import CsvProvider
from app.core.config import settings
from pathlib import Path

def _mk_csv_service() -> MarketDataService:
	# Use datasets in app/data/datasets (INFY.NS.csv exists in repo)
	data_dir = Path(settings.data_dir)
	return MarketDataService(provider=CsvProvider(data_dir))

def test_backtest_with_csv_provider():
	# Override dependency to use CsvProvider for deterministic offline testing
	app.dependency_overrides[get_market_service] = _mk_csv_service
	try:
		client = TestClient(app)
		payload = {
			"symbol": "INFY.NS",
			"interval": "1d",
			"startDate": "2024-08-22T00:00:00+05:30",
			"endDate": "2024-10-01T00:00:00+05:30",
			"strategy": {"template": "sma-crossover", "params": {"fast": 5, "slow": 10}},
			"initialCapital": 100000,
			"response_tz": "Asia/Kolkata",
		}
		r = client.post("/api/v1/backtest", json=payload)
		assert r.status_code == 202
		job = r.json()
		status_payload = _wait_for_completion(client, job["jobId"])
		assert status_payload["status"] == "completed"
		data = status_payload["result"]
		assert isinstance(data["equitySeries"], list) and len(data["equitySeries"]) > 0
		assert isinstance(data["trades"], list)
		assert "metrics" in data and isinstance(data["metrics"], dict)
	finally:
		app.dependency_overrides.pop(get_market_service, None)


def test_backtest_intraday_csv_provider():
	# Use a synthetic 1m fixture
	app.dependency_overrides[get_market_service] = _mk_csv_service
	try:
		client = TestClient(app)
		payload = {
			"symbol": "TESTSYM",
			"interval": "1m",
			"startDate": "2024-01-01T09:15:00+05:30",
			"endDate": "2024-01-01T09:26:00+05:30",
			"strategy": {"template": "sma-crossover", "params": {"fast": 3, "slow": 5}},
			"initialCapital": 100000,
			"response_tz": "Asia/Kolkata",
		}
		r = client.post("/api/v1/backtest", json=payload)
		assert r.status_code == 202
		job = r.json()
		status_payload = _wait_for_completion(client, job["jobId"])
		assert status_payload["status"] == "completed"
		data = status_payload["result"]
		assert isinstance(data["equitySeries"], list) and len(data["equitySeries"]) > 0
		assert isinstance(data["trades"], list)
		# Short series may or may not generate trades depending on parameters
		assert "metrics" in data and isinstance(data["metrics"], dict)
	finally:
		app.dependency_overrides.pop(get_market_service, None)


def test_backtest_header_provider_csv():
	client = TestClient(app)
	payload = {
		"symbol": "TESTSYM",
		"interval": "1m",
		"startDate": "2024-01-01T09:15:00+05:30",
		"endDate": "2024-01-01T09:26:00+05:30",
		"strategy": {"template": "sma-crossover", "params": {"fast": 3, "slow": 5}},
		"initialCapital": 100000,
		"response_tz": "Asia/Kolkata",
	}
	r = client.post(
		"/api/v1/backtest",
		json=payload,
		headers={
			"X-Provider": "csv",
			# optional: not required because settings.data_dir points to datasets
			# "X-Data-Dir": str(Path("app/data/datasets").resolve()),
		},
	)
	assert r.status_code == 202
	job = r.json()
	status_payload = _wait_for_completion(client, job["jobId"])
	assert status_payload["status"] == "completed"
	data = status_payload["result"]
	assert isinstance(data.get("equitySeries"), list) and len(data["equitySeries"]) > 0


def test_backtest_job_not_found():
	client = TestClient(app)
	r = client.get("/api/v1/backtest/jobs/unknown-job")
	assert r.status_code == 404


def test_backtest_sync_endpoint_smoke():
	client = TestClient(app)
	payload = {
		"symbol": "AAPL",
		"interval": "1d",
		"startDate": None,
		"endDate": None,
		"strategy": {"template": "sma-crossover", "params": {"fast": 5, "slow": 10}},
		"initialCapital": 100000,
	}
	r = client.post("/api/v1/backtest/sync", json=payload)
	assert r.status_code in (200, 503)
	if r.status_code == 200:
		data = r.json()
		assert "trades" in data and isinstance(data["trades"], list)
		assert "equitySeries" in data and isinstance(data["equitySeries"], list)
		assert "metrics" in data and isinstance(data["metrics"], dict)


def test_backtest_sync_with_csv_provider():
	app.dependency_overrides[get_market_service] = _mk_csv_service
	try:
		client = TestClient(app)
		payload = {
			"symbol": "INFY.NS",
			"interval": "1d",
			"startDate": "2024-08-22T00:00:00+05:30",
			"endDate": "2024-10-01T00:00:00+05:30",
			"strategy": {"template": "sma-crossover", "params": {"fast": 5, "slow": 10}},
			"initialCapital": 100000,
			"response_tz": "Asia/Kolkata",
		}
		r = client.post("/api/v1/backtest/sync", json=payload)
		assert r.status_code == 200
		data = r.json()
		assert isinstance(data["equitySeries"], list) and len(data["equitySeries"]) > 0
		assert isinstance(data["trades"], list)
		assert "metrics" in data and isinstance(data["metrics"], dict)
	finally:
		app.dependency_overrides.pop(get_market_service, None)
