import pytest
from pydantic import ValidationError
from typing import cast

from app.schemas.backtest import StrategySpec, BatchStrategySpec


def test_strategy_spec_rejects_comma_and_colon_strings():
    # Comma in string
    with pytest.raises(ValidationError):
        StrategySpec(template="sma-crossover", params={"note": "a,b"})

    # Colon in string
    with pytest.raises(ValidationError):
        StrategySpec(template="sma-crossover", params={"session": "09:30"})

    # Nested dict/list cases should also be rejected
    with pytest.raises(ValidationError):
        StrategySpec(template="sma-crossover", params={"nested": {"k": ["1:2", "ok"]}})

    # Numeric values and clean strings are fine
    ok = StrategySpec(template="sma-crossover", params={"fast": 5, "mode": "simple"})
    assert ok.params["fast"] == 5
    assert ok.params["mode"] == "simple"


def test_batch_strategy_spec_rejects_reserved_chars_in_lists_and_defaults():
    # params using list shorthand with a reserved comma should be rejected
    with pytest.raises(ValidationError):
        # cast to dict to satisfy static type checkers; runtime should still raise
        BatchStrategySpec(
            template="sma-crossover",
            params=cast(dict, {"hint": ["x,y"]}),
        )

    # defaults containing colon should be rejected
    from app.schemas.backtest import SingleExpr

    with pytest.raises(ValidationError):
        BatchStrategySpec(
            template="sma-crossover",
            params={"slow": SingleExpr(value=10)},
            defaults={"window": "5:10"},
        )

    # Valid case using simple params and defaults
    ok = BatchStrategySpec(
        template="sma-crossover",
        params={"fast": SingleExpr(value=5), "slow": SingleExpr(value=10)},
        defaults={"commission_bps": 5},
    )
    # After normalization, params entries are typed models; ensure defaults present
    assert ok.defaults["commission_bps"] == 5
