"""Position sizing logic for backtest execution (copied from app/engine/position_sizer.py)."""

from typing import Optional, Any
from app.schemas.backtest import PositionSizing
from app.backtest.portfolio import PortfolioState
from app.backtest.signals import Signal


class PositionSizer:
    """Handles position sizing logic based on request configuration.

    Accepts an optional `PositionSizing`. If None is provided the default
    PositionSizing() (currently `use_all_capital`) is used so callers may pass
    request.positionSizing directly without additional checks.
    """

    def __init__(self, position_sizing: Optional[Any] = None, commission_bps: float = 0.0):
        # Strict: accept either None or a PositionSizing model. Do not accept
        # raw dicts/objects to avoid silent coercion across boundaries.
        if position_sizing is None:
            self.position_sizing: PositionSizing = PositionSizing()
        elif isinstance(position_sizing, PositionSizing):
            self.position_sizing = position_sizing
        else:
            raise ValueError("position_sizing must be a PositionSizing model or None")
        self.commission_bps = commission_bps
    
    def calculate_shares(self, signal: Signal, portfolio: PortfolioState) -> int:
        """Calculate number of shares to trade based on signal and portfolio state."""
        if signal.action == "SELL" or signal.action == "CLOSE":
            # For sell signals, return current position size
            position = portfolio.get_position(signal.symbol)
            return position.shares
        
        if signal.action == "BUY":
            if self.position_sizing.type == "use_all_capital":
                return self._calculate_use_all_capital(signal, portfolio)
        
        return 0
    
    def _calculate_use_all_capital(self, signal: Signal, portfolio: PortfolioState) -> int:
        """Calculate shares using all available capital."""
        # Compute per-share cost including entry commission so the resulting
        # shares multiplied by per-share entry cost will not exceed cash.
        # Entry commission per share = commission_bps/10000 * price
        per_share_entry_cost = signal.price * (1.0 + (self.commission_bps / 10000.0))

        if per_share_entry_cost <= 0 or portfolio.cash <= 0:
            return 0

        shares = int(portfolio.cash / per_share_entry_cost)
        return max(0, shares)
