"""Portfolio state tracking for backtest execution (copied from app/engine/portfolio.py)."""

from datetime import datetime
from typing import Dict, List, Optional
from pydantic import BaseModel, Field
from app.schemas.backtest import Trade


class Position(BaseModel):
    """Current position state."""
    symbol: str
    shares: int = 0
    entry_price: Optional[float] = None
    entry_ts: Optional[datetime] = None
    side: str = "long"
    open_trade_id: Optional[str] = None


class PortfolioState(BaseModel):
    """Current portfolio state during backtest execution."""
    cash: float
    positions: Dict[str, Position] = Field(default_factory=dict)
    equity_history: List[Dict] = Field(default_factory=list)
    
    def get_position(self, symbol: str) -> Position:
        """Get position for symbol, creating if doesn't exist."""
        if symbol not in self.positions:
            self.positions[symbol] = Position(symbol=symbol)
        return self.positions[symbol]
    
    def calculate_mtm_equity(self, prices: Dict[str, float]) -> float:
        """Calculate mark-to-market equity."""
        position_value = 0.0
        for symbol, position in self.positions.items():
            if position.shares > 0 and symbol in prices:
                position_value += position.shares * prices[symbol]
        return self.cash + position_value
    
    def record_equity_point(self, ts: datetime, prices: Dict[str, float]):
        """Record equity at a point in time."""
        equity = self.calculate_mtm_equity(prices)
        self.equity_history.append({
            "ts": ts,
            "equity": equity
        })
