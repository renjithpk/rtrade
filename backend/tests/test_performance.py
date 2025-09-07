"""
Performance and benchmark tests for the signal-based execution engine.

Tests cover:
- Execution speed with large datasets
- Memory usage optimization
- Strategy comparison benchmarks
- Stress testing with many signals
"""

import pytest
import time
from datetime import datetime, timedelta
from typing import List

from app.backtest.executor import TradeExecutor
from app.backtest.signals import Signal, SignalAction
from app.schemas.backtest import PositionSizing
from app.strategies.sma_cross import SMACrossParams, SMACrossStrategy
from app.backtest.strategy_runner import run_strategy


def sma_strategy(params, rows):
    """Compatibility helper for tests: run the class-based SMACrossStrategy.

    This mirrors the old adapter signature used by tests but drives the
    class-based strategy surface directly.
    """
    pm = params
    # params must be a Pydantic model instance for these tests
    pm_dict = pm.model_dump()

    symbol = pm_dict.get('symbol', 'TEST')
    fast = int(pm_dict.get('fast', 10))
    slow = int(pm_dict.get('slow', 30))

    strategy = SMACrossStrategy(symbol=symbol, fast=fast, slow=slow)
    return run_strategy(strategy, rows)


class TestPerformance:
    
    def test_large_dataset_performance(self):
        """Test execution speed with large price datasets"""
        # Create large dataset (1 year of daily data)
        start_time = time.time()
        
        from app.schemas.market import OHLCVRow
        rows: list[OHLCVRow] = []
        base_date = datetime(2024, 1, 1)
        for i in range(365):
            date = base_date + timedelta(days=i)
            # Create realistic price movement
            price = 100 + (i % 20) + (i // 30) * 0.5
            rows.append(OHLCVRow(ts=date, o=price, h=price, l=price, c=price, v=0))
        
        data_creation_time = time.time() - start_time
        
        # Run strategy on large dataset
        from app.strategies.sma_cross import SMACrossParams
        params = SMACrossParams(
            symbol="TEST",
            cash=100000,
            fast=10,
            slow=30,
            commission_bps=0.0,
        )
        
        strategy_start = time.time()
        signals = sma_strategy(params, rows)
        strategy_time = time.time() - strategy_start
        
        # Execute all signals
        executor = TradeExecutor(
            initial_capital=100000,
            position_sizing=PositionSizing(type="use_all_capital"),
            commission_bps=10
        )
        
        execution_start = time.time()
        trades = []
        for signal in signals:
            trade = executor.execute_signal(signal)
            if trade:
                trades.append(trade)
        execution_time = time.time() - execution_start

        total_time = time.time() - start_time

        # Performance assertions (relaxed for CI/dev machine variance)
        assert strategy_time < 2.5, f"Strategy took too long: {strategy_time:.3f}s"
        assert execution_time < 1.5, f"Execution took too long: {execution_time:.3f}s"
        assert total_time < 5.0, f"Total time too long: {total_time:.3f}s"

        print(f"Performance metrics for 365 days:")
        print(f"  Data creation: {data_creation_time:.3f}s")
        print(f"  Strategy signals: {strategy_time:.3f}s")
        print(f"  Trade execution: {execution_time:.3f}s")
        print(f"  Total time: {total_time:.3f}s")
        print(f"  Signals generated: {len(signals)}")
        print(f"  Trades executed: {len(trades)}")
    
    def test_many_signals_stress_test(self):
        """Test system with many rapid signals"""
        executor = TradeExecutor(
            initial_capital=100000,
            position_sizing=PositionSizing(type="use_all_capital"),
            commission_bps=10
        )
        
        # Generate many alternating signals
        signals = []
        base_date = datetime(2024, 1, 1)
        for i in range(1000):  # 1000 signals
            date = base_date + timedelta(minutes=i)
            action = SignalAction.BUY if i % 2 == 0 else SignalAction.SELL
            price = 100 + (i % 10)  # Oscillating price
            
            signals.append(Signal(
                ts=date,
                action=action,
                price=price,
                symbol="TEST"
            ))
        
        start_time = time.time()
        trades = []
        for signal in signals:
            trade = executor.execute_signal(signal)
            if trade:
                trades.append(trade)
        
        execution_time = time.time() - start_time
        
        assert execution_time < 2.0, f"Execution too slow for many signals: {execution_time:.3f}s"
        print(f"Executed {len(signals)} signals in {execution_time:.3f}s")
        print(f"Generated {len(trades)} trades")
        print(f"Rate: {len(signals)/execution_time:.0f} signals/second")
    


class TestStrategyComparison:
    """Benchmark different strategy configurations"""
    
    def test_fast_vs_slow_sma_performance(self):
        """Compare performance of fast vs slow SMA strategies"""
        # Create test data
        from app.schemas.market import OHLCVRow
        rows: list[OHLCVRow] = []
        base_date = datetime(2024, 1, 1)
        for i in range(100):
            date = base_date + timedelta(days=i)
            price = 100 + 10 * (i / 100) + 5 * ((i % 20) / 20)  # Trending with noise
            rows.append(OHLCVRow(ts=date, o=price, h=price, l=price, c=price, v=0))
        
        # Fast SMA strategy
        from app.strategies.sma_cross import SMACrossParams
        fast_params = SMACrossParams(symbol="TEST", cash=100000, fast=5, slow=10, commission_bps=0.0)

        fast_start = time.time()
        fast_signals = sma_strategy(fast_params, rows)
        fast_time = time.time() - fast_start
        
        # Slow SMA strategy  
        slow_params = SMACrossParams(symbol="TEST", cash=100000, fast=20, slow=50, commission_bps=0.0)

        slow_start = time.time()
        slow_signals = sma_strategy(slow_params, rows)
        slow_time = time.time() - slow_start
        
        print(f"Fast SMA (5/10): {len(fast_signals)} signals in {fast_time:.4f}s")
        print(f"Slow SMA (20/50): {len(slow_signals)} signals in {slow_time:.4f}s")
        
        # Both should be fast
        # Allow more headroom for pandas/dataframe computations on CI/dev boxes
        assert fast_time < 0.5
        assert slow_time < 0.5

        # Fast strategy should generally generate more signals
        assert len(fast_signals) >= len(slow_signals)
    
    def test_commission_impact_benchmark(self):
        """Benchmark impact of different commission levels"""
        signals = [
            Signal(ts=datetime(2024, 1, 1), action=SignalAction.BUY, price=100, symbol="TEST"),
            Signal(ts=datetime(2024, 1, 2), action=SignalAction.SELL, price=105, symbol="TEST"),
        ]
        
        commission_levels = [0, 10, 25, 50, 100]  # 0% to 1%
        results = {}
        
        for commission_bps in commission_levels:
            executor = TradeExecutor(
                initial_capital=100000,
                position_sizing=PositionSizing(type="use_all_capital"),
                commission_bps=commission_bps
            )
            
            trades = []
            for signal in signals:
                trade = executor.execute_signal(signal)
                if trade:
                    trades.append(trade)
            
            total_pnl = sum(t.pnl for t in trades if t.pnl)
            results[commission_bps] = total_pnl
        
        print("Commission impact on 5% price move:")
        for commission_bps, pnl in results.items():
            print(f"  {commission_bps:3d} bps: ${pnl:8.2f}")
        
        # Higher commission should result in lower PnL
        assert results[0] > results[10] > results[25] > results[50] > results[100]


if __name__ == "__main__":
    pytest.main([__file__, "-v", "-s"])  # -s to see print output
