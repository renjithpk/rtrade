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
    """Search symbols using DuckDB-backed index.

    Parameters
    - q: search query text (required)
    - exchange: optional exchange filter (e.g., NSE, BSE, NYSE)
    - instrument: optional instrument type (e.g., equity)
    - exact: true for exact symbol match
    - limit, offset: pagination controls
    - include_inactive: include delisted/inactive symbols
    - sort: relevance|symbol|name
    - locale: optional locale/language code
    Returns a JSON dict with a list of matches and paging info.
    """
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
    """List available backtest strategies.

    Parameters
    - view: when set to 'full', includes JSON Schemas and param splits

    Returns
    - { strategies: [...] } with either minimal templates or full detail
    """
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
    """Fetch OHLCV rows for a symbol.

    Parameters
    - symbol: ticker (e.g., INFY.NS)
    - interval: 1m, 5m, 15m, 1h, 1d, 1wk
    - start, end: ISO-8601 datetimes or None
    - adjust: none|split|div|all
    - response_tz: timezone for timestamps (e.g., Asia/Kolkata, UTC)
    """
    svc = _get_market_service()
    iv = Interval(interval)
    ad = Adjust(adjust)
    data = svc.ohlcv(symbol, iv, start, end, ad, response_tz=response_tz)
    return data.model_dump(mode="json")


@app.tool()
async def backtest_sma_crossover(
    symbol: str,
    fast: int = 10,
    slow: int = 30,
    interval: str = "1d",
    startDate: str | None = None,
    endDate: str | None = None,
    initialCapital: float = 100000,
    commission_bps: float = 0.0,
    stake: int = 1,
    adjust: str = "split",
    response_tz: str | None = "Asia/Kolkata",
) -> dict:
    """Run SMA Crossover backtest.

    Strategy template: "sma-crossover".
    Parameters
    - symbol: ticker (e.g., INFY.NS)
    - fast, slow: SMA window lengths
    - interval: bar interval (1m/5m/15m/1h/1d/1wk)
    - startDate, endDate: ISO-8601 datetimes or None
    - initialCapital: starting cash (maps to strategy.cash)
    - commission_bps: round-trip commission in basis points
    - stake: units per trade
    - adjust: price adjustment policy
    - response_tz: timezone for timestamps
    Returns BacktestResult JSON.
    """
    svc_market = _get_market_service()
    svc_bt = BacktestService(market=svc_market)
    try:
        model = BacktestRequest(
            symbol=symbol,
            interval=Interval(interval),
            adjust=Adjust(adjust),
            startDate=startDate,
            endDate=endDate,
            strategy={
                "template": "sma-crossover",
                "params": {
                    "fast": fast,
                    "slow": slow,
                    "commission_bps": commission_bps,
                    "stake": stake,
                },
            },
            initialCapital=initialCapital,
            response_tz=response_tz,
        )
    except Exception as e:
        return {"error": f"Invalid SMA Crossover request: {e}"}
    out = svc_bt.run_generic(model)
    return out.model_dump(mode="json")


@app.tool()
async def backtest_rsi_pullback(
    symbol: str,
    period: int = 14,
    oversold: int = 30,
    overbought: int = 70,
    interval: str = "1d",
    startDate: str | None = None,
    endDate: str | None = None,
    initialCapital: float = 100000,
    commission_bps: float = 0.0,
    stake: int = 1,
    adjust: str = "split",
    response_tz: str | None = "Asia/Kolkata",
) -> dict:
    """Run RSI Pullback backtest.

    Strategy template: "rsi-pullback".
    Parameters
    - symbol: ticker
    - period: RSI lookback
    - oversold, overbought: threshold levels
    - interval, startDate, endDate, initialCapital, commission_bps, stake, adjust, response_tz: see SMA tool
    Returns BacktestResult JSON.
    """
    svc_market = _get_market_service()
    svc_bt = BacktestService(market=svc_market)
    try:
        model = BacktestRequest(
            symbol=symbol,
            interval=Interval(interval),
            adjust=Adjust(adjust),
            startDate=startDate,
            endDate=endDate,
            strategy={
                "template": "rsi-pullback",
                "params": {
                    "period": period,
                    "oversold": oversold,
                    "overbought": overbought,
                    "commission_bps": commission_bps,
                    "stake": stake,
                },
            },
            initialCapital=initialCapital,
            response_tz=response_tz,
        )
    except Exception as e:
        return {"error": f"Invalid RSI Pullback request: {e}"}
    out = svc_bt.run_generic(model)
    return out.model_dump(mode="json")


@app.tool()
async def backtest_bollinger_breakout(
    symbol: str,
    period: int = 20,
    mult: float = 2.0,
    interval: str = "1d",
    startDate: str | None = None,
    endDate: str | None = None,
    initialCapital: float = 100000,
    commission_bps: float = 0.0,
    stake: int = 1,
    adjust: str = "split",
    response_tz: str | None = "Asia/Kolkata",
) -> dict:
    """Run Bollinger Breakout backtest.

    Strategy template: "bollinger-breakout".
    Parameters
    - symbol: ticker
    - period: SMA lookback for bands
    - mult: std-dev multiplier
    - interval, startDate, endDate, initialCapital, commission_bps, stake, adjust, response_tz: see SMA tool
    Returns BacktestResult JSON.
    """
    svc_market = _get_market_service()
    svc_bt = BacktestService(market=svc_market)
    try:
        model = BacktestRequest(
            symbol=symbol,
            interval=Interval(interval),
            adjust=Adjust(adjust),
            startDate=startDate,
            endDate=endDate,
            strategy={
                "template": "bollinger-breakout",
                "params": {
                    "period": period,
                    "mult": mult,
                    "commission_bps": commission_bps,
                    "stake": stake,
                },
            },
            initialCapital=initialCapital,
            response_tz=response_tz,
        )
    except Exception as e:
        return {"error": f"Invalid Bollinger Breakout request: {e}"}
    out = svc_bt.run_generic(model)
    return out.model_dump(mode="json")


@app.tool()
async def backtest_run(request: dict) -> dict:
    """Generic backtest entrypoint.

    Accepts a BacktestRequest payload as a dict. Prefer the per-strategy
    tools (backtest_sma_crossover, backtest_rsi_pullback, backtest_bollinger_breakout)
    for simpler usage.
    """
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
