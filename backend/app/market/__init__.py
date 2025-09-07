"""app.market package - hosts market adapters, providers and loaders."""

# Make subpackages available as attributes so imports like
# `from app.market import providers` continue to work.
from . import providers  # type: ignore
from . import loaders  # type: ignore

__all__ = ["providers", "loaders"]
