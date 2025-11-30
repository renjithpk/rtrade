from __future__ import annotations

import copy
from typing import Any, Dict, List, Optional, Type, TypedDict, cast
from dataclasses import dataclass
from app.schemas.backtest import INJECTED_FIELDS as _INJECTED_FIELDS_CONST, COMMON_FIELDS as _COMMON_FIELDS_CONST


# TypedDict describing the public shape returned by `list_specs()`
class StrategySpecOut(TypedDict, total=False):
    name: str
    description: Optional[str]
    paramsSchema: Optional["ParamsSchemaTD"]
    uiParamsSchema: Optional["ParamsSchemaTD"]
    commonParamsSchema: Optional["ParamsSchemaTD"]
    strategyParamsSchema: Optional["ParamsSchemaTD"]
    injectedFields: List[str]
    commonFields: List[str]
    strategyFields: List[str]
    # Request template with a stable shape used by the UI
    requestTemplate: "RequestTemplate"


class RequestTemplate(TypedDict, total=False):
    template: str
    version: str
    params: Dict[str, object]
    paramOrder: List[str]
    # Augmented by API layer when view=full
    paramsMeta: Dict[str, Dict[str, object]]


# TypedDict for a minimal JSON-schema-like params description used by UI
class ParamsSchemaTD(TypedDict, total=False):
    type: str
    properties: Dict[str, Dict[str, object]]
    required: List[str]


# We'll discover Strategy subclasses (from app.strategies.base.Strategy) and
# expose a similar spec shape previously used by the decorator-based registry.
_DISCOVERED: bool = False
_STRATEGY_CLASSES: Dict[str, Type[Any]] = {}
_LOAD_ERRORS: List[Dict[str, str]] = []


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
    import importlib.util
    import pkgutil
    import sys
    import logging

    logger = logging.getLogger(__name__)

    pkg_name = "app.strategies"
    try:
        pkg = importlib.import_module(pkg_name)
    except Exception as e:
        logger.error(f"Failed to import package {pkg_name}: {e}")
        return

    path = getattr(pkg, "__path__", None)
    if not path:
        logger.warning(f"No path found for package {pkg_name}")
        return

    # validate params_model is a Pydantic model class
    def _is_pydantic_model_class(pm: object) -> bool:
        try:
            # pydantic v2 BaseModel
            from pydantic import BaseModel as _BaseModel
            return isinstance(pm, type) and issubclass(pm, _BaseModel)
        except Exception:
            # Fallback: check for pydantic-style attributes
            return hasattr(pm, 'model_fields') or hasattr(pm, 'model_dump')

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
            except Exception as e:
                logger.warning(f"Failed to import module {full_name}: {e}")
                continue

        # Inspect module members for Strategy subclasses
        for attr_name in dir(module):
            try:
                attr = getattr(module, attr_name)
            except Exception as e:
                logger.warning(f"Failed to get attribute {attr_name} from {full_name}: {e}")
                continue
            if _is_strategy_class(attr):
                # Expect classes to provide `template` and `params_model`
                tmpl = getattr(attr, "template", None)
                params_model = getattr(attr, "params_model", None)

                if not tmpl or params_model is None or not _is_pydantic_model_class(params_model):
                    # ignore classes that don't expose the required metadata
                    continue
                key = tmpl.strip().lower()
                # keep the first seen class for a given template name
                if key not in _STRATEGY_CLASSES:
                    _STRATEGY_CLASSES[key] = attr

    # Also scan dynamic_staging directory for experimental strategies
    import os
    staging_dir = os.path.join(os.path.dirname(__file__), "dynamic_staging")
    if os.path.exists(staging_dir):
        logger.info(f"Scanning dynamic_staging directory: {staging_dir}")
        for filename in os.listdir(staging_dir):
            if filename.endswith(".py") and not filename.startswith("_"):
                filepath = os.path.join(staging_dir, filename)
                module_name = f"app.strategies.dynamic_staging.{filename[:-3]}"  # remove .py
                
                try:
                    spec = importlib.util.spec_from_file_location(module_name, filepath)
                    if spec and spec.loader:
                        module = importlib.util.module_from_spec(spec)
                        spec.loader.exec_module(module)
                        
                        # Inspect module members for Strategy subclasses
                        for attr_name in dir(module):
                            try:
                                attr = getattr(module, attr_name)
                            except Exception as e:
                                error_msg = f"Failed to get attribute {attr_name} from {module_name}: {e}"
                                logger.warning(error_msg)
                                _LOAD_ERRORS.append({"file": filename, "error": error_msg, "type": "attribute_error"})
                                continue
                            if _is_strategy_class(attr):
                                tmpl = getattr(attr, "template", None)
                                params_model = getattr(attr, "params_model", None)
                                
                                if not tmpl or params_model is None or not _is_pydantic_model_class(params_model):
                                    error_msg = f"Strategy {attr_name} in {filename} missing required attributes (template/params_model)"
                                    logger.warning(error_msg)
                                    _LOAD_ERRORS.append({"file": filename, "strategy": attr_name, "error": error_msg, "type": "validation_error"})
                                    continue
                                key = tmpl.strip().lower()
                                if key not in _STRATEGY_CLASSES:
                                    _STRATEGY_CLASSES[key] = attr
                                    logger.info(f"Loaded dynamic strategy: {key} from {filename}")
                except Exception as e:
                    error_msg = f"Failed to load dynamic strategy {filename}: {e}"
                    logger.warning(error_msg)
                    _LOAD_ERRORS.append({"file": filename, "error": error_msg, "type": "import_error"})
                    continue

    logger.info(f"Strategy autodiscovery complete. Found {len(_STRATEGY_CLASSES)} strategies: {list(_STRATEGY_CLASSES.keys())}")
    _DISCOVERED = True


