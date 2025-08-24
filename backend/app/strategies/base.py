from __future__ import annotations

from typing import Protocol, TypedDict, Any, List, Dict


class TradeOut(TypedDict, total=False):
	id: str
	entryTs: Any
	exitTs: Any
	entryPrice: float
	exitPrice: float
	size: int
	pnl: float
	side: str
	status: str


class AdapterOutput(TypedDict, total=False):
	params: Dict[str, Any]
	equity: List[Dict[str, Any]]  # [{ ts, equity }]
	trades: List[TradeOut]


class AdapterFn(Protocol):
	def __call__(self, params: Any, rows: List[Dict[str, Any]]) -> AdapterOutput: ...

