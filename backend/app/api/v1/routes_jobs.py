from __future__ import annotations

import asyncio
import json
import logging
from datetime import datetime
from typing import Any, AsyncGenerator

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from app.schemas.buckets import BucketEvaluationResult
from app.schemas.backtest import BacktestResultOut, BatchBacktestResponse
from app.schemas.jobs import JobEvent, JobSummary
from app.services import jobs as job_service
from app.core.shutdown import shutdown_event

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/jobs", tags=["jobs"])

# Track active SSE connections for monitoring
active_sse_connections: dict[str, dict[str, Any]] = {}

SSE_EXAMPLE_FRAME = (
    "id: 42\n"
    "event: job.updated\n"
    "data: {\"jobId\":\"abc123\",\"seq\":7,\"ts\":\"2024-01-01T00:00:00+00:00\",\"data\":{}}\n\n"
)


def _parse_datetime(value: str | None) -> datetime | None:
    if value is None:
        return None
    return datetime.fromisoformat(value)


def _to_summary(raw: dict[str, Any]) -> JobSummary:
    created_at = _parse_datetime(raw.get("createdAt"))
    if created_at is None:
        raise ValueError("Job is missing createdAt timestamp")
    result_raw = raw.get("result")
    result_parsed = None
    if result_raw is not None:
        try:
            if raw.get("kind") == "backtest":
                result_parsed = BacktestResultOut.model_validate(result_raw)
            elif raw.get("kind") == "backtest-sweep":
                result_parsed = BatchBacktestResponse.model_validate(result_raw)
            elif raw.get("kind") == "bucket-evaluation":
                result_parsed = BucketEvaluationResult.model_validate(result_raw)
            else:
                result_parsed = result_raw
        except Exception:  # pragma: no cover - fallback if payload is malformed
            result_parsed = result_raw
    return JobSummary(
        id=raw["id"],
        kind=raw["kind"],
        status=raw["status"],
        payload=raw.get("payload"),
        createdAt=created_at,
        startedAt=_parse_datetime(raw.get("startedAt")),
        finishedAt=_parse_datetime(raw.get("finishedAt")),
        result=result_parsed,
        error=raw.get("error"),
    )


def _to_event(raw: dict[str, Any]) -> JobEvent:
    ts = _parse_datetime(raw.get("ts"))
    if ts is None:
        raise ValueError("Job event is missing timestamp")
    return JobEvent(
        jobId=raw["jobId"],
        seq=raw["seq"],
        ts=ts,
        type=raw["type"],
        data=raw.get("data"),
    )


def _format_sse(event: str | None, payload: Any, *, event_id: str | None = None) -> str:
    data = payload.model_dump(mode="json") if hasattr(payload, "model_dump") else payload
    if isinstance(data, str):
        body = data
    else:
        body = json.dumps(data, separators=(",", ":"))
    parts = []
    if event_id:
        parts.append(f"id: {event_id}")
    if event:
        parts.append(f"event: {event}")
    parts.append(f"data: {body}")
    parts.append("")  # This adds one newline
    parts.append("")  # Add another empty string for the second newline
    return "\n".join(parts)


