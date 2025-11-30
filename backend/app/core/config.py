from pathlib import Path
from pydantic_settings import BaseSettings

# Resolve .../backend as BASE_DIR (this file is .../backend/app/core/config.py)
BASE_DIR = Path(__file__).resolve().parents[2]
# Default CSV/data directory: use the repository-level `data/csv_provider` folder (sibling of `app/`).
# This keeps CSV fixtures in a dedicated folder: <repo-root>/data/csv_provider
DEFAULT_DATA_DIR = str(BASE_DIR / "data" / "csv_provider")

class Settings(BaseSettings):
    # CORS: allow your Vite dev server
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173", "http://127.0.0.1:5172", "http://localhost:5172"]
    # Directory containing CSVs like INFY.csv (defaults to repo-level `data/` folder).
    # Can be overridden via environment or .env: DATA_DIR=/abs/path
    data_dir: str = DEFAULT_DATA_DIR
    # Market data provider: 'yahoo' (live) or 'csv' (offline fixtures)
    market_provider: str = "yahoo"

    class Config:
        env_file = ".env"   # supports DATA_DIR=... overrides

settings = Settings()
