from __future__ import annotations

from dataclasses import dataclass
import copy
from app.schemas.backtest import INJECTED_FIELDS as _INJECTED_FIELDS_CONST, COMMON_FIELDS as _COMMON_FIELDS_CONST
from typing import Any, Callable, Dict, List, Optional


# Types
ParamsModelT = Any  # Typically a pydantic BaseModel subclass
AdapterFn = Callable[[Any, List[dict]], dict]


@dataclass
class StrategySpec:
    name: str
    params_model: ParamsModelT
    adapter: AdapterFn
    description: Optional[str] = None


_REGISTRY: Dict[str, StrategySpec] = {}
_DISCOVERED: bool = False
_INJECTED_FIELDS = set(_INJECTED_FIELDS_CONST)
_COMMON_FIELDS = set(_COMMON_FIELDS_CONST)


def register(
    name: str,
    *,
    params_model: ParamsModelT,
    description: Optional[str] = None,
):
    """Decorator to register a strategy adapter.

    Example:
        @register("sma-crossover", params_model=SMACrossParams, aliases=["sma", "sma_cross"]) 
        def run(params: SMACrossParams, ohlcv_rows: List[dict]) -> dict: ...
    """

    def _decorator(fn: AdapterFn):
        spec = StrategySpec(
            name=name,
            params_model=params_model,
            adapter=fn,
            description=description,
        )
        key = (name or "").strip().lower()
        if not key:
            raise ValueError("strategy name cannot be empty")
        if key in _REGISTRY:
            raise ValueError(f"strategy '{key}' already registered")
        _REGISTRY[key] = spec
        return fn

    return _decorator


def resolve(template: str) -> StrategySpec:
    key = (template or "").strip().lower()
    spec = _REGISTRY.get(key)
    if not spec:
        raise KeyError(f"unknown strategy template: {template}")
    return spec


def list_names() -> List[str]:
    # Return canonical names (deduplicated)
    return sorted({spec.name for spec in _REGISTRY.values()})


def autodiscover() -> None:
    """Import all modules in app.strategies so their register() decorators run.

    Safe to call multiple times; discovery runs once per process.
    """
    global _DISCOVERED
    if _DISCOVERED:
        return
    import importlib
    import pkgutil
    import sys

    pkg_name = "app.strategies"
    try:
        pkg = importlib.import_module(pkg_name)
    except Exception:
        # If strategies package isn't importable, skip
        return

    path = getattr(pkg, "__path__", None)
    if not path:
        return

    for modinfo in pkgutil.iter_modules(path):
        mod_name = modinfo.name
        if mod_name.startswith("__") or mod_name in {"registry"}:
            continue
        full_name = f"{pkg_name}.{mod_name}"
        if full_name in sys.modules:
            continue
        try:
            importlib.import_module(full_name)
        except Exception:
            # Don't fail the app if a strategy import errors; developers will see logs
            # Optionally, you can log this exception from a central logger
            continue

    _DISCOVERED = True


def list_specs() -> List[Dict[str, Any]]:
    """Return strategy specs for API use: canonical name and aliases.

    Each strategy appears once (by canonical name) with its alias list.
    """
    seen: Dict[str, StrategySpec] = {}
    for spec in _REGISTRY.values():
        seen[spec.name] = spec
    out: List[Dict[str, Any]] = []
    for name, spec in sorted(seen.items(), key=lambda kv: kv[0]):
        schema: Optional[Dict[str, Any]] = None
        try:
            # Pydantic v2 API
            schema = spec.params_model.model_json_schema()  # type: ignore[attr-defined]
        except Exception:
            try:
                # Fallback for v1 if ever used
                schema = spec.params_model.schema()  # type: ignore[attr-defined]
            except Exception:
                schema = None

        # Build a UI-focused schema that excludes fields injected from the BacktestRequest top-level
        ui_schema: Optional[Dict[str, Any]] = None
        common_schema: Optional[Dict[str, Any]] = None
        strategy_schema: Optional[Dict[str, Any]] = None
        if schema and isinstance(schema, dict):
            try:
                def subset_schema(base: Dict[str, Any], keep: set[str]) -> Dict[str, Any]:
                    s = copy.deepcopy(base)
                    props = s.get("properties", {}) or {}
                    new_props = {k: v for k, v in props.items() if k in keep}
                    s["properties"] = new_props
                    req = s.get("required")
                    if isinstance(req, list):
                        s["required"] = [k for k in req if k in keep]
                    return s

                def remove_fields(base: Dict[str, Any], drop: set[str]) -> Dict[str, Any]:
                    s = copy.deepcopy(base)
                    props = s.get("properties", {}) or {}
                    for k in list(props.keys()):
                        if k in drop:
                            props.pop(k, None)
                    s["properties"] = props
                    req = s.get("required")
                    if isinstance(req, list):
                        s["required"] = [k for k in req if k not in drop]
                    return s

                # uiSchema hides injected fields only
                ui_schema = remove_fields(schema, _INJECTED_FIELDS)
                # common schema: only common fields (and present in model)
                present_common = _COMMON_FIELDS & set((schema.get("properties") or {}).keys())
                common_schema = subset_schema(schema, present_common) if present_common else {"type": "object", "properties": {}}
                # strategy schema: ui minus common fields
                strategy_schema = remove_fields(ui_schema, _COMMON_FIELDS) if ui_schema else None
            except Exception:
                ui_schema = None
                common_schema = None
                strategy_schema = None

        # Build a minimal request template with ordered params (excluding injected)
        request_params: Dict[str, Any] = {}
        param_order: List[str] = []
        try:
            # Preserve declaration order from the Pydantic model
            field_order = list((getattr(spec.params_model, "model_fields", {}) or {}).keys())
            props = (ui_schema.get("properties", {}) if ui_schema else {})
            # Build in order: fields that are in ui (i.e., excluding injected)
            for k in field_order:
                if k in props:
                    default = props.get(k, {}).get("default", None)
                    request_params[k] = default
                    param_order.append(k)
        except Exception:
            request_params = {}
            param_order = []

        out.append({
            "name": spec.name,
            "description": spec.description,
            "paramsSchema": schema,
            "uiParamsSchema": ui_schema,
            "commonParamsSchema": common_schema,
            "strategyParamsSchema": strategy_schema,
            "injectedFields": sorted(list(_INJECTED_FIELDS)),
            "commonFields": sorted(list(_COMMON_FIELDS)),
            "strategyFields": sorted([k for k in (ui_schema.get("properties", {}) if ui_schema else {}).keys() if k not in _COMMON_FIELDS]) if ui_schema else [],
            "requestTemplate": {
                "template": spec.name,
                "version": "1.0",
                "params": request_params,
                "paramOrder": param_order,
            },
        })
    return out