@router.get(
    "/stream",
    response_class=StreamingResponse,
    responses={
        200: {
            "description": "Server-sent events stream of job activity.",
            "content": {
                "text/event-stream": {
                    "schema": {"type": "string", "title": "SSEStreamFrame"},
                    "example": SSE_EXAMPLE_FRAME,
                }
            },
        }
    },
)
async def stream_jobs(request: Request) -> StreamingResponse:
    client_id = str(id(request))
    logger.info(f"[SSE {client_id}] Client connected to /jobs/stream")
    
    header_value = request.headers.get("last-event-id")
    try:
        last_event_id = int(header_value) if header_value else None
    except ValueError:
        last_event_id = None

    # Register connection
    active_sse_connections[client_id] = {
        "endpoint": "/jobs/stream",
        "connected_at": datetime.utcnow().isoformat(),
        "last_event_id": last_event_id,
    }
    logger.info(f"[SSE {client_id}] Registered. Total connections: {len(active_sse_connections)}")

    async def event_generator() -> AsyncGenerator[str, None]:
        nonlocal last_event_id
        event_count = 0
        
        try:
            while True:
                # Check for shutdown
                if shutdown_event.is_set():
                    logger.info(f"[SSE {client_id}] Server shutting down. Sent {event_count} events")
                    yield "event: close\ndata: server shutting down\n\n"
                    break
                # CRITICAL: Check disconnection BEFORE processing events
                # CRITICAL: Check disconnection BEFORE processing events
                if await request.is_disconnected():
                    logger.info(f"[SSE {client_id}] Client disconnected (normal). Sent {event_count} events")
                    break
                
                events = job_service.list_all_events(since_id=last_event_id, limit=100)
                if events:
                    for raw in events:
                        # Check disconnection before sending each event
                        if await request.is_disconnected():
                            logger.info(f"[SSE {client_id}] Client disconnected during event send. Sent {event_count} events")
                            break
                            
                        last_event_id = raw["eventId"]
                        event_count += 1
                        yield _format_sse(
                            raw["type"],
                            {
                                "jobId": raw["jobId"],
                                "seq": raw["seq"],
                                "ts": raw["ts"],
                                "data": raw["data"],
                            },
                            event_id=str(raw["eventId"]),
                        )
                else:
                    # No events, sleep before checking again, but allow immediate wake on shutdown
                    sleep_task = asyncio.create_task(asyncio.sleep(0.5))
                    shutdown_task = asyncio.create_task(shutdown_event.wait())
                    done, pending = await asyncio.wait(
                        [sleep_task, shutdown_task], return_when=asyncio.FIRST_COMPLETED
                    )
                    for task in pending:
                        task.cancel()
                    if shutdown_task in done:
                        logger.info(f"[SSE {client_id}] Shutdown detected during sleep. Sent {event_count} events")
                        break
                    
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError) as e:
            # Normal disconnection - client closed connection
            logger.debug(f"[SSE {client_id}] Client connection closed: {type(e).__name__}. Sent {event_count} events")
            
        except asyncio.CancelledError:
            # Task cancellation - re-raise to propagate
            logger.info(f"[SSE {client_id}] Task cancelled. Sent {event_count} events")
            raise
            
        except Exception as e:
            # Unexpected error
            logger.error(f"[SSE {client_id}] Unexpected error: {e}. Sent {event_count} events", exc_info=True)
            raise
            
        finally:
            # Always cleanup connection from registry
            active_sse_connections.pop(client_id, None)
            logger.info(f"[SSE {client_id}] Cleanup complete. Total connections: {len(active_sse_connections)}")

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # Critical for nginx/proxy
        },
    )


@router.get("/stream/stats")
def get_stream_stats() -> dict[str, Any]:
    """Get statistics about active SSE connections for monitoring."""
    return {
        "active_connections": len(active_sse_connections),
        "connections": [
            {
                "client_id": client_id,
                "endpoint": info["endpoint"],
                "connected_at": info["connected_at"],
                "last_event_id": info.get("last_event_id"),
            }
            for client_id, info in active_sse_connections.items()
        ],
    }


@router.get("", response_model=list[JobSummary])
def list_jobs(kind: str | None = Query(default=None)) -> list[JobSummary]:
    return [_to_summary(job) for job in job_service.list_jobs(kind=kind)]


@router.get("/{job_id}", response_model=JobSummary)
def get_job(job_id: str) -> JobSummary:
    try:
        job = job_service.get_job(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return _to_summary(job)


@router.get("/{job_id}/events", response_model=list[JobEvent])
def list_job_events(
    job_id: str,
    since: int | None = Query(default=None, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
) -> list[JobEvent]:
    try:
        events = job_service.list_events(job_id, since=since, limit=limit)
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return [_to_event(ev) for ev in events]


@router.delete("/{job_id}", status_code=204, response_model=None)
def delete_job(job_id: str) -> None:
    deleted = job_service.delete_job(job_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Job {job_id} not found")
