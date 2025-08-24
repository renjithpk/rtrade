from fastapi import FastAPI
from contextlib import asynccontextmanager
import asyncio
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.api.v1 import routes_backtest, routes_market
from app.api.v1 import routes_indicators, routes_jobs
from app.api.v1 import routes_buckets
from app.services.market_data import MarketDataService
from app.market.providers.yahoo_provider import YahooProvider
from app.market.providers.csv_provider import CsvProvider
from app.core.shutdown import shutdown_event

import logging
from logging.handlers import RotatingFileHandler
import os

logging.basicConfig(
    level=logging.DEBUG,  # or INFO if you don’t want too much detail
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

# Add a dedicated rotating file handler for strategy logs (app.strategies.*)
try:
    logs_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "logs")
    logs_dir = os.path.abspath(logs_dir)
    os.makedirs(logs_dir, exist_ok=True)
    strategies_log_path = os.path.join(logs_dir, "strategies.log")

    strat_handler = RotatingFileHandler(
        strategies_log_path,
        maxBytes=5 * 1024 * 1024,  # 5MB per file
        backupCount=3,
        encoding="utf-8",
    )
    strat_handler.setLevel(logging.DEBUG)
    strat_handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))

    strat_logger = logging.getLogger("app.strategies")
    # Avoid duplicate handlers across reloads
    if not any(isinstance(h, RotatingFileHandler) for h in strat_logger.handlers):
        strat_logger.addHandler(strat_handler)
        strat_logger.propagate = True  # also send to root/console
except Exception:
    # Non-fatal: if file handler cannot be created, continue with console logging
    logging.getLogger(__name__).exception("Failed to initialize strategy file logger")

def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # startup: warm DuckDB in a thread to avoid blocking the event loop
        shutdown_event.clear()  # Reset for startup
        try:
            # Build a MarketDataService without FastAPI dependency injection (no Request at startup)
            provider = (
                CsvProvider(settings.data_dir)
                if settings.market_provider.lower() in ("csv", "file")
                else YahooProvider()
            )
            svc: MarketDataService = MarketDataService(provider=provider)
            await asyncio.to_thread(svc._ensure_duckdb)
            logging.getLogger("app.services.market_data").info("DuckDB warmed on startup")
        except Exception:
            logging.getLogger("app.services.market_data").exception("Failed to warm DuckDB on startup")
        yield
        # shutdown
        shutdown_event.set()

    app = FastAPI(title="Trading Backend", version="1.0.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(routes_market.router, prefix="/api/v1", tags=["market"])
    app.include_router(routes_backtest.router, prefix="/api/v1", tags=["backtest"])
    app.include_router(routes_indicators.router, prefix="/api/v1", tags=["indicators"])
    app.include_router(routes_jobs.router, prefix="/api/v1", tags=["jobs"])
    app.include_router(routes_buckets.router, prefix="/api/v1", tags=["buckets"])
    return app

app = create_app()
