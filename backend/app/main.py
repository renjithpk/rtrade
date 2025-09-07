from fastapi import FastAPI
from contextlib import asynccontextmanager
import asyncio
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.api.v1 import routes_backtest, routes_market
from app.api.v1 import routes_indicators
from app.services.market_data import MarketDataService
from app.market.providers.yahoo_provider import YahooProvider
from app.market.providers.csv_provider import CsvProvider

import logging

logging.basicConfig(
    level=logging.DEBUG,  # or INFO if you don’t want too much detail
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

def create_app() -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # startup: warm DuckDB in a thread to avoid blocking the event loop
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
    return app

app = create_app()
