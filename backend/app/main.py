from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.api.v1 import routes_backtest, routes_market

import logging

logging.basicConfig(
    level=logging.DEBUG,  # or INFO if you don’t want too much detail
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)

def create_app() -> FastAPI:
    app = FastAPI(title="Trading Backend", version="1.0.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(routes_market.router, prefix="/api/v1", tags=["market"])
    app.include_router(routes_backtest.router, prefix="/api/v1", tags=["backtest"])
    return app

app = create_app()
