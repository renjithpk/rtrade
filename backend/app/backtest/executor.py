"""Backtest executor (copied from app/engine/executor.py).

This is a conservative copy-first migration. The original `app.engine` files
will be replaced with lightweight shims that re-export from `app.backtest`.
"""

from datetime import datetime, timezone
from typing import List, Dict, Any, Optional, Sequence
from typing import cast
from app.schemas.backtest import ExecutorResult
from app.strategies.base import Bar
from dataclasses import dataclass, asdict
from app.backtest.signals import Signal, SignalAction
from app.backtest.portfolio import PortfolioState
from app.backtest.position_sizer import PositionSizer
from app.schemas.backtest import EquityPoint
from app.schemas.backtest import Trade as BacktestTrade
from app.schemas.backtest import PositionSizing



@dataclass
class InternalTrade:
    id: str
    entryTs: datetime
    exitTs: Optional[datetime] = None
    entryPrice: float = 0.0
    exitPrice: Optional[float] = None
    size: int = 0
    pnl: Optional[float] = None
    side: str = "long"
    status: str = "closed"
    entry_commission: Optional[float] = None
    exit_commission: Optional[float] = None
    total_commission: Optional[float] = None


class TradeExecutor:
    """Executes signals and maintains portfolio state.

    Public API: pass a `position_sizing` object (model or dict) to control sizing.

    Internally the sizer normalizes the provided model/dict to an internal
    `_sizing_type` string which drives the concrete sizing logic.
    """
    
    def __init__(self, initial_capital: float, commission_bps: float = 0.0, position_sizing: PositionSizing | None = None):
        # Prefer explicit PositionSizing object passed via `position_sizing` kwarg.
        self.initial_capital = initial_capital
        self.commission_bps = commission_bps
        # PositionSizer accepts either None or a PositionSizing model. Callers
        # are expected to pass a PositionSizing instance (no dict coercion
        # performed here); keep pass-through semantics to the sizer.
        self.position_sizer = PositionSizer(position_sizing=position_sizing, commission_bps=commission_bps)
        self.portfolio = PortfolioState(cash=initial_capital)
        self.trades: List[InternalTrade] = []
        # Keep typed internal equity series (EquityPoint models).
        self.equity_series: List[EquityPoint] = []
        self.trade_counter = 0
    
    def execute_signal(self, signal: Signal) -> Optional[InternalTrade]:
        """Execute a single signal and update portfolio state."""
        pos = self.portfolio.get_position(signal.symbol)
        if signal.action == "BUY" and pos.shares == 0:
            return self._execute_buy(signal)
        elif signal.action in ["SELL", "CLOSE"] and pos.shares > 0:
            return self._execute_sell(signal)
        return None
    
    def _execute_buy(self, signal: Signal) -> Optional[InternalTrade]:
        """Execute a buy signal."""
        # PositionSizer.calculate_shares expects (signal, portfolio)
        shares = self.position_sizer.calculate_shares(signal, self.portfolio)

        if shares <= 0:
            return None
            
        # Calculate entry commission
        entry_commission = (self.commission_bps / 10000.0) * signal.price * shares
        total_cost = signal.price * shares + entry_commission
        
        if total_cost > self.portfolio.cash:
            return None
            
        # Update portfolio position for the symbol
        self.portfolio.cash -= total_cost
        pos = self.portfolio.get_position(signal.symbol)
        pos.shares = shares
        pos.entry_price = signal.price
        pos.entry_ts = signal.ts
        self.trade_counter += 1
        pos.open_trade_id = f"t{self.trade_counter}"
        
        # Create trade record (internal dataclass with attributes)
        trade = InternalTrade(
            id=pos.open_trade_id,
            entryTs=signal.ts,
            entryPrice=signal.price,
            size=shares,
            side="long",
            status="open",
            entry_commission=entry_commission,
        )
        self.trades.append(trade)
        return trade
    
    def _execute_sell(self, signal: Signal) -> Optional[InternalTrade]:
        """Execute a sell signal."""
        pos = self.portfolio.get_position(signal.symbol)
        if pos.shares <= 0:
            return None

        # Calculate exit commission and proceeds
        exit_commission = (self.commission_bps / 10000.0) * signal.price * pos.shares
        gross_proceeds = signal.price * pos.shares
        net_proceeds = gross_proceeds - exit_commission
        
        # Calculate PnL
        entry_cost = (pos.entry_price or 0) * pos.shares
        entry_commission = 0.0
        
        # Find and update the open trade
        trade_updated: Optional[InternalTrade] = None
        for trade in reversed(self.trades):
            if trade.status == "open" and trade.id == pos.open_trade_id:
                entry_commission = trade.entry_commission or 0.0
                gross_pnl = gross_proceeds - entry_cost
                total_commission = entry_commission + exit_commission
                net_pnl = gross_pnl - total_commission

                # Update internal trade dataclass
                trade.exitTs = signal.ts
                trade.exitPrice = signal.price
                trade.pnl = net_pnl
                trade.status = "closed"
                trade.exit_commission = exit_commission
                trade.total_commission = total_commission
                trade_updated = trade
                break
        
        # Update portfolio for symbol
        self.portfolio.cash += net_proceeds
        pos.shares = 0
        pos.entry_price = None
        pos.entry_ts = None
        pos.open_trade_id = None
        
        return trade_updated
    
    def update_equity(self, current_price: float, timestamp: datetime):
        """Update equity series with current market value."""
        # Sum market value across all positions (single-symbol backtests will naturally fit)
        total_shares = sum(p.shares for p in self.portfolio.positions.values())
        market_value = total_shares * current_price
        total_equity = self.portfolio.cash + market_value

        self.equity_series.append(EquityPoint(ts=timestamp, equity=float(total_equity)))
    
    def close_open_positions(self, final_price: float, final_timestamp: datetime):
        """Close any open positions at market close."""
        # Close positions for any symbols that remain open
        for symbol, p in list(self.portfolio.positions.items()):
            if p.shares > 0:
                close_signal = Signal(
                    ts=final_timestamp,
                    action=SignalAction.CLOSE,
                    price=final_price,
                    symbol=symbol,
                )
                self._execute_sell(close_signal)
    
    def get_results(self) -> ExecutorResult:
        """Get final execution results."""
        # Convert internal dataclass trades to typed BacktestTrade models.
        trades_models: List[BacktestTrade] = []
        for t in self.trades:
            # asdict produces a plain mapping from the dataclass which we
            # validate into the Pydantic Trade model. This keeps internal
            # representation typed while returning framework models.
            trades_models.append(BacktestTrade.model_validate(asdict(t)))

        return cast(ExecutorResult, {
            "trades": trades_models,
            "equity": self.equity_series,
            "final_cash": self.portfolio.cash,
            "final_shares": sum(p.shares for p in self.portfolio.positions.values()),
        })


