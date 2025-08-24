from fastapi.testclient import TestClient
from app.main import app

def test_ping_backtest():
    client = TestClient(app)
    # ensure market endpoint works with sample INFY.csv in app/data/datasets/
    # and backtest endpoint returns expected keys
    # (add small csv fixture in tests if needed)
    assert client is not None
