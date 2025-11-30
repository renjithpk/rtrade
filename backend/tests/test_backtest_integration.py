"""
Integration tests for the complete signal-based backtest system.

Tests cover:
- End-to-end backtest execution
- API contract compliance
- Equity curve generation and validation
- Trade reconciliation
- Multiple strategy support
"""

import pytest
from datetime import datetime
from typing import Dict, Any

from app.services.backtest import BacktestService
from app.services.market_data import MarketDataService
from app.market.providers import YahooProvider
from app.schemas.backtest import BacktestRequest, StrategySpec, PositionSizing
from app.schemas.market import Interval


class TestBacktestIntegration:
    
    @pytest.fixture
    def backtest_service(self):
        """Create a backtest service for testing with an explicit provider"""
        provider = YahooProvider()
        market_service = MarketDataService(provider=provider)
        return BacktestService(market_service)
    
    @pytest.fixture
    def sample_backtest_request(self):
        """Create a sample backtest request"""
        return BacktestRequest(
            symbol="INFY.NS",
            interval=Interval.d1,
            startDate=datetime(2024, 8, 22),
            endDate=datetime(2024, 9, 22),
            strategy=StrategySpec(
                template="sma-crossover",
                params={"fast": 5, "slow": 10, "commission_bps": 25}
            ),
            initialCapital=100000,
            positionSizing=PositionSizing(type="use_all_capital")
        )
    
    def test_api_contract_compliance(self, backtest_service, sample_backtest_request):
        """Test that backtest result matches expected API contract"""
        result = backtest_service.run_generic(sample_backtest_request)
        
        # Check result structure matches BacktestResultOut
        assert hasattr(result, 'trades')
        assert hasattr(result, 'equitySeries')
        assert hasattr(result, 'metrics')
        assert hasattr(result, 'summaryCsv')
        assert hasattr(result, 'errors')
        
        # Check trades structure
        if result.trades:
            trade = result.trades[0]
            assert hasattr(trade, 'id')
            assert hasattr(trade, 'entryTs')
            assert hasattr(trade, 'exitTs')
            assert hasattr(trade, 'entryPrice')
            assert hasattr(trade, 'exitPrice')
            assert hasattr(trade, 'size')
            assert hasattr(trade, 'pnl')
            assert hasattr(trade, 'side')
            assert hasattr(trade, 'status')
        
        # Check equity series structure
        if result.equitySeries:
            equity_point = result.equitySeries[0]
            assert 'ts' in equity_point or hasattr(equity_point, 'ts')
            assert 'equity' in equity_point or hasattr(equity_point, 'equity')
        
        # Check metrics structure
        metrics = result.metrics
        assert hasattr(metrics, 'netProfit')
        assert hasattr(metrics, 'totalTrades')
        assert hasattr(metrics, 'maxDrawdown')
        assert hasattr(metrics, 'winRate')
        assert hasattr(metrics, 'CAGR')
    
    def test_equity_curve_consistency(self, backtest_service, sample_backtest_request):
        """Test that equity curve is consistent with trades"""
        result = backtest_service.run_generic(sample_backtest_request)
        
        if not result.trades or not result.equitySeries:
            pytest.skip("No trades or equity data to validate")
        
        # Equity series should not go to zero unexpectedly
        equity_values = [
            eq.equity if hasattr(eq, 'equity') else eq['equity'] 
            for eq in result.equitySeries
        ]
        
        # No equity value should be exactly zero (unless capital is completely lost)
        zero_equity_count = sum(1 for eq in equity_values if eq == 0.0)
        assert zero_equity_count == 0, f"Found {zero_equity_count} zero equity points"
        
        # Equity should start close to initial capital
        initial_equity = equity_values[0]
        assert abs(initial_equity - sample_backtest_request.initialCapital) < 1000
        
        # Final equity should equal initial capital + total PnL
        final_equity = equity_values[-1]
        total_pnl = sum(trade.pnl for trade in result.trades if trade.pnl is not None)
        expected_final = sample_backtest_request.initialCapital + total_pnl
        
        # Allow small rounding differences
        assert abs(final_equity - expected_final) < 10, \
            f"Final equity {final_equity} != initial + PnL {expected_final}"
    
    def test_trade_reconciliation(self, backtest_service, sample_backtest_request):
        """Test that trades can be reconciled with position changes"""
        result = backtest_service.run_generic(sample_backtest_request)
        
        if not result.trades:
            pytest.skip("No trades to reconcile")
        
        # Check that trades are properly paired (buy/sell)
        open_trades = [t for t in result.trades if t.status == "open"]
        closed_trades = [t for t in result.trades if t.status == "closed"]
        
        # Should not have many open trades at the end
        assert len(open_trades) <= 1, f"Too many open trades: {len(open_trades)}"
        
        # Closed trades should have all required fields
        for trade in closed_trades:
            assert trade.entryTs is not None
            assert trade.exitTs is not None
            assert trade.entryPrice > 0
            assert trade.exitPrice > 0
            assert trade.size > 0
            assert trade.pnl is not None
            assert trade.exitTs >= trade.entryTs
    
    def test_commission_application(self, backtest_service):
        """Test that commission is properly applied to trades"""
        # Create request with high commission to test
        request = BacktestRequest(
            symbol="INFY.NS",
            interval=Interval.d1,
            startDate=datetime(2024, 8, 22),
            endDate=datetime(2024, 9, 22),
            strategy=StrategySpec(
                template="sma-crossover",
                params={"fast": 5, "slow": 10, "commission_bps": 100}  # 1% commission
            ),
            initialCapital=100000,
            positionSizing=PositionSizing(type="use_all_capital")
        )
        
        result = backtest_service.run_generic(request)
        
        if result.trades:
            # With 1% commission, even a profitable price move should result in net loss
            # due to high commission costs
            high_commission_trades = [t for t in result.trades if t.pnl is not None]
            
            if high_commission_trades:
                # At least some trades should show the impact of high commission
                total_pnl = sum(t.pnl for t in high_commission_trades)
                # With 1% commission round-trip, it's hard to be profitable
                assert total_pnl < 5000, "Commission doesn't seem to be applied correctly"
    
    def test_position_sizing_use_all_capital(self, backtest_service, sample_backtest_request):
        """Test that use_all_capital position sizing works correctly"""
        result = backtest_service.run_generic(sample_backtest_request)
        
        if not result.trades:
            pytest.skip("No trades to check position sizing")
        
        # Check that position sizes are reasonable for use_all_capital
        for trade in result.trades:
            if trade.size and trade.entryPrice:
                trade_value = trade.size * trade.entryPrice
                # Trade value should be a significant portion of capital
                # (accounting for commission and previous trades)
                assert trade_value > 10000, f"Trade value {trade_value} seems too small for use_all_capital"
                assert trade_value < 150000, f"Trade value {trade_value} exceeds initial capital"
    
    def test_multiple_signal_types(self, backtest_service):
        """Test backtest with different strategy parameters"""
        # Test fast crossover
        fast_request = BacktestRequest(
            symbol="INFY.NS",
            interval=Interval.d1,
            startDate=datetime(2024, 8, 22),
            endDate=datetime(2024, 9, 22),
            strategy=StrategySpec(
                template="sma-crossover",
                params={"fast": 3, "slow": 7, "commission_bps": 25}
            ),
            initialCapital=100000,
            positionSizing=PositionSizing(type="use_all_capital")
        )
        
        # Test slow crossover
        slow_request = BacktestRequest(
            symbol="INFY.NS",
            interval=Interval.d1,
            startDate=datetime(2024, 8, 22),
            endDate=datetime(2024, 9, 22),
            strategy=StrategySpec(
                template="sma-crossover",
                params={"fast": 20, "slow": 50, "commission_bps": 25}
            ),
            initialCapital=100000,
            positionSizing=PositionSizing(type="use_all_capital")
        )
        
        fast_result = backtest_service.run_generic(fast_request)
        slow_result = backtest_service.run_generic(slow_request)
        
        # Fast strategy should generally have more trades
        assert len(fast_result.trades) >= len(slow_result.trades)
        
        # Both should have valid results
        assert fast_result.metrics.totalTrades >= 0
        assert slow_result.metrics.totalTrades >= 0
    
    def test_error_handling(self, backtest_service):
        """Test error handling for invalid requests"""
        # Test invalid strategy
        invalid_request = BacktestRequest(
            symbol="INFY.NS",
            interval=Interval.d1,
            startDate=datetime(2024, 8, 22),
            endDate=datetime(2024, 9, 22),
            strategy=StrategySpec(template="nonexistent-strategy"),
            initialCapital=100000,
            positionSizing=PositionSizing(type="use_all_capital")
        )
        
        result = backtest_service.run_generic(invalid_request)
        
        # Should have errors but not crash
        assert result.errors is not None
        assert len(result.errors) > 0
        assert "Unknown strategy" in result.errors[0] or "nonexistent" in result.errors[0].lower()
    
    def test_metrics_calculation(self, backtest_service, sample_backtest_request):
        """Test that metrics are calculated correctly"""
        result = backtest_service.run_generic(sample_backtest_request)
        
        if not result.trades:
            pytest.skip("No trades to calculate metrics")
        
        metrics = result.metrics
        
        # Total trades should match actual trades
        actual_trades = len([t for t in result.trades if t.status in ["closed", "open"]])
        assert metrics.totalTrades == actual_trades
        
        # Net profit should equal sum of individual trade PnLs
        calculated_pnl = sum(t.pnl for t in result.trades if t.pnl is not None)
        assert abs(metrics.netProfit - calculated_pnl) < 0.01
        
        # Win rate should be between 0 and 1
        if metrics.winRate is not None:
            assert 0 <= metrics.winRate <= 1
        
        # Max drawdown should be non-negative
        if metrics.maxDrawdown is not None:
            assert metrics.maxDrawdown >= 0


class TestCsvProviderIntegration:
    """Test integration with CSV data provider for reproducible testing"""
    
    def test_csv_provider_backtest(self):
        """Test backtest using CSV provider with fixture data"""
        # This test would use X-Provider: csv header
        # Implementation depends on how CSV fixtures are set up
        pass


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
