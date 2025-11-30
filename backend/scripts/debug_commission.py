from datetime import datetime
from app.backtest.executor import TradeExecutor
from app.backtest.signals import Signal, SignalAction
from app.schemas.backtest import PositionSizing

signals = [
    Signal(ts=datetime(2024,1,1), action=SignalAction.BUY, price=100, symbol="TEST"),
    Signal(ts=datetime(2024,1,2), action=SignalAction.SELL, price=105, symbol="TEST"),
]

commission_levels = [0,10,25,50,100]

for commission in commission_levels:
    ex = TradeExecutor(initial_capital=100000, position_sizing=PositionSizing(type="use_all_capital"), commission_bps=commission)
    trades = []
    for s in signals:
        t = ex.execute_signal(s)
        print(f"commission={commission} signal={s.action} returned={t}")
        if t:
            trades.append(t)
    for t in trades:
        print('TRADE:', t.id, 'entry_price=', t.entryPrice, 'exit=', t.exitPrice, 'size=', t.size, 'pnl=', t.pnl, 'entry_comm=', t.entry_commission, 'exit_comm=', t.exit_commission, 'total_comm=', t.total_commission)
    total_pnl = sum(t.pnl for t in trades if t.pnl)
    print(f"commission {commission} total pnl: {total_pnl}\n")
