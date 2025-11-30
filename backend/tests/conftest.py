import pytest
import sys
from pathlib import Path

# Ensure the backend root (containing 'app/') is on sys.path for imports like 'app.main'
BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.services.job_store import job_store


@pytest.fixture(autouse=True)
def _reset_job_store():
    job_store.reset()
    yield
    job_store.reset()
