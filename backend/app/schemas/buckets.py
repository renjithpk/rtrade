from __future__ import annotations

from datetime import datetime
from typing import Any, Annotated

from pydantic import BaseModel, Field, field_validator

from app.schemas.backtest import (
    EquityPoint,
    JobStatus,
    Metrics,
    PositionSizing,
    Trade,
)
from app.schemas.market import Adjust, Interval


class BucketStrategySpec(BaseModel):
    template: str
    params: dict[str, Any] = Field(default_factory=dict)


class BucketAllocationConfig(BaseModel):
    method: str = Field(
        default="equal_weight",
        pattern=r"^[a-z0-9_\-]+$",
        description="Allocation method identifier (e.g., equal_weight, custom)",
    )
    topN: int | None = Field(default=3, ge=1, description="Number of top-ranked symbols to keep")
    weights: dict[str, float] | None = Field(
        default=None,
        description="Optional explicit weights per symbol when method=custom",
    )

    @field_validator("weights")
    @classmethod
    def validate_weights(cls, value: dict[str, float] | None, info):
        method = info.data.get("method", "equal_weight")
        if method == "custom" and not value:
            raise ValueError("weights must be provided when method is 'custom'")
        return value


class BucketBase(BaseModel):
    name: str = Field(..., min_length=1)
    symbols: list[str] = Field(default_factory=list, description="List of symbols in the bucket")
    strategy: BucketStrategySpec | None = Field(
        default=None, description="Optional strategy template used during evaluation"
    )
    allocation: BucketAllocationConfig = Field(default_factory=BucketAllocationConfig)
    notes: str | None = None

    @field_validator("symbols")
    @classmethod
    def validate_symbols(cls, symbols: list[str]) -> list[str]:
        deduped: list[str] = []
        seen: set[str] = set()
        for sym in symbols:
            normalized = sym.strip()
            if not normalized:
                continue
            key = normalized.upper()
            if key not in seen:
                seen.add(key)
                deduped.append(normalized)
        return deduped


class BucketCreate(BucketBase):
    id: str = Field(..., min_length=1, pattern=r"^[A-Za-z0-9_\-]+$")


class BucketUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1)
    symbols: list[str] | None = None
    strategy: BucketStrategySpec | None = None
    allocation: BucketAllocationConfig | None = None
    notes: str | None = None

    @field_validator("symbols")
    @classmethod
    def validate_symbols(cls, symbols: list[str] | None) -> list[str] | None:
        if symbols is None:
            return None
        deduped: list[str] = []
        seen: set[str] = set()
        for sym in symbols:
            normalized = sym.strip()
            if not normalized:
                continue
            key = normalized.upper()
            if key not in seen:
                seen.add(key)
                deduped.append(normalized)
        return deduped


class Bucket(BucketBase):
    id: str
    createdAt: datetime
    updatedAt: datetime

    @classmethod
    def from_store(cls, payload: dict[str, Any]) -> "Bucket":
        return cls(**payload)

    def to_store(self) -> dict[str, Any]:
        return self.model_dump(mode="json")


InitialCapitalField = Annotated[float, Field(default=100000, ge=0)]


class BucketEvaluationRequest(BaseModel):
    startDate: datetime | None = None
    endDate: datetime | None = None
    interval: Interval = Interval.d1
    adjust: Adjust = Adjust.split
    initialCapital: InitialCapitalField
    positionSizing: PositionSizing | None = None
    includeDetails: bool = False
    topN: int | None = Field(default=None, ge=1)
    response_tz: str | None = "Asia/Kolkata"
    strategyOverride: BucketStrategySpec | None = None


class BucketSymbolEvaluation(BaseModel):
    symbol: str
    metrics: Metrics | None = None
    trades: list[Trade] | None = None
    equitySeries: list[EquityPoint] | None = None
    errors: list[str] | None = None


class BucketEvaluationSummaryEntry(BaseModel):
    rank: int
    symbol: str
    metrics: Metrics | None = None


class BucketEvaluationResult(BaseModel):
    bucketId: str
    totalSymbols: int
    completed: int
    summary: list[BucketEvaluationSummaryEntry]
    results: list[BucketSymbolEvaluation] | None = None
    requestedTopN: int | None = None
    includeDetails: bool = False
    allocation: list[BucketAllocationDecision] | None = None


class BucketEvaluationJobStatus(BaseModel):
    jobId: str
    status: JobStatus
    createdAt: datetime
    startedAt: datetime | None = None
    finishedAt: datetime | None = None
    result: BucketEvaluationResult | None = None
    error: str | None = None


class BucketProgressEvent(BaseModel):
    completed: int
    total: int
    currentSymbol: str | None = None


class BucketSymbolCompletedEvent(BaseModel):
    completed: int
    total: int
    symbol: str
    metrics: Metrics | None = None
    errors: list[str] | None = None


class BucketSummaryEvent(BaseModel):
    completed: int
    total: int
    summary: list[BucketEvaluationSummaryEntry]


class BucketAllocationDecision(BaseModel):
    symbol: str
    weight: float
    metrics: Metrics | None = None


class BucketRecommendation(BaseModel):
    bucketId: str
    generatedAt: datetime
    jobId: str
    totalSymbols: int
    selected: list[BucketAllocationDecision]


class BucketRecommendationEvent(BaseModel):
    recommendation: BucketRecommendation
