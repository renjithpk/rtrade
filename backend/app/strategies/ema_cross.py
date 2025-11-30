"""Typed EMA Crossover strategy implemented as a Strategy subclass.

Generates BUY when fast EMA crosses above slow EMA and SELL for the
opposite crossover. Mirrors the API and logging of `sma_cross.SMACrossStrategy`.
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


class EMACrossParams(StrategyCommonParams):
    symbol: str
    cash: float = Field(100000, ge=0)
    fast: int = Field(5, ge=1)
    slow: int = Field(13, ge=2)
    start: datetime | None = None
    end: datetime | None = None
    interval: Interval = Interval.d1


import logging


class EMACrossStrategy(Strategy):
    """EMA crossover strategy: buy when fast EMA crosses above slow, sell when opposite."""

    def __init__(self, symbol: str, fast: int = 10, slow: int = 30, data: object | None = None):
        super().__init__(symbol)
        if data is not None:
            self.data = data
        self.fast = fast
        self.slow = slow

        from app.indicators.ema import EMA

        # Create EMA indicators without passing data so they rely on auto-attach
        self._ema_fast = EMA(period=self.fast)
        self._ema_slow = EMA(period=self.slow)

        self.register_indicator(self._ema_fast)
        self.register_indicator(self._ema_slow)
        self._logger = logging.getLogger(f"app.strategies.{self.__class__.__name__}")

    # discovery metadata for the class-based registry
    template = "ema-crossover"
    params_model = EMACrossParams
    description = (
        "EMA crossover strategy. Generates BUY signals when fast EMA crosses above slow;"
        " SELL signals when fast drops below slow."
    )

    def on_bar(self, bar: Bar) -> None:
        # Keep a lightweight list of raw bars for timestamp history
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
            # Use the Indicator.__getitem__ semantics so 0 -> current, -1 -> previous
            ef = self._ema_fast[0]
            es = self._ema_slow[0]
            pef = self._ema_fast[-1]
            pes = self._ema_slow[-1]
        except IndexError:
            try:
                self._logger.debug("skip on_bar: indicator index error (ema lengths) idx=%s", len(self._bars_json) - 1)
            except Exception:
                pass
            return
        except Exception:
            # If direct indexing failed unexpectedly, log readiness of indicators for debugging
            try:
                self._logger.debug(
                    "indicator readiness fast_ready=%s slow_ready=%s fast_len=%s slow_len=%s",
                    self._ema_fast.is_ready(),
                    self._ema_slow.is_ready(),
                    len(self._ema_fast.ema),
                    len(self._ema_slow.ema),
                )
            except Exception:
                pass
            raise

        import math

        ts_str = self._bars_json[-1]["ts"]
        price = float(primitive.get("c", primitive.get("close", 0.0)))

        try:
            self._logger.debug(
                "ema_check ts=%s idx=%s ef=%s es=%s pef=%s pes=%s price=%s",
                ts_str,
                len(self._bars_json) - 1,
                ef,
                es,
                pef,
                pes,
                price,
            )
        except Exception:
            pass

        if ef is None or es is None or pef is None or pes is None:
            try:
                self._logger.debug("skip on_bar: None in ema values ef=%s es=%s pef=%s pes=%s", ef, es, pef, pes)
            except Exception:
                pass
            return
        if math.isnan(ef) or math.isnan(es) or math.isnan(pef) or math.isnan(pes):
            try:
                self._logger.debug("skip on_bar: NaN in ema values ef=%s es=%s pef=%s pes=%s", ef, es, pef, pes)
            except Exception:
                pass
            return

        # Generate BUY
        if pef <= pes and ef > es:
            ts = pd.to_datetime(self._bars_json[-1]["ts"]).to_pydatetime()
            self._logger.info("emit BUY ts=%s price=%s ef=%s es=%s pef=%s pes=%s", ts, price, ef, es, pef, pes)
            self.emit_signal(ts, StrategyAction.BUY, price, fast_ema=float(ef), slow_ema=float(es))

        # Generate SELL
        if pef >= pes and ef < es:
            ts = pd.to_datetime(self._bars_json[-1]["ts"]).to_pydatetime()
            self._logger.info("emit SELL ts=%s price=%s ef=%s es=%s pef=%s pes=%s", ts, price, ef, es, pef, pes)
            self.emit_signal(ts, StrategyAction.SELL, price, fast_ema=float(ef), slow_ema=float(es))
