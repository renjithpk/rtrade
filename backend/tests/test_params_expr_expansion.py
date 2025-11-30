import pytest
from typing import cast

from app.schemas.backtest import BatchStrategySpec
from app.schemas.backtest import ListExpr, RangeExpr

def test_params_expr_list_and_range_expansion():
	spec = BatchStrategySpec(
		template="sma-crossover",
		params={
			"fast": ListExpr(values=[5, 6]),
			"slow": RangeExpr(start=10, stop=20, step=10),
		},
		defaults={"commission_bps": 5},
	)

	combos = spec.expand_params_expr()
	# fast:2 * slow:2 => 4 combos
	assert len(combos) == 4
	# defaults merged
	assert all(c["commission_bps"] == 5 for c in combos)

def test_params_expr_limit_enforced():
	spec = BatchStrategySpec(
		template="sma-crossover",
		params={
			"a": RangeExpr(start=1, stop=10000, step=1),
		},
	)
	spec.EXPANSION_LIMIT = 10
	with pytest.raises(ValueError):
		spec.expand_params_expr()


