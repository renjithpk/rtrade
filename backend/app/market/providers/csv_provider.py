import logging
from pathlib import Path
from datetime import datetime
from typing import Iterable
import pandas as pd

from app.market.base import MarketDataProvider
from app.schemas.market import OHLCVRow, OHLCVResponse, Quote, Interval, Adjust

logger = logging.getLogger(__name__)


class CsvProvider(MarketDataProvider):
    """
    Simple CSV-backed provider for deterministic tests and local dev.
    Expects files like <symbol>.csv with columns: datetime, open, high, low, close, volume.
    By default this provider looks for CSV datasets in the repository-level `data/`
    directory (i.e. <repo-root>/data/). The location can be overridden by setting
    `Settings.data_dir` (via environment variable DATA_DIR or .env) or by passing
    an explicit path when constructing CsvProvider(data_dir).
    Only supports 1d interval; adjust is ignored.
    """

    def __init__(self, data_dir: str | Path):
        self.root = Path(data_dir)

    def _resolve_file(self, symbol: str, interval: Interval) -> Path:
        """
        Resolve CSV path for given symbol and interval.
        Supported patterns (in priority order):
          <root>/<symbol>_<interval>.csv
          <root>/<symbol>.<interval>.csv
          <root>/<symbol>/<interval>.csv
          <root>/<symbol>.csv          (only for 1d)
        Interval strings are values from schemas (e.g., 1m, 5m, 15m, 1h, 1d, 1wk).
        """
        iv = interval.value
        candidates = [
            self.root / f"{symbol}_{iv}.csv",
            self.root / f"{symbol}.{iv}.csv",
            self.root / symbol / f"{iv}.csv",
        ]
        # allow d1 fallback to plain symbol.csv
        if interval == Interval.d1:
            candidates.extend([self.root / f"{symbol}.csv", self.root / symbol])

        # try case-sensitive first
        for p in candidates:
            if p.exists():
                return p

        # Case-insensitive search across root
        lower_sym = symbol.lower()
        for p in self.root.rglob("*.csv"):
            stem = p.stem.lower()
            # match stems like symbol_1m, symbol.5m, 1h under symbol folder
            if stem == lower_sym and interval == Interval.d1:
                return p
            if stem == f"{lower_sym}_{iv}" or stem == f"{lower_sym}.{iv}":
                return p
            if p.parent.name.lower() == lower_sym and stem == iv:
                return p

        raise FileNotFoundError(f"CSV not found for symbol={symbol} interval={iv} in {self.root}")

    def ohlcv(self, symbol: str, interval: Interval, start=None, end=None,
              adjust: Adjust = Adjust.split) -> OHLCVResponse:
        # Support intraday fixtures when present; weekly not supported
        if interval == Interval.wk1:
            raise NotImplementedError("CsvProvider does not support 1wk interval")

        # Resolve appropriate CSV for the interval
        path = self._resolve_file(symbol, interval)
        logger.info(f"[CsvProvider] Reading {path}")
        df: pd.DataFrame = pd.read_csv(path)
        # normalize columns
        cols = {c.lower(): c for c in df.columns}
        # required: datetime/open/high/low/close/volume
        dt_col = cols.get("datetime") or cols.get("date")
        if not dt_col:
            raise ValueError("CSV must contain a 'datetime' or 'date' column")

        df["ts"] = pd.to_datetime(df[dt_col])
        # If tz-naive, leave as-is; if with tz, preserve
        df = df.rename(columns={
            cols.get("open", "open"): "o",
            cols.get("high", "high"): "h",
            cols.get("low", "low"): "l",
            cols.get("close", "close"): "c",
            cols.get("volume", "volume"): "v",
        })

        # filter by start/end if provided
        if start is not None:
            s = pd.to_datetime(start)
            # Use .loc and coerce result to DataFrame to avoid a possible Series result
            df = pd.DataFrame(df.loc[df["ts"] >= s]).copy()
        if end is not None:
            e = pd.to_datetime(end)
            df = pd.DataFrame(df.loc[df["ts"] <= e]).copy()

        # Selecting columns may return a Series if only one column matches; coerce
        # to a DataFrame to satisfy static type checkers.
        df = pd.DataFrame(df[["ts", "o", "h", "l", "c", "v"]]).copy()
        # Use explicit orient parameter to satisfy static type checks
        records = df.to_dict(orient="records")
        rows = [OHLCVRow(**rec) for rec in records]
        return OHLCVResponse(symbol=symbol, interval=interval, adjust=adjust, rows=rows)

    def quote(self, symbol: str) -> Quote:
        path = self._resolve_file(symbol, Interval.d1)
        df: pd.DataFrame = pd.read_csv(path)
        cols = {c.lower(): c for c in df.columns}
        dt_col = cols.get("datetime") or cols.get("date")
        last_ts = pd.to_datetime(df[dt_col].iloc[-1]).to_pydatetime()
        last_price = float(df[cols.get("close", "close")].iloc[-1])
        volume = int(df[cols.get("volume", "volume")].iloc[-1]) if cols.get("volume") in df.columns else None
        return Quote(
            symbol=symbol,
            last=last_price,
            bid=None,
            ask=None,
            bid_size=None,
            ask_size=None,
            open=None,
            high=None,
            low=None,
            prev_close=None,
            volume=volume,
            ts=last_ts,
        )
