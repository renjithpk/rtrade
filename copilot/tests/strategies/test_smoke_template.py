import importlib
import inspect
import json
import os
import pytest

try:
    from app.strategies.base import Strategy, Bar
except Exception:
    # If app package is not importable in the test environment, skip the tests
    Strategy = None
    Bar = None


def load_fixture():
    here = os.path.dirname(__file__)
    path = os.path.join(here, '..', 'fixtures', 'minimum_bars.json')
    with open(path, 'r') as f:
        return json.load(f)


def find_strategy_class(module):
    if Strategy is None:
        return None
    for obj in module.__dict__.values():
        if inspect.isclass(obj) and issubclass(obj, Strategy) and obj is not Strategy:
            return obj
    return None


def instantiate_strategy(cls):
    # Try common constructor patterns
    try:
        return cls("AAPL")
    except TypeError:
        try:
            return cls()
        except Exception as e:
            pytest.skip(f"Cannot instantiate strategy {cls}: {e}")


def to_bar(row):
    if Bar is None:
        return row
    try:
        return Bar(**row)
    except Exception:
        return row


def test_smoke_strategy_import_and_run():
    module_name = os.environ.get("SMOKE_STRATEGY_MODULE", "app.strategies.dynamic_staging.sma_crossover_v2")
    # Import module (this will surface top-level import errors)
    module = importlib.import_module(module_name)

    strat_cls = find_strategy_class(module)
    assert strat_cls is not None, f"No Strategy subclass found in {module_name}"

    inst = instantiate_strategy(strat_cls)
    bars = load_fixture()

    for row in bars:
        bar = to_bar(row)
        # call on_bar and ensure it doesn't crash
        inst.on_bar(bar)

    # Optional: assert signals list exists and is a list when present
    signals = getattr(inst, "signals", None)
    if signals is not None:
        assert isinstance(signals, list)
