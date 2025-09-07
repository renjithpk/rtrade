from __future__ import annotations

import copy
from typing import Any, Dict, List, Optional, Type
from dataclasses import dataclass
from app.schemas.backtest import INJECTED_FIELDS as _INJECTED_FIELDS_CONST, COMMON_FIELDS as _COMMON_FIELDS_CONST


# We'll discover Strategy subclasses (from app.strategies.base.Strategy) and
# expose a similar spec shape previously used by the decorator-based registry.
_DISCOVERED: bool = False
_STRATEGY_CLASSES: Dict[str, Type[Any]] = {}


@dataclass
class StrategySpec:
    """Lightweight spec object returned by resolve().

    Keeps attribute access (.name, .params_model, .description, .adapter)
    so existing callers (BacktestService) continue to work unchanged.
    """
    name: str
    params_model: Optional[Any]
    description: Optional[str]
    adapter: Optional[Any] = None
    strategy_class: Optional[Type[Any]] = None
_INJECTED_FIELDS = set(_INJECTED_FIELDS_CONST)
_COMMON_FIELDS = set(_COMMON_FIELDS_CONST)


def _is_strategy_class(obj: object) -> bool:
    try:
        from app.strategies.base import Strategy

        return isinstance(obj, type) and issubclass(obj, Strategy) and obj is not Strategy
    except Exception:
        return False


def resolve(template: str) -> StrategySpec:
    key = (template or "").strip().lower()
    spec_cls = _STRATEGY_CLASSES.get(key)
    if not spec_cls:
        raise KeyError(f"unknown strategy template: {template}")
    return StrategySpec(
        name=spec_cls.template,
        params_model=getattr(spec_cls, "params_model", None),
        description=getattr(spec_cls, "description", None),
        adapter=getattr(spec_cls, "adapter", None),
        strategy_class=spec_cls,
    )


def list_names() -> List[str]:
    return sorted(_STRATEGY_CLASSES.keys())


def autodiscover() -> None:
    """Import modules in `app.strategies` and collect Strategy subclasses.

    Safe to call multiple times; discovery runs once per process. Import errors
    are ignored so that a broken strategy file doesn't bring the whole app down.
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
            module = sys.modules[full_name]
        else:
            try:
                module = importlib.import_module(full_name)
            except Exception:
                # skip modules that fail to import
                continue

        # Inspect module members for Strategy subclasses
        for attr_name in dir(module):
            try:
                attr = getattr(module, attr_name)
            except Exception:
                continue
            if _is_strategy_class(attr):
                # Expect classes to provide `template` and `params_model`
                tmpl = getattr(attr, "template", None)
                params_model = getattr(attr, "params_model", None)
                # validate params_model is a Pydantic model class
                def _is_pydantic_model_class(pm: object) -> bool:
                    try:
                        # pydantic v2 BaseModel
                        from pydantic import BaseModel as _BaseModel
                        return isinstance(pm, type) and issubclass(pm, _BaseModel)
                    except Exception:
                        # Fallback: check for pydantic-style attributes
                        return hasattr(pm, 'model_fields') or hasattr(pm, 'model_dump')

                if not tmpl or params_model is None or not _is_pydantic_model_class(params_model):
                    # ignore classes that don't expose the required metadata
                    continue
                key = tmpl.strip().lower()
                # keep the first seen class for a given template name
                if key not in _STRATEGY_CLASSES:
                    _STRATEGY_CLASSES[key] = attr

    _DISCOVERED = True


def list_specs() -> List[Dict[str, Any]]:
    """Return list of strategy specs suitable for the API UI.

    Each entry mirrors the previous `list_specs()` shape: includes the
    Pydantic params model JSON schema when available and a minimal
    `requestTemplate` for the UI.
    """
    autodiscover()
    out: List[Dict[str, Any]] = []
    for key in sorted(_STRATEGY_CLASSES.keys()):
        cls = _STRATEGY_CLASSES[key]
        params_model = getattr(cls, "params_model", None)
        schema: Optional[Dict[str, Any]] = None
        if params_model is not None:
            try:
                schema = params_model.model_json_schema()  # pydantic v2
            except Exception:
                try:
                    schema = params_model.schema()  # fallback
                except Exception:
                    schema = None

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

                ui_schema = remove_fields(schema, _INJECTED_FIELDS)
                present_common = _COMMON_FIELDS & set((schema.get("properties") or {}).keys())
                common_schema = subset_schema(schema, present_common) if present_common else {"type": "object", "properties": {}}
                strategy_schema = remove_fields(ui_schema, _COMMON_FIELDS) if ui_schema else None
            except Exception:
                ui_schema = None
                common_schema = None
                strategy_schema = None

        # Build minimal request template
        request_params: Dict[str, Any] = {}
        param_order: List[str] = []
        try:
            field_order = list((getattr(params_model, "model_fields", {}) or {}).keys()) if params_model is not None else []
            props = (ui_schema.get("properties", {}) if ui_schema else {})
            for k in field_order:
                if k in props:
                    default = props.get(k, {}).get("default", None)
                    request_params[k] = default
                    param_order.append(k)
        except Exception:
            request_params = {}
            param_order = []

        out.append({
            "name": getattr(cls, "template", key),
            "description": getattr(cls, "description", None),
            "paramsSchema": schema,
            "uiParamsSchema": ui_schema,
            "commonParamsSchema": common_schema,
            "strategyParamsSchema": strategy_schema,
            "injectedFields": sorted(list(_INJECTED_FIELDS)),
            "commonFields": sorted(list(_COMMON_FIELDS)),
            "strategyFields": sorted([k for k in (ui_schema.get("properties", {}) if ui_schema else {}).keys() if k not in _COMMON_FIELDS]) if ui_schema else [],
            "requestTemplate": {
                "template": getattr(cls, "template", key),
                "version": "1.0",
                "params": request_params,
                "paramOrder": param_order,
            },
        })

    return out
