from datetime import datetime
from typing import Optional

import numpy as np
import pandas as pd
from pydantic import Field

from app.schemas.backtest import StrategyCommonParams
from app.schemas.market import Interval
from app.strategies.base import Strategy, StrategyAction, Bar
from app.indicators.sma import SMA
from app.indicators.ema import EMA
from app.indicators.rsi import RSI
from app.indicators.atr import ATR
from app.indicators.base import Line


class SMAEMARSIParams(StrategyCommonParams):
    # Injected fields (provided by backtest framework)
    symbol: str = ""
    cash: float = Field(100000, ge=0, description="Starting capital")
    start: datetime | None = None
    end: datetime | None = None
    interval: Interval = Interval.d1
    
    # Strategy parameters (exposed to UI via discovery)
    sma_period: int = Field(50, ge=1, description="Slow SMA period used as trend filter")
    ema_period: int = Field(20, ge=1, description="Fast EMA period used as entry/exit trigger")
    rsi_period: int = Field(14, ge=1, description="RSI lookback period used for confirmation")
    rsi_entry_threshold: float = Field(55.0, ge=0, le=100, description="RSI threshold required for entry")
    atr_period: int = Field(14, ge=1, description="ATR period for stop loss calculations")
    atr_sl_mult: float = Field(1.5, ge=0, description="ATR multiplier for initial stop loss")
    atr_trail_mult: float = Field(2.0, ge=0, description="ATR multiplier for trailing stop")
    cooldown_after_loss: int = Field(3, ge=0, description="Bars to wait after loss before new entry")


