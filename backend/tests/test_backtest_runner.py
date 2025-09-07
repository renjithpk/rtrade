from fastapi.testclient import TestClient
from app.main import app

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
	assert r.status_code in (200, 503)  # allow provider error if offline
	if r.status_code == 200:
		data = r.json()
		assert "trades" in data and isinstance(data["trades"], list)
		assert "equitySeries" in data and isinstance(data["equitySeries"], list)
		assert "metrics" in data and isinstance(data["metrics"], dict)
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
		assert r.status_code == 200
		data = r.json()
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
		assert r.status_code == 200
		data = r.json()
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
	assert r.status_code == 200
	data = r.json()
	assert isinstance(data.get("equitySeries"), list) and len(data["equitySeries"]) > 0
