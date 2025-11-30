"""Tests for the execution engine framework."""

import pytest
from datetime import datetime, timezone

from app.backtest.executor import TradeExecutor
from app.backtest.signals import Signal, SignalAction
from app.backtest.executor import PositionSizing


class TestTradeExecutor:
    
    def test_buy_signal_creates_trade(self):
        """Test that a BUY signal creates a trade"""
        executor = TradeExecutor(
            initial_capital=100000,
            commission_bps=10,
            position_sizing=PositionSizing(type= "use_all_capital")
        )
        
        signal = Signal(
            ts=datetime(2024, 1, 1, tzinfo=timezone.utc),
            action=SignalAction.BUY,
            price=100.0,
            symbol="TEST"
        )

        trade = executor.execute_signal(signal)

        assert trade is not None
        # executor returns a typed trade object (InternalTrade); use attribute access
        assert getattr(trade, "side") == "long"
        assert getattr(trade, "entryPrice") == 100.0
        assert getattr(trade, "status") == "open"
        assert getattr(trade, "size") > 900  # Should use most of capital
    
    def test_sell_signal_closes_position(self):
        """Test that a SELL signal closes position"""
        executor = TradeExecutor(
            initial_capital=100000,
            commission_bps=10,
            position_sizing=PositionSizing(type="use_all_capital")
        )
        
        # Buy first
        buy_signal = Signal(
            ts=datetime(2024, 1, 1, tzinfo=timezone.utc),
            action=SignalAction.BUY,
            price=100.0,
            symbol="TEST"
        )
        buy_trade = executor.execute_signal(buy_signal)
        
        # Then sell
        sell_signal = Signal(
            ts=datetime(2024, 1, 2, tzinfo=timezone.utc),
            action=SignalAction.SELL,
            price=110.0,
            symbol="TEST"
        )
        sell_trade = executor.execute_signal(sell_signal)

        assert sell_trade is not None
        assert getattr(sell_trade, "status") == "closed"
        assert getattr(sell_trade, "exitPrice") == 110.0
        assert getattr(sell_trade, "pnl") > 0  # Should be profitable
        # Check portfolio position for the symbol is closed
        assert executor.portfolio.get_position("TEST").shares == 0


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
