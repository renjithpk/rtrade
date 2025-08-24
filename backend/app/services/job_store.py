from __future__ import annotations

import json
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.core.config import BASE_DIR

DEFAULT_DB_PATH = BASE_DIR / "data" / "jobs.sqlite"
DEFAULT_KEEP_LAST_JOB_EVENTS = 100


def _ensure_dir(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _to_jsonable(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, datetime):
        return value.astimezone(timezone.utc).isoformat()
    if isinstance(value, dict):
        return {k: _to_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_to_jsonable(v) for v in value]
    if hasattr(value, "model_dump"):
        try:
            return value.model_dump(mode="json")  # type: ignore[attr-defined]
        except Exception:
            return value.model_dump()  # type: ignore[attr-defined]
    return str(value)


def _json_dumps(value: Any) -> str | None:
    if value is None:
        return None
    return json.dumps(_to_jsonable(value), separators=(",", ":"))


def _json_loads(value: str | None) -> Any:
    if value is None:
        return None
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return value


class JobStore:
    def __init__(self, db_path: Path | None = None) -> None:
        self._db_path = db_path or DEFAULT_DB_PATH
        _ensure_dir(self._db_path)
        self._conn = sqlite3.connect(self._db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        self._setup()

    def _setup(self) -> None:
        with self._conn:
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    status TEXT NOT NULL,
                    payload TEXT,
                    created_at TEXT NOT NULL,
                    started_at TEXT,
                    finished_at TEXT,
                    result TEXT,
                    error TEXT
                )
                """
            )
            self._conn.execute(
                """
                CREATE TABLE IF NOT EXISTS job_events (
                    job_id TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    ts TEXT NOT NULL,
                    type TEXT NOT NULL,
                    data TEXT,
                    PRIMARY KEY (job_id, seq),
                    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
                )
                """
            )

    def create_job(
        self,
        *,
        job_id: str,
        kind: str,
        status: str,
        payload: dict[str, Any] | None,
        created_at: datetime,
    ) -> None:
        with self._lock, self._conn:
            self._conn.execute(
                """
                INSERT OR REPLACE INTO jobs
                (id, kind, status, payload, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (
                    job_id,
                    kind,
                    status,
                    _json_dumps(payload),
                    created_at.astimezone(timezone.utc).isoformat(),
                ),
            )

    def update_job(
        self,
        job_id: str,
        *,
        status: str,
        started_at: datetime | None = None,
        finished_at: datetime | None = None,
        result: Any = None,
        error: str | None = None,
        cleanup_events: bool = True,
        cleanup_delay_seconds: float = 2.0,
    keep_last_n_events: int = DEFAULT_KEEP_LAST_JOB_EVENTS,
    ) -> None:
        fields: list[str] = ["status = ?"]
        params: list[Any] = [status]
        if started_at is not None:
            fields.append("started_at = ?")
            params.append(started_at.astimezone(timezone.utc).isoformat())
        if finished_at is not None:
            fields.append("finished_at = ?")
            params.append(finished_at.astimezone(timezone.utc).isoformat())
        if result is not None:
            fields.append("result = ?")
            params.append(_json_dumps(result))
        if error is not None:
            fields.append("error = ?")
            params.append(error)
        params.append(job_id)
        set_clause = ", ".join(fields)
        with self._lock, self._conn:
            self._conn.execute(
                f"UPDATE jobs SET {set_clause} WHERE id = ?",
                tuple(params),
            )
            
            # Auto-cleanup events when job completes or fails
            if cleanup_events and status in ("completed", "failed"):
                import logging
                import time
                import threading
                logger = logging.getLogger(__name__)
                
                if cleanup_delay_seconds > 0:
                    # Schedule cleanup in background thread to not block
                    def delayed_cleanup():
                        time.sleep(cleanup_delay_seconds)
                        with self._lock, self._conn:
                            if keep_last_n_events > 0:
                                # Keep last N events, delete older ones
                                deleted_count = self._conn.execute(
                                    """
                                    DELETE FROM job_events 
                                    WHERE job_id = ? 
                                    AND seq NOT IN (
                                        SELECT seq FROM job_events 
                                        WHERE job_id = ? 
                                        ORDER BY seq DESC 
                                        LIMIT ?
                                    )
                                    """,
                                    (job_id, job_id, keep_last_n_events)
                                ).rowcount
                                if deleted_count > 0:
                                    logger.debug(f"Cleaned up {deleted_count} old events for {status} job {job_id}, kept last {keep_last_n_events}")
                            else:
                                # Delete all events
                                deleted_count = self._conn.execute(
                                    "DELETE FROM job_events WHERE job_id = ?",
                                    (job_id,)
                                ).rowcount
                                if deleted_count > 0:
                                    logger.debug(f"Cleaned up all {deleted_count} events for {status} job {job_id}")
                    
                    cleanup_thread = threading.Thread(target=delayed_cleanup, daemon=True)
                    cleanup_thread.start()
                else:
                    # Immediate cleanup (for testing or special cases)
                    if keep_last_n_events > 0:
                        deleted_count = self._conn.execute(
                            """
                            DELETE FROM job_events 
                            WHERE job_id = ? 
                            AND seq NOT IN (
                                SELECT seq FROM job_events 
                                WHERE job_id = ? 
                                ORDER BY seq DESC 
                                LIMIT ?
                            )
                            """,
                            (job_id, job_id, keep_last_n_events)
                        ).rowcount
                        if deleted_count > 0:
                            logger.debug(f"Cleaned up {deleted_count} old events for {status} job {job_id}, kept last {keep_last_n_events}")
                    else:
                        deleted_count = self._conn.execute(
                            "DELETE FROM job_events WHERE job_id = ?",
                            (job_id,)
                        ).rowcount
                        if deleted_count > 0:
                            logger.debug(f"Cleaned up all {deleted_count} events for {status} job {job_id}")

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if row is None:
            return None
        return self._row_to_job(row)

    def list_jobs(self, kind: str | None = None) -> list[dict[str, Any]]:
        query = "SELECT * FROM jobs"
        params: tuple[Any, ...] = ()
        if kind:
            query += " WHERE kind = ?"
            params = (kind,)
        query += " ORDER BY created_at DESC"
        with self._lock:
            rows = self._conn.execute(query, params).fetchall()
        return [self._row_to_job(row) for row in rows]

    def delete_job(self, job_id: str) -> bool:
        """Delete a job and its associated events. Returns True if job was deleted, False if not found."""
        with self._lock, self._conn:
            cursor = self._conn.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
            return cursor.rowcount > 0

    def reset(self) -> None:
        with self._lock, self._conn:
            self._conn.execute("DELETE FROM job_events")
            self._conn.execute("DELETE FROM jobs")

    def append_event(self, job_id: str, event_type: str, data: Any | None = None) -> dict[str, Any]:
        ts = _utc_now_iso()
        payload = _json_dumps(data)
        with self._lock, self._conn:
            next_seq = self._conn.execute(
                "SELECT COALESCE(MAX(seq) + 1, 1) FROM job_events WHERE job_id = ?",
                (job_id,),
            ).fetchone()[0]
            cursor = self._conn.execute(
                """
                INSERT INTO job_events (job_id, seq, ts, type, data)
                VALUES (?, ?, ?, ?, ?)
                """,
                (job_id, next_seq, ts, event_type, payload),
            )
            event_id = cursor.lastrowid
        
        return {
            "jobId": job_id,
            "seq": next_seq,
            "ts": ts,
            "type": event_type,
            "data": _json_loads(payload),
            "eventId": event_id,
        }

    def list_events(
        self,
        job_id: str,
        *,
        since: int | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        query = "SELECT job_id, seq, ts, type, data FROM job_events WHERE job_id = ?"
        params: list[Any] = [job_id]
        if since is not None:
            query += " AND seq > ?"
            params.append(since)
        query += " ORDER BY seq ASC LIMIT ?"
        params.append(limit)
        with self._lock:
            rows = self._conn.execute(query, tuple(params)).fetchall()
        events: list[dict[str, Any]] = []
        for row in rows:
            events.append(
                {
                    "jobId": row["job_id"],
                    "seq": row["seq"],
                    "ts": row["ts"],
                    "type": row["type"],
                    "data": _json_loads(row["data"]),
                }
            )
        return events

    def list_all_events(
        self,
        *,
        since_id: int | None = None,
        limit: int = 100,
    ) -> list[dict[str, Any]]:
        query = "SELECT rowid AS event_id, job_id, seq, ts, type, data FROM job_events"
        params: list[Any] = []
        if since_id is not None:
            query += " WHERE rowid > ?"
            params.append(since_id)
        query += " ORDER BY rowid ASC LIMIT ?"
        params.append(limit)
        with self._lock:
            rows = self._conn.execute(query, tuple(params)).fetchall()
        events: list[dict[str, Any]] = []
        for row in rows:
            events.append(
                {
                    "eventId": row["event_id"],
                    "jobId": row["job_id"],
                    "seq": row["seq"],
                    "ts": row["ts"],
                    "type": row["type"],
                    "data": _json_loads(row["data"]),
                }
            )
        return events

    def _row_to_job(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "id": row["id"],
            "kind": row["kind"],
            "status": row["status"],
            "payload": _json_loads(row["payload"]),
            "createdAt": row["created_at"],
            "startedAt": row["started_at"],
            "finishedAt": row["finished_at"],
            "result": _json_loads(row["result"]),
            "error": row["error"],
        }


job_store = JobStore()