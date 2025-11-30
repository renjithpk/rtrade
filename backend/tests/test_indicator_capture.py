import pytest
from datetime import datetime

from app.services.backtest import BacktestService
from app.services.market_data import MarketDataService
from app.market.providers.csv_provider import CsvProvider
from pathlib import Path
from app.schemas.backtest import BacktestRequest, StrategySpec
from app.schemas.market import Interval
from app.schemas.indicators import IndicatorInstance
from app.services.indicators import compute as compute_indicators


def test_indicator_capture_sma_cross_strategy():
    """Run SMACrossStrategy via BacktestService and assert runtime-captured indicators are present.

    This test uses the typed models (`BacktestRequest`, `BacktestResultOut`) and
    asserts that the returned `indicators` is a mapping with keys that match
    strategy attribute names (e.g., `_sma_fast`, `_sma_slow`) and that each
    indicator contains `x` timestamps aligned with the OHLCV rows.
    """
    # Use the CsvProvider pointing at the repo-level data directory
    # Locate repository root by searching parents for data/csv_provider directory
    resolved = Path(__file__).resolve()
    data_dir = None
    for p in resolved.parents:
        candidate = p / "data" / "csv_provider"
        if candidate.exists():
            data_dir = candidate
            break
    if data_dir is None:
        # Fallback to workspace-relative path
        data_dir = Path(__file__).resolve().parents[2] / "data" / "csv_provider"
    provider = CsvProvider(data_dir)
    market = MarketDataService(provider=provider, symbols_csv=None)
    svc = BacktestService(market=market)

    req = BacktestRequest(
        symbol="INFY",
        interval=Interval.d1,
        startDate=datetime(2020, 1, 1),
        endDate=datetime(2020, 3, 1),
    strategy=StrategySpec(template="sma-crossover"),
        initialCapital=100000,
    )

    out = svc.run_generic(req)

    # The call should return the typed schema object (BacktestResultOut)
    assert out is not None

    # Backtest now returns lightweight indicator metadata and the canonical OHLCV rows.
    assert out.indicatorMeta is not None, "expected indicatorMeta to be present"
    assert isinstance(out.indicatorMeta, dict)

    # Expect both SMA attributes to be present in indicatorMeta
    found_keys = set(out.indicatorMeta.keys())
    assert "_sma_fast" in found_keys, f"_sma_fast missing, keys: {found_keys}"
    assert "_sma_slow" in found_keys, f"_sma_slow missing, keys: {found_keys}"

    # Ensure ohlcvRows is present and aligns with provider rows
    assert out.ohlcvRows is not None

    # Fetch canonical OHLCV rows from the provider to compare timestamps
    ohlcv = market.ohlcv(symbol=req.symbol, interval=req.interval, start=req.startDate, end=req.endDate, adjust=req.adjust, response_tz="UTC")
    rows = ohlcv.rows
    expected_ts = [r.ts for r in rows]

    # Now call the stateless compute service with returned rows + metadata to produce full series
    instances = []
    for key, meta in out.indicatorMeta.items():
        # forward captured style (if any) so compute() receives styling info
        instances.append(IndicatorInstance(key=key, id=meta.get("id"), params=meta.get("params", {}), style=meta.get("style")))

    compute_resp = compute_indicators(out.ohlcvRows, instances)

    # Response should contain computed indicators keyed by the same keys
    assert isinstance(compute_resp.indicators, dict)
    for key in ("_sma_fast", "_sma_slow"):
        assert key in compute_resp.indicators
        ind = compute_resp.indicators[key]
        assert ind.id
        assert isinstance(ind.params, dict)
        # x timestamps must equal the OHLCV timestamps
        assert ind.x == expected_ts
        # lines should be a list; for SMA there should be at least one line
        assert isinstance(ind.lines, list) and len(ind.lines) >= 1
        # each line.y must have same length as rows and contain warm-up None
        for line in ind.lines:
            y = line.y
            assert len(y) == len(expected_ts), f"line length {len(y)} != rows {len(expected_ts)}"
            period = ind.params.get("period")
            if isinstance(period, int) and len(y) >= period and period > 1:
                warmup_slice = y[: period - 1]
                def is_none_or_nan(v):
                    return v is None or (isinstance(v, float) and v != v)
                assert any(is_none_or_nan(v) for v in warmup_slice), "expected warm-up None/NaN values in SMA line when period implies warm-up"
