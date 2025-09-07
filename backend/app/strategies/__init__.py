"""Compatibility shim for legacy import path `app.strategies`.

This module re-exports the new `app.strategy` package API to avoid
breaking existing imports while we migrate.
"""

from .registry import resolve, list_names, list_specs, autodiscover  # re-export local registry

__all__ = ["resolve", "list_names", "list_specs", "autodiscover"]
