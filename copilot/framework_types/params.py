"""Type stub for strategy parameter schemas."""
try:
    from pydantic import BaseModel
except Exception:  # pragma: no cover - fallback for editors without pydantic
    BaseModel = object  # type: ignore

    def Field(default=None, **kwargs):  # minimal Field fallback
        return default


class StrategyCommonParams:
    model_config = {"extra": "forbid"}

    # Minimal stub for IDEs: use a plain float default to avoid pydantic dependency
    commission_bps: float = 0.0
