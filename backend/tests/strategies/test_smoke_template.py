import os
import importlib
import pkgutil


def _discover_strategy_module(base_pkg: str = "app.strategies.dynamic_staging") -> str | None:
    """Try to discover a candidate strategy module under `base_pkg`.

    Returns the full module name (e.g. 'app.strategies.dynamic_staging.sma_crossover_v2')
    or None if nothing suitable is found.
    """
    try:
        pkg = importlib.import_module(base_pkg)
    except Exception:
        return None

    if not hasattr(pkg, "__path__"):
        return None

    for finder, name, ispkg in pkgutil.iter_modules(pkg.__path__):
        if name.startswith("_"):
            continue
        full = f"{base_pkg}.{name}"
        try:
            sub = importlib.import_module(full)
        except Exception:
            # ignore modules that fail to import in discovery
            continue
        # prefer modules that expose a Strategy subclass
        try:
            from app.strategies.base import Strategy

            for v in vars(sub).values():
                try:
                    if isinstance(v, type) and issubclass(v, Strategy) and v is not Strategy:
                        return full
                except Exception:
                    continue
        except Exception:
            # if base Strategy can't be imported for some reason, still return
            # the first successfully imported module
            return full

    return None


def test_smoke_strategy_import_and_run():
    # The smoke runner sets SMOKE_STRATEGY_MODULE to the full module path.
    # If it's not present (for example when running tests directly from an
    # editor), try to auto-discover a candidate under
    # `app.strategies.dynamic_staging`.
    mod_name = os.environ.get("SMOKE_STRATEGY_MODULE") or _discover_strategy_module()
    assert mod_name, "SMOKE_STRATEGY_MODULE not set and no candidate found under app.strategies.dynamic_staging"

    mod = importlib.import_module(mod_name)

    # Prefer a well-known class name if present, otherwise pick the first
    # subclass of Strategy defined in the module.
    cls = getattr(mod, "SMACrossoverV2", None)
    if cls is None:
        from app.strategies.base import Strategy

        for v in vars(mod).values():
            try:
                if isinstance(v, type) and issubclass(v, Strategy) and v is not Strategy:
                    cls = v
                    break
            except Exception:
                continue

    assert cls is not None, "No Strategy class found in module"

    # Use small SMA periods so the indicator warms quickly in the smoke test.
    inst = cls("TEST", fast=2, slow=3)
    inst.on_start()

    # Feed a short sequence of bars (dicts are accepted by the strategy)
    prices = [1, 2, 3, 2, 4, 5, 4, 6]
    for i, p in enumerate(prices):
        bar = {"ts": f"2020-01-01T00:00:{i:02d}Z", "c": p}
        inst.on_bar(bar)

    inst.on_end()

    # Strategy should expose `signals` as a tuple or list (accept either
    # since some strategies provide a simple list attribute while the base
    # class exposes an immutable tuple property).
    assert isinstance(inst.signals, (tuple, list))
