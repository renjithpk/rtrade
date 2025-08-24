#!/usr/bin/env python
"""
RTrade MCP stdio server using FastMCP.

Currently exposes two demo tools:
- ping: liveness check
- hello(name="world"): friendly greeting

Extend this to call backend services (backtests, market data) next.
"""
from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path
from mcp.server.fastmcp import FastMCP
from app.services.market_data import MarketDataService
from app.providers.yahoo_provider import YahooProvider
from app.providers.csv_provider import CsvProvider
from app.schemas.market import Interval, Adjust
from app.strategies import registry as strat_registry
from app.services.backtest import BacktestService
from app.schemas.backtest import BacktestRequest

app = FastMCP(name="rtrade")
_market_service: MarketDataService | None = None


def _get_market_service() -> MarketDataService:
    global _market_service
    if _market_service is not None:
        return _market_service

    provider = (os.environ.get("RTRADE_PROVIDER") or "yahoo").lower()
    symbols_csv = os.environ.get("RTRADE_SYMBOLS_CSV")
    data_dir = os.environ.get("RTRADE_DATA_DIR")

    if provider in {"csv", "file"}:
        prov = CsvProvider(Path(data_dir) if data_dir else None)
    else:
        prov = YahooProvider()

    _market_service = MarketDataService(provider=prov, symbols_csv=symbols_csv)
    return _market_service

@app.tool()
async def market_search(
    q: str,
    exchange: str | None = None,
    instrument: str | None = None,
    exact: bool = False,
    limit: int = 50,
    offset: int = 0,
    include_inactive: bool = False,
    sort: str = "relevance",
    locale: str | None = None,
) -> dict:
    """Search symbols using DuckDB-backed index (q required)."""
    svc = _get_market_service()
    resp = svc.search_symbols(
        q,
        exchange=exchange,
        instrument=instrument,
        exact=exact,
        limit=limit,
        offset=offset,
        include_inactive=include_inactive,
        sort=sort,
        locale=locale,
    )
    return resp.model_dump()


@app.tool()
async def backtest_strategies(view: str | None = None) -> dict:
    """List available backtest strategies (view='full' to include schemas)."""
    strat_registry.autodiscover()
    specs = strat_registry.list_specs()
    if (view or '').lower() == 'full':
        return {"strategies": specs}
    minimal = [{
        "name": s.get("name"),
        "description": s.get("description"),
        "requestTemplate": s.get("requestTemplate"),
    } for s in specs]
    return {"strategies": minimal}


@app.tool()
async def market_ohlcv(
    symbol: str,
    interval: str = "1d",
    start: str | None = None,
    end: str | None = None,
    adjust: str = "split",
    response_tz: str = "UTC",
) -> dict:
    """Fetch OHLCV rows for a symbol. Interval examples: 1d, 1h, 5m."""
    svc = _get_market_service()
    iv = Interval(interval)
    ad = Adjust(adjust)
    data = svc.ohlcv(symbol, iv, start, end, ad, response_tz=response_tz)
    return data.model_dump(mode="json")


@app.tool()
async def backtest_run(request: dict) -> dict:
    """Run a backtest with a BacktestRequest JSON payload."""
    svc_market = _get_market_service()
    svc_bt = BacktestService(market=svc_market)
    try:
        model = BacktestRequest(**request)
    except Exception as e:
        return {"error": f"Invalid BacktestRequest: {e}"}
    out = svc_bt.run_generic(model)
    return out.model_dump(mode="json")


async def main() -> None:
    await app.run_stdio_async()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
