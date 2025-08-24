from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.schemas.backtest import BacktestResultOut, BatchBacktestResponse, JobStatus
from app.schemas.buckets import BucketEvaluationResult


class JobSummary(BaseModel):
    id: str = Field(..., description="Job identifier")
    kind: str
    status: JobStatus
    payload: dict[str, Any] | None = None
    createdAt: datetime
    startedAt: datetime | None = None
    finishedAt: datetime | None = None
    result: BacktestResultOut | BatchBacktestResponse | BucketEvaluationResult | None = None
    error: str | None = None


class JobEvent(BaseModel):
    jobId: str
    seq: int
    ts: datetime
    type: str
    data: dict[str, Any] | None = None
