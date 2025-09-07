"""Typed SMA Crossover strategy implemented as a Strategy subclass.

This replaces the previous function-adapter approach with a clean class-based
implementation that emits typed SignalData objects consumed by BacktestEngine.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable
import pandas as pd
from datetime import datetime
from pydantic import Field
from app.schemas.backtest import StrategyCommonParams
from app.schemas.market import Interval
from app.strategies.base import Strategy, SignalData, StrategyAction, Bar


class SMACrossParams(StrategyCommonParams):
    symbol: str
    cash: float = Field(100000, ge=0)
    fast: int = Field(10, ge=1)
    slow: int = Field(30, ge=2)
    start: datetime | None = None
    end: datetime | None = None
    interval: Interval = Interval.d1


from typing import Any
import logging

def _sma(series: Any, window: int) -> pd.Series:
    # Accept Series or DataFrame-like objects; pandas typing can be loose here.
    return series.rolling(window=window, min_periods=window).mean()


class SMACrossStrategy(Strategy):
    """SMA crossover strategy: buy when fast crosses above slow, sell when opposite."""

    def __init__(self, symbol: str, fast: int = 10, slow: int = 30, data: object | None = None):
        super().__init__(symbol)
        # If the caller provides a primary data feed, expose it on the
        # strategy instance so indicators registered without explicit data
        # will be auto-attached by `register_indicator`.
        if data is not None:
            # store primary data feed for auto-attach
            self.data = data
        self.fast = fast
        self.slow = slow
        # indicators: fast and slow SMA attached to this strategy
        from app.indicators.sma import SMA
        # Create SMA indicators without passing data so they rely on auto-attach
        # behaviour from Strategy.register_indicator when `self.data` exists.
        self._sma_fast = SMA(period=self.fast)
        self._sma_slow = SMA(period=self.slow)
        # register so the runner will call on_new_bar for these indicators
        self.register_indicator(self._sma_fast)
        self.register_indicator(self._sma_slow)
        self._logger = logging.getLogger(f"app.strategies.{self.__class__.__name__}")

    # discovery metadata for the class-based registry
    template = "sma-crossover"
    params_model = SMACrossParams
    description = (
        "SMA crossover strategy. Generates BUY signals when fast SMA crosses above slow;"
        " SELL signals when fast drops below slow."
    )

    def on_bar(self, bar: Bar) -> None:
        # Keep a lightweight list of raw bars for timestamp history
        if not hasattr(self, "_bars_json"):
            self._bars_json: list[dict] = []
        primitive = bar.model_dump(mode="json")
        self._bars_json.append(primitive)

        # Ensure we have at least two bars to evaluate a crossover
        if len(self._bars_json) < 2:
            return

        # Read current and previous SMA values from indicators.
        try:
            sf = self._sma_fast[0]
            ss = self._sma_slow[0]
            psf = self._sma_fast[-1]
            pss = self._sma_slow[-1]
        except IndexError:
            return

        # If any value is None or NaN, skip
        import math

        ts_str = self._bars_json[-1]["ts"]
        price = float(primitive.get("c", primitive.get("close", 0.0)))

        # Log current SMA values for debugging
        try:
            self._logger.debug(
                "sma_check ts=%s idx=%s sf=%s ss=%s psf=%s pss=%s price=%s",
                ts_str,
                len(self._bars_json) - 1,
                sf,
                ss,
                psf,
                pss,
                price,
            )
        except Exception:
            pass

        if sf is None or ss is None or psf is None or pss is None:
            return
        if math.isnan(sf) or math.isnan(ss) or math.isnan(psf) or math.isnan(pss):
            return

        # Generate BUY
        if psf <= pss and sf > ss:
            # Use the latest bar timestamp
            ts = pd.to_datetime(self._bars_json[-1]["ts"]).to_pydatetime()
            self._logger.info("emit BUY ts=%s price=%s sf=%s ss=%s psf=%s pss=%s", ts, price, sf, ss, psf, pss)
            self.emit_signal(ts, StrategyAction.BUY, price, fast_sma=float(sf), slow_sma=float(ss))

        # Generate SELL
        if psf >= pss and sf < ss:
            ts = pd.to_datetime(self._bars_json[-1]["ts"]).to_pydatetime()
            self._logger.info("emit SELL ts=%s price=%s sf=%s ss=%s psf=%s pss=%s", ts, price, sf, ss, psf, pss)
            self.emit_signal(ts, StrategyAction.SELL, price, fast_sma=float(sf), slow_sma=float(ss))