def reload_discovery(force: bool = False) -> Dict[str, Any]:
    """Force a re-scan of the `app.strategies` package.

    By default autodiscover() is idempotent and runs once per process. Call
    `reload_discovery(force=True)` to clear previously discovered strategy
    classes and re-run the module import/inspection pass. Useful for testing
    or when strategies are written to disk at runtime.

    Returns a dict with reload results including any errors encountered.
    """
    global _DISCOVERED, _STRATEGY_CLASSES, _LOAD_ERRORS
    import logging
    logger = logging.getLogger(__name__)
    
    if not force:
        # no-op unless caller explicitly requests a reload
        logger.debug("reload_discovery called with force=False, skipping")
        return {"reloaded": False, "message": "Reload not forced"}
    
    # Clear state and re-run discovery
    before_count = len(_STRATEGY_CLASSES)
    logger.info(f"Reloading strategies. Current count: {before_count}")
    _DISCOVERED = False
    _STRATEGY_CLASSES = {}
    _LOAD_ERRORS = []
    autodiscover()
    after_count = len(_STRATEGY_CLASSES)
    
    result = {
        "reloaded": True,
        "before": before_count,
        "after": after_count,
        "errors": _LOAD_ERRORS.copy(),
        "strategies": list(_STRATEGY_CLASSES.keys())
    }
    
    logger.info(f"Reload complete. New count: {after_count}, Errors: {len(_LOAD_ERRORS)}")
    return result


