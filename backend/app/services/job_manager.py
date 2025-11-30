from __future__ import annotations

import threading
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Callable, Dict, Optional

from app.services.job_store import DEFAULT_KEEP_LAST_JOB_EVENTS, job_store


class JobState(str, Enum):
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class JobRecord:
    """Internal job representation tracking metadata and result."""

    __slots__ = (
        "id",
        "kind",
        "payload",
        "status",
        "created_at",
        "started_at",
        "finished_at",
        "result",
        "error",
        "_future",
    )

    def __init__(self, kind: str, payload: Optional[dict[str, Any]] = None):
        self.id = uuid.uuid4().hex
        self.kind = kind
        self.payload = payload or {}
        self.status: JobState = JobState.PENDING
        now = datetime.now(timezone.utc)
        self.created_at = now
        self.started_at: datetime | None = None
        self.finished_at: datetime | None = None
        self.result: Any = None
        self.error: str | None = None
        self._future: Future[Any] | None = None

    def attach_future(self, future: Future[Any]) -> None:
        self._future = future


class JobManager:
    """In-memory job executor backed by a thread pool with persistent metadata."""

    def __init__(self, max_workers: int = 4):
        self._executor = ThreadPoolExecutor(max_workers=max_workers)
        self._jobs: Dict[str, JobRecord] = {}
        self._lock = threading.Lock()

    def submit(
        self,
        kind: str,
        func: Callable[[], Any],
        payload: Optional[dict[str, Any]] = None,
    ) -> JobRecord:
        job = JobRecord(kind=kind, payload=payload)
        with self._lock:
            self._jobs[job.id] = job

        job_store.create_job(
            job_id=job.id,
            kind=job.kind,
            status=job.status.value,
            payload=job.payload,
            created_at=job.created_at,
        )
        job_store.append_event(
            job.id,
            "job.created",
            {"status": job.status.value, "payload": job.payload},
        )

        def runner() -> Any:
            job.started_at = datetime.now(timezone.utc)
            job.status = JobState.RUNNING
            job_store.update_job(
                job.id,
                status=job.status.value,
                started_at=job.started_at,
            )
            job_store.append_event(
                job.id,
                "job.started",
                {"status": job.status.value},
            )

            try:
                result = func()
            except Exception as exc:  # pragma: no cover - exercised via tests
                job.error = str(exc)
                job.status = JobState.FAILED
                job.finished_at = datetime.now(timezone.utc)
                # Append event BEFORE updating job (which triggers auto-cleanup)
                job_store.append_event(
                    job.id,
                    "job.failed",
                    {"status": job.status.value, "error": job.error},
                )
                job_store.update_job(
                    job.id,
                    status=job.status.value,
                    finished_at=job.finished_at,
                    error=job.error,
                    keep_last_n_events=DEFAULT_KEEP_LAST_JOB_EVENTS,
                )
                raise
            else:
                job.result = result
                job.status = JobState.COMPLETED
                job.finished_at = datetime.now(timezone.utc)
                # Append event BEFORE updating job (which triggers auto-cleanup)
                job_store.append_event(
                    job.id,
                    "job.completed",
                    {"status": job.status.value},
                )
                job_store.update_job(
                    job.id,
                    status=job.status.value,
                    finished_at=job.finished_at,
                    result=job.result,
                    keep_last_n_events=DEFAULT_KEEP_LAST_JOB_EVENTS,
                )
                return result

        future = self._executor.submit(runner)
        job.attach_future(future)
        return job

    def get(self, job_id: str) -> Optional[JobRecord]:
        with self._lock:
            return self._jobs.get(job_id)

    def list(self, kind: Optional[str] = None) -> list[JobRecord]:
        with self._lock:
            values = list(self._jobs.values())
        if kind is None:
            return values
        return [j for j in values if j.kind == kind]

    def cancel(self, job_id: str) -> bool:
        job = self.get(job_id)
        if not job or job._future is None:
            return False
        cancelled = job._future.cancel()
        if cancelled:
            job.status = JobState.CANCELLED
            job.error = job.error or "Cancelled"
            job.finished_at = datetime.now(timezone.utc)
            # Append event BEFORE updating job (which triggers auto-cleanup)
            job_store.append_event(
                job.id,
                "job.cancelled",
                {"status": job.status.value, "error": job.error},
            )
            job_store.update_job(
                job.id,
                status=job.status.value,
                finished_at=job.finished_at,
                error=job.error,
            )
        return cancelled

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False)


# Shared singleton manager for application usage
job_manager = JobManager()
