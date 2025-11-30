from __future__ import annotations

from typing import Any

from app.services.job_store import job_store


def list_jobs(kind: str | None = None) -> list[dict[str, Any]]:
    return job_store.list_jobs(kind=kind)


def get_job(job_id: str) -> dict[str, Any]:
    job = job_store.get_job(job_id)
    if job is None:
        raise KeyError(f"Unknown job_id: {job_id}")
    return job


def list_events(job_id: str, since: int | None = None, limit: int = 100) -> list[dict[str, Any]]:
    if job_store.get_job(job_id) is None:
        raise KeyError(f"Unknown job_id: {job_id}")
    return job_store.list_events(job_id, since=since, limit=limit)


def list_all_events(since_id: int | None = None, limit: int = 100) -> list[dict[str, Any]]:
    return job_store.list_all_events(since_id=since_id, limit=limit)


def delete_job(job_id: str) -> bool:
    """Delete a job and its associated events. Returns True if job was deleted, False if not found."""
    return job_store.delete_job(job_id)
