from pathlib import Path
from pydantic_settings import BaseSettings

# Resolve .../backend as BASE_DIR (this file is .../backend/app/core/config.py)
BASE_DIR = Path(__file__).resolve().parents[2]
DEFAULT_DATA_DIR = str(BASE_DIR / "app" / "data" / "datasets")

class Settings(BaseSettings):
    # CORS: allow your Vite dev server
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
    # Directory containing CSVs like INFY.csv (can be overridden via .env: DATA_DIR=/abs/path)
    data_dir: str = DEFAULT_DATA_DIR
    # Market data provider: 'yahoo' (live) or 'csv' (offline fixtures)
    market_provider: str = "yahoo"

    class Config:
        env_file = ".env"   # supports DATA_DIR=... overrides

settings = Settings()
