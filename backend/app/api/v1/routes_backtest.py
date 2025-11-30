import asyncio
import json
import logging
from datetime import datetime
from typing import Any, AsyncGenerator

from fastapi import APIRouter, Depends, Query, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from app.schemas.backtest import (
    BacktestRequest,
    BacktestResultOut,
    BatchBacktestRequest,
    BatchBacktestResponse,
    BacktestJobStatus,
    SweepJobStatus,
)
from app.services.backtest import BacktestService, BacktestJobService, BacktestSweepJobService
from app.api.deps import get_backtest_service, get_backtest_job_service, get_backtest_sweep_job_service
from app.services import jobs as job_service
from app.strategies.registry import autodiscover, list_specs, reload_discovery, reload_single_file
from app.core.shutdown import shutdown_event

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/backtest", tags=["backtest"])

# Track active SSE connections for monitoring
active_sweep_connections: dict[str, dict[str, Any]] = {}


def _format_sse(event: str | None, payload: Any, *, event_id: str | None = None) -> str:
    if hasattr(payload, "model_dump"):
        data = payload.model_dump(mode="json")
    else:
        data = payload
    if isinstance(data, str):
        body = data
    else:
        body = json.dumps(data, separators=(",", ":"))
    parts: list[str] = []
    if event_id:
        parts.append(f"id: {event_id}")
    if event:
        parts.append(f"event: {event}")
    parts.append(f"data: {body}")
    parts.append("")  # This adds one newline
    parts.append("")  # Add another empty string for the second newline
    return "\n".join(parts)

@router.get("/strategies")
def list_strategies(view: str | None = Query(default=None, description="Set to 'full' to include schemas")):
    import logging
    logger = logging.getLogger(__name__)

    logger.info("API call to /strategies with view=%s", view)
    autodiscover()
    specs = list_specs()
    logger.info("Returning %d strategies", len(specs))

    if (view or "").lower() == "full":
        return {"strategies": specs}
    minimal = [{
        "name": s.get("name"),
        "description": s.get("description"),
        "requestTemplate": s.get("requestTemplate"),
    } for s in specs]
    return {"strategies": minimal}

@router.get("/strategies/templates")
def list_strategy_templates(view: str | None = Query(default=None, description="Set to 'full' to include schema metadata")):
    """Return strategy request templates. Use view=full for enriched param metadata."""
    autodiscover()
    specs = list_specs()

    # Legacy/minimal format (backward compatible)
    if (view or "").lower() != "full":
        return {"templates": [s.get("requestTemplate") for s in specs]}

    # Enriched format includes per-parameter metadata
    templates = []
    for s in specs:
        tmpl = (s.get("requestTemplate") or {}).copy()
        ui_schema = s.get("uiParamsSchema") or {}
        props: dict = (ui_schema.get("properties") or {})
        required: list[str] = (ui_schema.get("required") or [])

        params: dict = tmpl.get("params") or {}
        meta: dict[str, dict] = {}
        for k in (tmpl.get("paramOrder") or list(params.keys())):
            if k in props and isinstance(props[k], dict):
                m = props[k].copy()
                m["required"] = k in required
                meta[k] = m

        tmpl["paramsMeta"] = meta
        templates.append(tmpl)

    return {"templates": templates}


@router.post("/strategies/reload")
def reload_strategies(force: bool = Query(default=False, description="Force reload even if already discovered")):
    """Reload strategy discovery to pick up new or modified strategy files.
    
    Call with force=true to clear the registry and re-scan app.strategies.
    Useful after creating or editing strategy files at runtime.
    
    Returns detailed information about the reload operation including any errors.
    """
    try:
        result = reload_discovery(force=force)
        return result
    except Exception as exc:
        logger.exception("Failed to reload strategies")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Strategy reload failed: {str(exc)}"
        ) from exc


@router.post("/strategies/reload-file")
def reload_strategy_file(filepath: str = Query(..., description="Absolute path to the strategy file to reload")):
    """Reload a single strategy file.
    
    This allows you to reload just one strategy file without affecting others.
    Useful during development when working on a specific strategy.
    
    Args:
        filepath: Absolute path to the strategy file (must be in dynamic_staging directory)
    """
    try:
        result = reload_single_file(filepath)
        return result
    except Exception as exc:
        logger.exception("Failed to reload strategy file")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Strategy file reload failed: {str(exc)}"
        ) from exc


@router.post("", response_model=BacktestJobStatus, status_code=status.HTTP_202_ACCEPTED)
def run_backtest_job(
    req: BacktestRequest,
    svc: BacktestJobService = Depends(get_backtest_job_service),
):
    return svc.submit(req)


