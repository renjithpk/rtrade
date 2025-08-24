"""SMA crossover strategy with an additional trend filter (50-day SMA).

This strategy is a small variant of `SMACrossStrategy` with default fast=5,
slow=10 and a third SMA (period=50) used as a trend filter: only allow BUYs
when price is above the 50-day SMA and SELLs when price is below it.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Any
import pandas as pd
from datetime import datetime
from pydantic import Field
from app.schemas.backtest import StrategyCommonParams
from app.schemas.market import Interval
from app.strategies.base import Strategy, SignalData, StrategyAction, Bar


class SMACrossTrendParams(StrategyCommonParams):
    symbol: str
    cash: float = Field(100000, ge=0)
    fast: int = Field(5, ge=1)
    slow: int = Field(10, ge=2)
    start: datetime | None = None
    end: datetime | None = None
    interval: Interval = Interval.d1


import logging


class SMACrossTrendStrategy(Strategy):
    """SMA crossover with 50-day SMA trend filter."""

    def __init__(self, symbol: str, fast: int = 5, slow: int = 10, data: object | None = None):
        super().__init__(symbol)
        if data is not None:
            self.data = data
        self.fast = fast
        self.slow = slow

        from app.indicators.sma import SMA

        self._sma_fast = SMA(period=self.fast)
        self._sma_slow = SMA(period=self.slow)
        # trend filter: 50-day SMA
        self._sma_trend = SMA(period=50)

        self.register_indicator(self._sma_fast)
        self.register_indicator(self._sma_slow)
        self.register_indicator(self._sma_trend)
        self._logger = logging.getLogger(f"app.strategies.{self.__class__.__name__}")

    template = "sma-crossover-trend"
    params_model = SMACrossTrendParams
    description = (
        "SMA crossover strategy with a 50-day SMA trend filter. BUY only when price > trend SMA;"
        " SELL when price < trend SMA and fast crosses below slow."
    )

    def on_bar(self, bar: Bar) -> None:
        if not hasattr(self, "_bars_json"):
            self._bars_json: list[dict] = []
        primitive = bar.model_dump(mode="json")
        self._bars_json.append(primitive)

        if len(self._bars_json) < 2:
            try:
                self._logger.debug("skip on_bar: need >=2 bars, have=%d", len(self._bars_json))
            except Exception:
                pass
            return

        try:
            sf = self._sma_fast[0]
            ss = self._sma_slow[0]
            psf = self._sma_fast[-1]
            pss = self._sma_slow[-1]
            trend = self._sma_trend[0]
        except IndexError:
            try:
                self._logger.debug("skip on_bar: indicator index error (sma lengths) idx=%s", len(self._bars_json) - 1)
            except Exception:
                pass
            return

        import math

        ts_str = self._bars_json[-1]["ts"]
        price = float(primitive.get("c", primitive.get("close", 0.0)))

        try:
            self._logger.debug(
                "sma_trend_check ts=%s idx=%s sf=%s ss=%s psf=%s pss=%s trend=%s price=%s",
                ts_str,
                len(self._bars_json) - 1,
                sf,
                ss,
                psf,
                pss,
                trend,
                price,
            )
        except Exception:
            pass

        if sf is None or ss is None or psf is None or pss is None or trend is None:
            try:
                self._logger.debug("skip on_bar: None in sma/trend values sf=%s ss=%s psf=%s pss=%s trend=%s", sf, ss, psf, pss, trend)
            except Exception:
                pass
            return
        if math.isnan(sf) or math.isnan(ss) or math.isnan(psf) or math.isnan(pss) or math.isnan(trend):
            try:
                self._logger.debug("skip on_bar: NaN in sma/trend values sf=%s ss=%s psf=%s pss=%s trend=%s", sf, ss, psf, pss, trend)
            except Exception:
                pass
            return

        # BUY only when fast crosses above slow AND price above trend SMA
        if psf <= pss and sf > ss and price > trend:
            ts = pd.to_datetime(self._bars_json[-1]["ts"]).to_pydatetime()
            self._logger.info("emit BUY ts=%s price=%s sf=%s ss=%s trend=%s", ts, price, sf, ss, trend)
            self.emit_signal(ts, StrategyAction.BUY, price, fast_sma=float(sf), slow_sma=float(ss), trend_sma=float(trend))

        # SELL when fast crosses below slow AND price below trend SMA
        if psf >= pss and sf < ss and price < trend:
            ts = pd.to_datetime(self._bars_json[-1]["ts"]).to_pydatetime()
            self._logger.info("emit SELL ts=%s price=%s sf=%s ss=%s trend=%s", ts, price, sf, ss, trend)
            self.emit_signal(ts, StrategyAction.SELL, price, fast_sma=float(sf), slow_sma=float(ss), trend_sma=float(trend))