class BacktestExecutor:
    """Main orchestrator for signal-based backtesting."""
    
    def __init__(self, initial_capital: float, commission_bps: float = 0.0, position_sizing: PositionSizing | None = None):
        self.executor = TradeExecutor(initial_capital, commission_bps, position_sizing=position_sizing)
    
    def run(self, signals: List[Signal], price_data: Sequence[Bar]) -> ExecutorResult:
        """Run backtest with signals and price data.

    Accept a sequence of typed Bar instances (Sequence[Bar]). Callers must
    pass properly-typed `OHLCVRow` objects; no dict coercion is performed here.
        """
        def _ensure_aware(dt: datetime) -> datetime:
            """Return a timezone-aware datetime in UTC.

            If dt is naive, attach UTC. If dt is aware, convert to UTC.
            """
            if dt is None:
                return dt
            if dt.tzinfo is None or dt.tzinfo.utcoffset(dt) is None:
                return dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)

        # Executor expects strongly-typed `Bar` instances (OHLCVRow). Do not
        # coerce dicts here — callers must construct proper models.

        # Process each price bar
        signal_index = 0
        for row in price_data:
            # `row` MUST be an OHLCVRow instance (typed contract)
            timestamp = row.ts
            if isinstance(timestamp, str):
                timestamp = datetime.fromisoformat(str(timestamp).replace('Z', '+00:00'))
            # Normalize bar timestamp to timezone-aware UTC to avoid comparisons
            # between naive and aware datetimes later on.
            timestamp = _ensure_aware(timestamp)

            price = float(row.c)

            # Execute any signals for this timestamp. Ensure signal timestamps
            # are timezone-aware in UTC as well before comparing/executing.
            while signal_index < len(signals):
                sig = signals[signal_index]
                # Ensure the signal's timestamp is timezone-aware (mutate in-place
                # so later code sees the normalized value).
                try:
                    sig_ts = _ensure_aware(sig.ts)
                except Exception:
                    # Defensive: if signal has unexpected ts type, break out.
                    break

                # If underlying model allows attribute assignment, update it so
                # downstream code receives the aware timestamp.
                try:
                    sig.ts = sig_ts
                except Exception:
                    # If immutable, just use sig_ts for comparison and execution
                    pass

                if sig_ts <= timestamp:
                    self.executor.execute_signal(sig)
                    signal_index += 1
                    continue
                break

            # Update equity series
            self.executor.update_equity(price, timestamp)

        # Close any open positions at the end
        if price_data:
            final_row = price_data[-1]
            final_price = float(final_row.c)
            final_timestamp = final_row.ts
            if isinstance(final_timestamp, str):
                final_timestamp = datetime.fromisoformat(str(final_timestamp).replace('Z', '+00:00'))
            final_timestamp = _ensure_aware(final_timestamp)

            self.executor.close_open_positions(final_price, final_timestamp)
            # After forcibly closing positions, ensure the equity series
            # reflects the post-close cash. If the last recorded equity point
            # already has the same timestamp as the final bar, replace that
            # point instead of appending a duplicate (charting libs require
            # strictly increasing times).
            try:
                # Compute final equity (portfolio.cash + market_value). After
                # close_open_positions there should be no open shares, so
                # market_value is 0. Use portfolio.cash directly.
                final_equity_value = float(self.executor.portfolio.cash)
                if self.executor.equity_series:
                    last_pt = self.executor.equity_series[-1]
                    last_ts = last_pt.ts
                    # Compare normalized timestamps (both should be datetimes)
                    if last_ts == final_timestamp:
                        # mutate the model in place
                        last_pt.equity = final_equity_value
                    else:
                        self.executor.equity_series.append(EquityPoint(ts=final_timestamp, equity=final_equity_value))
                else:
                    self.executor.equity_series.append(EquityPoint(ts=final_timestamp, equity=final_equity_value))
            except Exception:
                # Defensive: don't propagate charting-affecting errors
                pass

        return self.executor.get_results()
