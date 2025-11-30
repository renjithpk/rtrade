from datetime import datetime
from app.backtest.position_sizer import PositionSizer
from app.backtest.portfolio import PortfolioState
from app.backtest.signals import Signal, SignalAction

signal = Signal(ts=datetime(2024,1,1), action=SignalAction.BUY, price=100, symbol='TEST')
for commission in [0,10,25,50,100]:
    ps = PositionSizer(position_sizing={'type':'use_all_capital'}, commission_bps=commission)
    portfolio = PortfolioState(cash=100000)
    shares = ps.calculate_shares(signal, portfolio)
    print('commission',commission,'shares',shares,'commission_bps_attr',ps.commission_bps)