@router.post("/sync", response_model=BacktestResultOut)
def run_backtest_sync(
    req: BacktestRequest,
    create_job: bool = Query(False, description="If true, create a job record for UI visibility"),
    svc: BacktestService = Depends(get_backtest_service),
    job_svc: BacktestJobService = Depends(get_backtest_job_service),
):
    if create_job:
        job_status = job_svc.submit(req)
        job_id = job_status.jobId
        import time
        while True:
            current_status = job_svc.get(job_id)
            if current_status.status == "completed":
                return current_status.result
            elif current_status.status == "failed":
                raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=current_status.error or "Job failed")
            time.sleep(0.1)  # Poll every 100ms
    else:
        return svc.run_generic(req)


@router.get("/jobs/{job_id}", response_model=BacktestJobStatus)
def get_backtest_job(
    job_id: str,
    svc: BacktestJobService = Depends(get_backtest_job_service),
):
    try:
        return svc.get(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/sweeps_sync", response_model=BatchBacktestResponse)
def run_batch_backtest(req: BatchBacktestRequest, svc: BacktestService = Depends(get_backtest_service)):
    """Run a parameter sweep synchronously and return the ranked summary (and optional details).

    This endpoint is the synchronous variant for parameter sweeps and is named
    `/sweeps_sync` to mirror the async `/sweeps` job endpoints.
    """
    return svc.run_batch(req)


@router.post(
    "/sweeps",
    response_model=SweepJobStatus,
    status_code=status.HTTP_202_ACCEPTED,
    openapi_extra={
        "requestBody": {
            "content": {
                "application/json": {
                    "example": {
                        "template": "sma-crossover",
                        "params": {
                            "fast": {"kind": "range", "start": 5, "stop": 10, "step": 1},
                            "slow": {"kind": "list", "values": [20, 30]},
                            "tag": {"kind": "value", "value": "A"}
                        },
                        "defaults": {"commission_bps": 5}
                    }
                }
            }
        }
    },
)
def run_backtest_sweep_job(
    req: BatchBacktestRequest,
    svc: BacktestSweepJobService = Depends(get_backtest_sweep_job_service),
):
    return svc.submit(req)


@router.get("/sweeps/{job_id}", response_model=SweepJobStatus)
def get_backtest_sweep_job(
    job_id: str,
    svc: BacktestSweepJobService = Depends(get_backtest_sweep_job_service),
):
    try:
        return svc.get(job_id)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get(
    "/sweeps/{job_id}/stream",
    response_class=StreamingResponse,
    responses={
        200: {
            "description": "Server-sent events stream for a sweep job.",
            "content": {"text/event-stream": {"schema": {"type": "string", "title": "SSEStreamFrame"}}},
        }
    },
)
async def stream_sweep_events(job_id: str, request: Request) -> StreamingResponse:
    client_id = str(id(request))
    logger.info(f"[SSE {client_id}] Client connected to /sweeps/{job_id}/stream")
    
    try:
        job_service.get_job(job_id)
    except KeyError as exc:
        logger.warning(f"[SSE {client_id}] Job {job_id} not found")
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    header_value = request.headers.get("last-event-id")
    try:
        last_seq = int(header_value) if header_value else None
    except ValueError:
        last_seq = None

    # Register connection
    active_sweep_connections[client_id] = {
        "endpoint": f"/sweeps/{job_id}/stream",
        "job_id": job_id,
        "connected_at": datetime.utcnow().isoformat(),
        "last_seq": last_seq,
    }
    logger.info(f"[SSE {client_id}] Registered for job {job_id}. Total connections: {len(active_sweep_connections)}")

    async def event_generator() -> AsyncGenerator[str, None]:
        nonlocal last_seq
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
                
                events = job_service.list_events(job_id, since=last_seq, limit=100)
                if events:
                    for ev in events:
                        # Check disconnection before sending each event
                        if await request.is_disconnected():
                            logger.info(f"[SSE {client_id}] Client disconnected during event send. Sent {event_count} events")
                            break
                            
                        last_seq = ev["seq"]
                        event_count += 1
                        yield _format_sse(
                            ev["type"],
                            {
                                "jobId": ev["jobId"],
                                "seq": ev["seq"],
                                "ts": ev["ts"],
                                "data": ev["data"],
                            },
                            event_id=str(ev["seq"]),
                        )
                        logger.debug(f"[SSE {client_id}] Sent event {event_count}: {ev['type']}")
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
            active_sweep_connections.pop(client_id, None)
            logger.info(f"[SSE {client_id}] Cleanup complete. Total connections: {len(active_sweep_connections)}")

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",  # Critical for nginx/proxy
        },
    )