class SMAEMARSI(Strategy):
    """
    Enhanced SMA + EMA + RSI layered strategy with ATR-based stops and cooldown

    - SMA (slow) acts as the trend filter. When price > SMA -> only long side considered.
    - EMA (fast) acts as entry/exit trigger. Price crossing above EMA in uptrend => BUY.
    - RSI entry threshold acts as momentum confirmation for entry.
    - ATR-based initial stop-loss and trailing stop for risk management.
    - Cooldown period after losses to prevent revenge trading.

    Signals: emits BUY and CLOSE actions. This class follows the discovery contract described
    in ADDING_A_STRATEGY.md (template, params_model, description).
    """

    template = "sma-ema-rsi"
    params_model = SMAEMARSIParams
    description = "Enhanced SMA + EMA + RSI strategy with ATR stops and cooldown"

    # Instance variable type annotations
    _last_close: Optional[float]
    _in_long: bool
    _entry_price: Optional[float]
    _highest_since_entry: Optional[float]
    _initial_stop: Optional[float]
    _bars_since_loss: int

    def __init__(self, symbol: str, sma_period: int = 50, ema_period: int = 20, rsi_period: int = 14, 
                 rsi_entry_threshold: float = 55.0, atr_period: int = 14, atr_sl_mult: float = 1.5, 
                 atr_trail_mult: float = 2.0, cooldown_after_loss: int = 3, data: Optional[pd.DataFrame] = None):
        super().__init__(symbol)
        self.sma_period = sma_period
        self.ema_period = ema_period
        self.rsi_period = rsi_period
        self.rsi_entry_threshold = rsi_entry_threshold
        self.atr_period = atr_period
        self.atr_sl_mult = atr_sl_mult
        self.atr_trail_mult = atr_trail_mult
        self.cooldown_after_loss = cooldown_after_loss

        # Create and register built-in indicators for charting
        self._sma_indicator = SMA(period=self.sma_period)
        self._ema_indicator = EMA(period=self.ema_period)
        self._rsi_indicator = RSI(period=self.rsi_period)
        self._atr_indicator = ATR(period=self.atr_period)
        
        self.register_indicator(self._sma_indicator)
        self.register_indicator(self._ema_indicator)
        self.register_indicator(self._rsi_indicator)
        self.register_indicator(self._atr_indicator)

        # Keep track of last close for crossover detection
        self._last_close = None

        # Position tracking
        self._in_long = False
        self._entry_price = None
        self._highest_since_entry = None
        self._initial_stop = None
        self._bars_since_loss = 0  # Cooldown counter

        # Pre-warm indicators if data provided
        if data is not None:
            for _, row in data.iterrows():
                # Simulate bar objects for indicator warm-up
                class MockBar:
                    def __init__(self, close_price, high_price=None, low_price=None):
                        self.c = close_price
                        self.h = high_price if high_price is not None else close_price
                        self.l = low_price if low_price is not None else close_price
                
                mock_bar = MockBar(
                    float(row['Close']),
                    float(row.get('High', row['Close'])),
                    float(row.get('Low', row['Close']))
                )
                self._sma_indicator.on_new_bar(0, mock_bar)
                self._ema_indicator.on_new_bar(0, mock_bar)
                self._rsi_indicator.on_new_bar(0, mock_bar)
                self._atr_indicator.on_new_bar(0, mock_bar)

    def on_bar(self, bar: Bar) -> None:
        """Main strategy logic - process each bar and make trading decisions."""
        ts = bar.ts
        price = float(bar.c)
        
        # Update price buffers
        self._update_buffers(price)
        
        # Compute indicators
        indicators = self._compute_indicators()
        
        # Store values for next iteration
        self._store_indicator_values(indicators)
        
        # If indicators not ready, skip
        if not self._indicators_ready(indicators):
            self._last_close = price
            return
        
        # Make trading decisions
        self._make_trading_decisions(ts, price, indicators)
        
        # Update last close for crossover detection
        self._last_close = price

    def _update_buffers(self, price: float) -> None:
        """Update price buffers - indicators are auto-updated by framework."""
        pass  # Indicators are automatically updated via register_indicator()

    def _compute_indicators(self) -> dict:
        """Get current values from built-in indicators."""
        return {
            'sma': self._get_indicator_value(self._sma_indicator.sma),
            'ema': self._get_indicator_value(self._ema_indicator.ema),
            'rsi': self._get_indicator_value(self._rsi_indicator.rsi),
            'atr': self._get_indicator_value(self._atr_indicator.atr)
        }

    def _get_indicator_value(self, indicator_line: Optional[Line], offset: int = -1) -> Optional[float]:
        """Get a value from an indicator line at the specified offset, handling NaN values."""
        if not indicator_line or len(indicator_line) < abs(offset):
            return None
        value = indicator_line[offset]
        return None if (isinstance(value, float) and np.isnan(value)) else value

    def _store_indicator_values(self, indicators: dict) -> None:
        """Store indicator values for next iteration - indicators maintain their own state."""
        pass  # Indicators maintain their own state, no manual storage needed

    def _indicators_ready(self, indicators: dict) -> bool:
        """Check if all indicators have valid values."""
        return all(value is not None for value in indicators.values())

    def _make_trading_decisions(self, ts: datetime, price: float, indicators: dict) -> None:
        """Make trading decisions based on current market conditions."""
        sma: Optional[float] = indicators['sma']
        ema: Optional[float] = indicators['ema'] 
        rsi: Optional[float] = indicators['rsi']
        atr: Optional[float] = indicators['atr']
        
        # Check trend and conditions
        uptrend = self._is_uptrend(price, sma)
        ema_crossover = self._detect_ema_crossover(price, ema)
        rsi_above_threshold = rsi is not None and rsi > self.rsi_entry_threshold
        
        # Update position tracking and stops
        self._update_position_tracking(price)
        
        # Check ATR-based stops
        atr_stop_hit = self._check_atr_stops(price)
        
        # Execute trades
        if self._should_enter_long(uptrend, ema_crossover, rsi_above_threshold) and atr is not None:
            self._execute_entry(ts, price, atr)
        elif self._should_exit_long(ema_crossover, rsi_above_threshold, atr_stop_hit):
            self._execute_exit(ts, price)

    def _is_uptrend(self, price: float, sma: Optional[float]) -> bool:
        """Determine if we're in an uptrend based on price vs SMA."""
        return sma is not None and price > sma

    def _detect_ema_crossover(self, price: float, ema: Optional[float]) -> dict:
        """Detect EMA crossover conditions."""
        if ema is None:
            return {
                'above': False,
                'below': False,
                'crossed_above': False,
                'crossed_below': False
            }
            
        ema_above = price > ema
        ema_below = price < ema
        
        # Detect actual crossovers (need previous values)
        price_crossed_above_ema = False
        price_crossed_below_ema = False
        
        if self._last_close is not None:
            # Get previous EMA value from indicator
            prev_ema = self._get_indicator_value(self._ema_indicator.ema, offset=-2) if len(self._ema_indicator.ema) >= 2 else None
            
            if prev_ema is not None:
                price_crossed_above_ema = (self._last_close <= prev_ema) and (price > ema)
                price_crossed_below_ema = (self._last_close >= prev_ema) and (price < ema)
        
        return {
            'above': ema_above,
            'below': ema_below,
            'crossed_above': price_crossed_above_ema,
            'crossed_below': price_crossed_below_ema
        }

    def _should_enter_long(self, uptrend: bool, ema_crossover: dict, rsi_above_threshold: bool) -> bool:
        """Determine if we should enter a long position."""
        return (not self._in_long and 
                uptrend and 
                ema_crossover['crossed_above'] and 
                rsi_above_threshold and
                self._bars_since_loss >= self.cooldown_after_loss)

    def _should_exit_long(self, ema_crossover: dict, rsi_above_threshold: bool, atr_stop_hit: bool) -> bool:
        """Determine if we should exit a long position."""
        return (self._in_long and 
                (ema_crossover['crossed_below'] or not rsi_above_threshold or atr_stop_hit))

    def _execute_entry(self, ts: datetime, price: float, atr: float) -> None:
        """Execute long entry."""
        self.emit_signal(ts, StrategyAction.BUY, price, reason="sma_ema_rsi_long")
        self._in_long = True
        self._entry_price = price
        self._highest_since_entry = price
        self._initial_stop = price - (atr * self.atr_sl_mult)
        self._bars_since_loss = 0  # Reset cooldown on entry

    def _execute_exit(self, ts: datetime, price: float) -> None:
        """Execute long exit."""
        # Check if this was a loss for cooldown
        was_loss = self._entry_price is not None and price < self._entry_price
        
        self.emit_signal(ts, StrategyAction.CLOSE, price, reason="sma_ema_rsi_exit")
        self._in_long = False
        self._entry_price = None
        self._highest_since_entry = None
        self._initial_stop = None
        
        # Start cooldown if it was a loss
        if was_loss:
            self._bars_since_loss = 0
        else:
            self._bars_since_loss = self.cooldown_after_loss  # No cooldown for profits

    def _update_position_tracking(self, price: float) -> None:
        """Update position tracking variables."""
        if self._in_long:
            # Update highest price since entry for trailing stop
            if self._highest_since_entry is None or price > self._highest_since_entry:
                self._highest_since_entry = price
        
        # Increment cooldown counter when not in position
        if not self._in_long:
            self._bars_since_loss += 1

    def _check_atr_stops(self, price: float) -> bool:
        """Check if ATR-based stops have been hit."""
        if not self._in_long or self._initial_stop is None or self._highest_since_entry is None or self._entry_price is None:
            return False
        
        # Calculate trailing stop
        trailing_stop = self._highest_since_entry - (self._highest_since_entry - self._entry_price) * self.atr_trail_mult
        
        # Use the tighter of initial stop or trailing stop
        effective_stop = max(self._initial_stop, trailing_stop)
        
        return price <= effective_stop