def reload_single_file(filepath: str) -> Dict[str, Any]:
    """Reload a single strategy file.
    
    Args:
        filepath: Absolute or relative path to the strategy file to reload.
            Relative paths are resolved under the `dynamic_staging` directory.
        
    Returns:
        Dict with reload results for that file
    """
    import os
    import sys
    import importlib
    import importlib.util
    import logging
    logger = logging.getLogger(__name__)
    
    # Helper function to check if object is a Pydantic model class
    def _is_pydantic_model_class(pm: object) -> bool:
        try:
            # pydantic v2 BaseModel
            from pydantic import BaseModel as _BaseModel
            return isinstance(pm, type) and issubclass(pm, _BaseModel)
        except Exception:
            # Fallback: check for pydantic-style attributes
            return hasattr(pm, 'model_fields') or hasattr(pm, 'model_dump')
    
    # staging directory (where experimental strategies must live)
    staging_dir = os.path.join(os.path.dirname(__file__), "dynamic_staging")

    # Allow relative paths (relative to staging_dir). Normalize and secure.
    if not os.path.isabs(filepath):
        filepath = os.path.join(staging_dir, filepath)

    # Normalize path
    filepath = os.path.abspath(filepath)

    # Ensure the file is under the staging directory (prevent path traversal)
    try:
        common = os.path.commonpath([staging_dir, filepath])
    except Exception:
        return {"success": False, "error": f"Invalid file path: {filepath}"}
    if common != os.path.abspath(staging_dir):
        return {"success": False, "error": f"File not in dynamic_staging directory: {filepath}"}

    if not os.path.exists(filepath):
        return {"success": False, "error": f"File not found: {filepath}"}

    if not filepath.endswith('.py'):
        return {"success": False, "error": f"Not a Python file: {filepath}"}

    filename = os.path.basename(filepath)
    
    # Remove existing strategies from this file
    strategies_removed = []
    for template, strategy_class in list(_STRATEGY_CLASSES.items()):
        # Check if this strategy came from the file we're reloading
        # This is a bit hacky - we check the module file path
        if hasattr(strategy_class, '__module__'):
            module_name = strategy_class.__module__
            if module_name == f"app.strategies.dynamic_staging.{filename[:-3]}":
                del _STRATEGY_CLASSES[template]
                strategies_removed.append(template)
    
    # Remove module from sys.modules if it exists
    module_name = f"app.strategies.dynamic_staging.{filename[:-3]}"
    if module_name in sys.modules:
        del sys.modules[module_name]
    
    # Try to load the file
    errors = []
    strategies_added = []
    
    try:
        spec = importlib.util.spec_from_file_location(module_name, filepath)
        if spec and spec.loader:
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            
            # Inspect module members for Strategy subclasses
            for attr_name in dir(module):
                try:
                    attr = getattr(module, attr_name)
                except Exception as e:
                    error_msg = f"Failed to get attribute {attr_name} from {module_name}: {e}"
                    logger.warning(error_msg)
                    errors.append({"file": filename, "error": error_msg, "type": "attribute_error"})
                    continue
                if _is_strategy_class(attr):
                    tmpl = getattr(attr, "template", None)
                    params_model = getattr(attr, "params_model", None)
                    
                    if not tmpl or params_model is None or not _is_pydantic_model_class(params_model):
                        error_msg = f"Strategy {attr_name} in {filename} missing required attributes (template/params_model)"
                        logger.warning(error_msg)
                        errors.append({"file": filename, "strategy": attr_name, "error": error_msg, "type": "validation_error"})
                        continue
                    key = tmpl.strip().lower()
                    if key not in _STRATEGY_CLASSES:
                        _STRATEGY_CLASSES[key] = attr
                        strategies_added.append(key)
                        logger.info(f"Reloaded strategy: {key} from {filename}")
        else:
            errors.append({"file": filename, "error": "Could not create module spec", "type": "spec_error"})
    except Exception as e:
        error_msg = f"Failed to load strategy file {filename}: {e}"
        logger.warning(error_msg)
        errors.append({"file": filename, "error": error_msg, "type": "import_error"})
    
    return {
        "success": len(errors) == 0,
        "file": filename,
        "strategies_removed": strategies_removed,
        "strategies_added": strategies_added,
        "errors": errors
    }


def list_specs() -> List["StrategySpecOut"]:
    """Return list of strategy specs suitable for the API UI.

    The API expects a list of objects with known keys; define a TypedDict to
    make the shape explicit for static checkers and future refactors.
    """
    # function now returns List[StrategySpecOut]
    
    """Return list of strategy specs suitable for the API UI.

    Each entry mirrors the previous `list_specs()` shape: includes the
    Pydantic params model JSON schema when available and a minimal
    `requestTemplate` for the UI.
    """
    import logging
    logger = logging.getLogger(__name__)

    autodiscover()
    logger.info(f"Building specs for {len(_STRATEGY_CLASSES)} discovered strategies")

    out: List[StrategySpecOut] = []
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
            "paramsSchema": cast(Optional[ParamsSchemaTD], schema),
            "uiParamsSchema": cast(Optional[ParamsSchemaTD], ui_schema),
            "commonParamsSchema": cast(Optional[ParamsSchemaTD], common_schema),
            "strategyParamsSchema": cast(Optional[ParamsSchemaTD], strategy_schema),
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

    logger.info(f"Returning {len(out)} strategy specifications")
    return out
