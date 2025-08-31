# app/services/market_data.py
from datetime import datetime, timezone
from app.schemas.market import Interval, Adjust, OHLCVResponse, OHLCVRow, Quote, MarketMeta, MarketSession
from app.providers.base import MarketDataProvider
from app.services.storage import parquet_cache  # <-- now exists
import logging
from pathlib import Path
import duckdb
from typing import List
from app.schemas.market import Symbol, SymbolSearchResponse, InstrumentType

logger = logging.getLogger(__name__)

class MarketDataService:
    def __init__(self, provider: MarketDataProvider, symbols_csv: str | Path | None = None):
        self.p = provider
        self._duck_conn: duckdb.DuckDBPyConnection | None = None
        self._symbols_csv: Path | None = Path(symbols_csv) if symbols_csv else None

    def _ensure_duckdb(self) -> duckdb.DuckDBPyConnection:
        if self._duck_conn is not None:
            return self._duck_conn

        # Resolve file locations relative to project root
        project_root = Path(__file__).resolve().parents[2]
        db_file = project_root / "data" / "nse_bse.duckdb"
        default_csv = project_root / "data" / "source" / "nse_and_bse_list.csv"
        csv_file = self._symbols_csv if (self._symbols_csv and self._symbols_csv.exists()) else default_csv
        table_name = "symbols"

        # Try to open a read-write connection. If another process holds a lock (common when
        # using the reload server), fall back to a read-only connection and skip table creation.
        try:
            conn = duckdb.connect(database=str(db_file), read_only=False)
            writable = True
        except Exception as e:
            logger.warning("[MarketDataService] Could not open DuckDB read-write (will try read-only): %s", e)
            try:
                conn = duckdb.connect(database=str(db_file), read_only=True)
                writable = False
            except Exception as e2:
                logger.warning("[MarketDataService] Failed to open DuckDB (read-only) as fallback: %s", e2)
                # Final fallback: create an in-memory DuckDB. This avoids crashing when the file is locked
                # (common with reload servers). We'll populate from CSV if available.
                try:
                    conn = duckdb.connect(database=":memory:")
                    writable = True
                    logger.info("[MarketDataService] Falling back to in-memory DuckDB; searches will use CSV data if present")
                except Exception as e3:
                    logger.exception("[MarketDataService] Could not create in-memory DuckDB fallback: %s", e3)
                    raise

        # check for existing table
        try:
            tbls = conn.execute("SELECT table_name FROM information_schema.tables WHERE table_schema='main'").fetchall()
            tbl_names = {r[0] for r in tbls}
        except Exception:
            tbl_names = set()

        if table_name not in tbl_names:
            if writable:
                logger.info("[MarketDataService] Creating DuckDB table from CSV: %s", csv_file)
                # create a persistent table with helper lowercased columns and numeric market cap
                conn.execute(f"""
                    CREATE TABLE {table_name} AS
                    SELECT *,
                        lower(COALESCE(symbol, '')) AS symbol_l,
                        lower(COALESCE(companyName, '')) AS name_l,
                        lower(COALESCE(exchangeShortName, '')) AS exchange_l,
                        CASE WHEN isActivelyTrading IN ('TRUE','True','true','1') THEN 1 ELSE 0 END AS active_flag,
                        TRY_CAST(MktCap AS BIGINT) AS mktcap_num,
                        CASE WHEN isEtf IN ('TRUE','True','true','1') THEN 1 ELSE 0 END AS is_etf_flag
                    FROM read_csv_auto('{str(csv_file)}', header=True, NULLSTR='', SAMPLE_SIZE=-1);
                """)
            else:
                logger.warning("[MarketDataService] DuckDB table '%s' missing and connection is read-only; search may return empty", table_name)
        else:
            logger.debug("[MarketDataService] Using existing DuckDB table '%s' in %s", table_name, db_file)

        self._duck_conn = conn
        return conn

    def ohlcv(self, symbol: str, interval: Interval, start: datetime | None, end: datetime | None,
              adjust: Adjust, response_tz: str = "UTC") -> OHLCVResponse:
        # canonicalize start/end to UTC ISO for cache key to avoid duplicates from different tz formats
        from app.core.timezone import to_utc_iso, parse_tz

        # Allow special value to align timestamps to the exchange's local timezone
        effective_response_tz = response_tz
        if isinstance(response_tz, str) and response_tz.lower() in {"exchange", "market"}:
            exch = self._infer_exchange(symbol)
            effective_response_tz = self._exchange_timezone(exch)

        utc_start = to_utc_iso(start)
        utc_end = to_utc_iso(end)
        # include provider class name in cache key to avoid collisions when switching providers via header
        provider_name = self.p.__class__.__name__
        cache_key = f"{provider_name}|{symbol}|{interval.value}|{utc_start}|{utc_end}|{adjust.value}"
        logger.debug(f"[MarketDataService] Looking up cache key={cache_key}")

        try:
            cached = parquet_cache.get(cache_key, ttl_seconds=None)
            if cached is not None:
                logger.info(f"[MarketDataService] Cache hit for {symbol} {interval.value} ({start}→{end})")
                rows = [OHLCVRow(**r) for r in cached]
                # convert timestamps to response_tz if needed
                try:
                    tzinfo = parse_tz(effective_response_tz)
                except Exception:
                    tzinfo = None
                if tzinfo is not None:
                    for r in rows:
                        # Normalize naive timestamps as UTC before converting
                        if r.ts.tzinfo is None:
                            r.ts = r.ts.replace(tzinfo=timezone.utc)
                        r.ts = r.ts.astimezone(tzinfo)

                # Attach market metadata
                meta = self._build_market_meta(symbol, interval, rows, response_tz)
                return OHLCVResponse(symbol=symbol, interval=interval, adjust=adjust, rows=rows, marketMeta=meta)

            logger.info(f"[MarketDataService] Cache miss for {symbol} {interval.value} ({start}→{end}), calling provider")
            resp: OHLCVResponse = self.p.ohlcv(symbol, interval, start, end, adjust)

            # sanity filter
            filtered = [r for r in resp.rows if r.l <= r.o <= r.h and r.l <= r.c <= r.h]
            filtered.sort(key=lambda r: r.ts)

            logger.debug(f"[MarketDataService] Provider returned {len(resp.rows)} rows, {len(filtered)} after filter")
            parquet_cache.set(cache_key, [r.model_dump(mode="json") for r in filtered])
            logger.debug(f"[MarketDataService] Cached {len(filtered)} rows under key={cache_key}")

            # convert filtered rows' timestamps to response_tz before returning
            try:
                tzinfo = parse_tz(effective_response_tz)
            except Exception:
                tzinfo = None
            if tzinfo is not None:
                for r in filtered:
                    # Normalize naive timestamps as UTC before converting
                    if r.ts.tzinfo is None:
                        r.ts = r.ts.replace(tzinfo=timezone.utc)
                    r.ts = r.ts.astimezone(tzinfo)

            meta = self._build_market_meta(symbol, interval, filtered, response_tz)
            return OHLCVResponse(symbol=symbol, interval=interval, adjust=adjust, rows=filtered, marketMeta=meta)

        except Exception as e:
            logger.exception(f"[MarketDataService] Error in ohlcv for {symbol}: {e}")
            raise

    def _infer_exchange(self, symbol: str) -> str | None:
        s = symbol.upper()
        if s.endswith(".NS"):
            return "NSE"
        if s.endswith(".BO") or s.endswith(".BSE"):
            return "BSE"
        # Heuristic: plain alphabetic US tickers (e.g., AAPL, MSFT) -> US
        if s.isalpha():
            return "US"
        return None

    def _default_session_for_exchange(self, exchange: str | None) -> MarketSession:
        # Defaults: NSE/BSE hours; generic fallback 09:30-16:00
        if exchange in ("NSE", "BSE"):
            return MarketSession(start="09:15", end="15:30")
        # US RTH
        if exchange == "US":
            return MarketSession(start="09:30", end="16:00")
        # generic fallback
        return MarketSession(start="09:30", end="16:00")

    def _exchange_timezone(self, exchange: str | None) -> str:
        # Map known exchanges to their local IANA timezone
        if exchange in ("NSE", "BSE"):
            return "Asia/Kolkata"
        if exchange == "US":
            return "America/New_York"
        # Fallback to UTC if unknown
        return "UTC"

    def _build_market_meta(self, symbol: str, interval: Interval, rows: list[OHLCVRow], response_tz: str) -> MarketMeta:
        exchange = self._infer_exchange(symbol)
        # Try to get session hours and tz from calendar over the effective data range; fallback to heuristics
        session = self._default_session_for_exchange(exchange)
        market_tz = self._exchange_timezone(exchange)

        holidays: list[str] | None = None
        non_trading: list[str] | None = None

        # Populate holidays and try calendar-based session hours when we have a date range.
        # Compute nonTradingDates only for daily bars (best-effort).
        try:
            if rows:
                import pandas as pd
                ts_list = [pd.to_datetime(r.ts).date() for r in rows]
                start_d = min(ts_list)
                end_d = max(ts_list)
                # Session hours (open/close) and tz from calendar
                try:
                    from app.core.holidays import session_hours as _session_hours
                    sh = _session_hours(exchange, start_d, end_d)
                    if sh is not None:
                        open_hhmm, close_hhmm, tzname = sh
                        session = MarketSession(start=open_hhmm, end=close_hhmm)
                        market_tz = tzname
                except Exception:
                    pass
                # Holidays via calendars/CSV within the data range
                try:
                    from app.core.holidays import load_holidays
                    holidays = load_holidays(exchange, start_d, end_d)
                except Exception:
                    holidays = None

                if interval == Interval.d1:
                    # Prefer authoritative calendar for non-trading weekdays
                    try:
                        from app.core.holidays import trading_days as _trading_days
                        td = _trading_days(exchange, start_d, end_d)
                    except Exception:
                        td = None
                    if td is not None:
                        td_set = set(td)
                        weekdays = [d for d in pd.date_range(start=start_d, end=end_d, freq="D").date if d.isoweekday() <= 5]
                        non_trading = [d.isoformat() for d in weekdays if d not in td_set]
                    else:
                        # Fallback: infer from data gaps (best-effort)
                        all_days = pd.date_range(start=start_d, end=end_d, freq="D").date
                        present = set(ts_list)
                        missing = [d for d in all_days if d not in present and d.isoweekday() <= 5]
                        non_trading = [d.isoformat() for d in missing]
        except Exception:
            non_trading = None

        return MarketMeta(
            exchange=exchange,
            timezone=market_tz,
            tradingWeekdays=[1, 2, 3, 4, 5],
            sessionLocal=session,
            holidays=holidays,
            nonTradingDates=non_trading,
        )

    def quote(self, symbol: str) -> Quote:
        logger.debug(f"[MarketDataService] Fetching quote for {symbol}")
        return self.p.quote(symbol)

    def search_symbols(
        self,
        q: str,
        *,
        exchange: str | None = None,
        instrument: str | None = None,
        exact: bool = False,
        limit: int = 50,
        offset: int = 0,
        include_inactive: bool = False,
        sort: str = "relevance",
        locale: str | None = None,
    ) -> SymbolSearchResponse:
        # Use local DuckDB table (built from CSV) for search. Cache results persistently.
        key = f"duckdb_search:{q}:{exchange}:{instrument}:{exact}:{limit}:{offset}:{include_inactive}:{sort}:{locale}"
        cached = parquet_cache.get(key, ttl_seconds=None)
        if cached is not None:
            logger.debug(f"[MarketDataService] Returning cached duckdb search for {q}")
            return SymbolSearchResponse(**cached)

        # Basic validation/clamp
        q = (q or "").strip()
        if not q:
            return SymbolSearchResponse(total=0, limit=limit, offset=offset, results=[])
        limit = max(1, min(limit, 200))

        conn = self._ensure_duckdb()
        q_l = q.lower()

        results: List[Symbol] = []
        total = 0

        if exact:
            sql = f"""
            SELECT COUNT(*) OVER() AS total, symbol, companyName, exchangeShortName AS exchange,
                   currency, isin, country, mktcap_num AS market_cap, active_flag AS active, 1.0 AS score
            FROM symbols
                        WHERE (symbol_l = ? OR name_l = ?)
                            AND exchange_l IN ('nse','bse')
            {'' if include_inactive else 'AND active_flag = 1'}
            ORDER BY symbol
            LIMIT ? OFFSET ?;
            """
            params = (q_l, q_l, limit, offset)
        else:
            sql = f"""
            WITH hits AS (
              SELECT *,
                CASE
                  WHEN symbol_l LIKE ? THEN 100
                  WHEN name_l LIKE ? THEN 75
                  WHEN name_l LIKE ? THEN 50
                  ELSE 0
                END AS score
              FROM symbols
              WHERE (symbol_l LIKE ? OR name_l LIKE ?)
                AND exchange_l IN ('nse','bse')
                {'' if exchange is None else 'AND exchange_l = ?'}
                {'' if include_inactive else 'AND active_flag = 1'}
            )
            SELECT COUNT(*) OVER() AS total, symbol, companyName, exchangeShortName AS exchange,
                   currency, isin, country, mktcap_num AS market_cap, active_flag AS active, score
            FROM hits
            WHERE score > 0
            ORDER BY score DESC, symbol
            LIMIT ? OFFSET ?;
            """
            sym_prefix = q_l + '%'
            name_prefix = q_l + '%'
            name_contains = '%' + q_l + '%'
            if exchange is None:
                params = (sym_prefix, name_prefix, name_contains, sym_prefix, name_contains, limit, offset)
            else:
                params = (sym_prefix, name_prefix, name_contains, sym_prefix, name_contains, exchange.lower(), limit, offset)

        try:
            rows = conn.execute(sql, params).fetchall()
            if rows:
                total = int(rows[0][0])
                for r in rows:
                    # columns: total, symbol, companyName, exchange, currency, isin, country, market_cap, active, score
                    _, sym, cname, exch, curr, isin, country, mcap, active_flag, score = r
                    results.append(Symbol(
                        symbol=sym,
                        display_name=cname,
                        exchange=exch,
                        instrument=None,
                        currency=curr,
                        isin=isin,
                        country=country,
                        market_cap=float(mcap) if mcap not in (None, '') else None,
                        active=bool(active_flag),
                        score=float(score) if score is not None else None,
                        metadata=None,
                    ))

            out = SymbolSearchResponse(total=total, limit=limit, offset=offset, results=results)
            parquet_cache.set(key, out.model_dump())
            return out
        except Exception as e:
            logger.exception(f"[MarketDataService] DuckDB search failed: {e}")
            # Propagate the error so the route can translate it into a 503 (same behavior as ohlcv)
            raise
