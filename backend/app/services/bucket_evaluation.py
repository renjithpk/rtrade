from __future__ import annotations

from threading import Event
from typing import Iterable, cast

from datetime import datetime

from fastapi import HTTPException, status

from app.schemas.backtest import BacktestRequest, JobStatus, StrategySpec
from app.schemas.buckets import (
    Bucket,
    BucketAllocationDecision,
    BucketEvaluationJobStatus,
    BucketEvaluationRequest,
    BucketEvaluationResult,
    BucketEvaluationSummaryEntry,
    BucketProgressEvent,
    BucketRecommendation,
    BucketRecommendationEvent,
    BucketSummaryEvent,
    BucketSymbolEvaluation,
    BucketSymbolCompletedEvent,
)
from app.services.backtest import BacktestService
from app.services.buckets import BucketService
from app.services.job_manager import JobManager, JobState, job_manager
from app.services.job_store import job_store
from app.services.bucket_recommendations import BucketRecommendationStore


class BucketEvaluationJobService:
    """Run bucket-level evaluations as async jobs with streaming events."""

    def __init__(
        self,
        bucket_service: BucketService,
        backtest_service: BacktestService,
        manager: JobManager | None = None,
        recommendations: BucketRecommendationStore | None = None,
    ) -> None:
        self._buckets = bucket_service
        self._backtest = backtest_service
        self._jobs = manager or job_manager
        self._recommendations = recommendations or BucketRecommendationStore()

    def submit(
        self,
        bucket_id: str,
        request: BucketEvaluationRequest | None = None,
    ) -> BucketEvaluationJobStatus:
        options = request or BucketEvaluationRequest(initialCapital=100000)
        bucket = self._buckets.get_bucket(bucket_id)
        strategy = self._resolve_strategy(bucket, options)

        job_payload = {
            "bucketId": bucket.id,
            "symbolCount": len(bucket.symbols),
            "strategyTemplate": strategy.template,
            "includeDetails": options.includeDetails,
        }

        job_id_box: list[str] = []
        job_id_ready = Event()

        def runner() -> BucketEvaluationResult:
            job_id_ready.wait()
            job_id = job_id_box[0]
            return self._execute(job_id, bucket, strategy, options)

        job = self._jobs.submit("bucket-evaluation", runner, payload=job_payload)
        job_id_box.append(job.id)
        job_id_ready.set()
        return self._to_status(job)

    def _resolve_strategy(self, bucket: Bucket, options: BucketEvaluationRequest) -> StrategySpec:
        bucket_spec = bucket.strategy
        override = options.strategyOverride
        if override is None and bucket_spec is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bucket has no strategy; provide strategyOverride to evaluate",
            )
        if override is None:
            assert bucket_spec is not None
            return StrategySpec(template=bucket_spec.template, params=dict(bucket_spec.params or {}))
        base: dict[str, object] = {}
        if bucket_spec is not None:
            base.update(bucket_spec.params or {})
        merged = {**base, **(override.params or {})}
        return StrategySpec(template=override.template, params=merged)

    def _execute(
        self,
        job_id: str,
        bucket: Bucket,
        strategy: StrategySpec,
        options: BucketEvaluationRequest,
    ) -> BucketEvaluationResult:
        symbols = list(bucket.symbols)
        total = len(symbols)
        top_n = options.topN if options.topN is not None else bucket.allocation.topN
        include_details = options.includeDetails

        evaluations: list[BucketSymbolEvaluation] = []
        if total == 0:
            summary = []
            job_store.append_event(
                job_id,
                "bucket.summary",
                BucketSummaryEvent(completed=0, total=0, summary=summary).model_dump(mode="json"),
            )
            return BucketEvaluationResult(
                bucketId=bucket.id,
                totalSymbols=0,
                completed=0,
                summary=summary,
                results=[] if include_details else None,
                requestedTopN=top_n,
                includeDetails=include_details,
            )

        for index, symbol in enumerate(symbols, start=1):
            job_store.append_event(
                job_id,
                "bucket.progress",
                BucketProgressEvent(completed=index - 1, total=total, currentSymbol=symbol).model_dump(mode="json"),
            )

            evaluation = self._run_for_symbol(symbol, strategy, options, include_details)
            evaluations.append(evaluation)

            summary_snapshot = self._build_summary(evaluations, top_n=top_n)

            job_store.append_event(
                job_id,
                "bucket.symbol_completed",
                BucketSymbolCompletedEvent(
                    completed=index,
                    total=total,
                    symbol=symbol,
                    metrics=evaluation.metrics,
                    errors=evaluation.errors,
                ).model_dump(mode="json"),
            )
            job_store.append_event(
                job_id,
                "bucket.summary",
                BucketSummaryEvent(completed=index, total=total, summary=summary_snapshot).model_dump(mode="json"),
            )

        summary_final = self._build_summary(evaluations, top_n=top_n)
        include_results_payload = include_details or any(ev.errors for ev in evaluations)
        results_payload = evaluations if include_results_payload else None

        recommendation = self._build_recommendation(
            job_id=job_id,
            bucket=bucket,
            summary=summary_final,
            total=total,
        )
        allocation = recommendation.selected if recommendation else None

        if recommendation is not None:
            self._recommendations.set(recommendation)
            job_store.append_event(
                job_id,
                "bucket.recommendation",
                BucketRecommendationEvent(recommendation=recommendation).model_dump(mode="json"),
            )

        return BucketEvaluationResult(
            bucketId=bucket.id,
            totalSymbols=total,
            completed=len(evaluations),
            summary=summary_final,
            results=results_payload,
            requestedTopN=top_n,
            includeDetails=include_details,
            allocation=allocation,
        )

    def _run_for_symbol(
        self,
        symbol: str,
        strategy: StrategySpec,
        options: BucketEvaluationRequest,
        include_details: bool,
    ) -> BucketSymbolEvaluation:
        request = BacktestRequest(
            symbol=symbol,
            interval=options.interval,
            adjust=options.adjust,
            startDate=options.startDate,
            endDate=options.endDate,
            strategy=StrategySpec(template=strategy.template, params=dict(strategy.params)),
            initialCapital=options.initialCapital,
            positionSizing=options.positionSizing,
            response_tz=options.response_tz,
        )
        try:
            result = self._backtest.run_generic(request)
        except Exception as exc:  # pragma: no cover - defensive guard
            return BucketSymbolEvaluation(symbol=symbol, errors=[str(exc)])

        trades = result.trades if include_details else None
        equity = result.equitySeries if include_details else None
        errors = result.errors if result.errors else None

        return BucketSymbolEvaluation(
            symbol=symbol,
            metrics=result.metrics,
            trades=trades,
            equitySeries=equity,
            errors=errors,
        )

    @staticmethod
    def _build_summary(
        evaluations: Iterable[BucketSymbolEvaluation],
        *,
        top_n: int | None,
    ) -> list[BucketEvaluationSummaryEntry]:
        sortable: list[tuple[BucketSymbolEvaluation, tuple[float, float, float]]] = []
        for evaluation in evaluations:
            metrics = evaluation.metrics
            if metrics is None or metrics.netProfit is None:
                net_profit = float("-inf")
            else:
                net_profit = float(metrics.netProfit)
            if metrics is None or metrics.maxDrawdown is None:
                drawdown = float("inf")
            else:
                drawdown = float(metrics.maxDrawdown)
            if metrics is None or metrics.winRate is None:
                win_rate = 0.0
            else:
                win_rate = float(metrics.winRate)
            sortable.append((evaluation, (-net_profit, drawdown, -win_rate)))

        sortable.sort(key=lambda item: item[1])

        summary: list[BucketEvaluationSummaryEntry] = []
        for idx, (evaluation, _) in enumerate(sortable, start=1):
            summary.append(
                BucketEvaluationSummaryEntry(
                    rank=idx,
                    symbol=evaluation.symbol,
                    metrics=evaluation.metrics,
                )
            )

        if top_n is not None:
            summary = summary[: top_n]
        return summary

    def _to_status(self, job) -> BucketEvaluationJobStatus:
        if isinstance(job.status, JobState):
            status_value = JobStatus(job.status.value)
        else:  # pragma: no cover - defensive conversion
            status_value = JobStatus(str(job.status))

        result = job.result
        if isinstance(result, BucketEvaluationResult):
            result_model = result
        elif isinstance(result, dict):
            result_model = BucketEvaluationResult.model_validate(cast(dict[str, object], result))
        elif result is None:
            result_model = None
        else:  # pragma: no cover - unexpected payload
            result_model = BucketEvaluationResult.model_validate(result)

        return BucketEvaluationJobStatus(
            jobId=job.id,
            status=status_value,
            createdAt=job.created_at,
            startedAt=job.started_at,
            finishedAt=job.finished_at,
            result=result_model,
            error=job.error,
        )

    def _from_store(self, payload: dict[str, object]) -> BucketEvaluationJobStatus:
        status_value = JobStatus(str(payload.get("status")))

        result_data = payload.get("result")
        if result_data is None:
            result_model = None
        else:
            result_model = BucketEvaluationResult.model_validate(cast(dict[str, object], result_data))

        created_at = self._parse_dt(cast(str | None, payload.get("createdAt")))
        if created_at is None:
            raise KeyError("Persisted job is missing createdAt timestamp")

        return BucketEvaluationJobStatus(
            jobId=cast(str, payload.get("id")),
            status=status_value,
            createdAt=created_at,
            startedAt=self._parse_dt(cast(str | None, payload.get("startedAt"))),
            finishedAt=self._parse_dt(cast(str | None, payload.get("finishedAt"))),
            result=result_model,
            error=cast(str | None, payload.get("error")),
        )

    @staticmethod
    def _parse_dt(value: str | None):
        if value is None:
            return None
        return datetime.fromisoformat(value)

    def get(self, job_id: str) -> BucketEvaluationJobStatus:
        job = self._jobs.get(job_id)
        if job is not None:
            return self._to_status(job)

        payload = job_store.get_job(job_id)
        if payload is None:
            raise KeyError(f"Unknown job_id: {job_id}")
        return self._from_store(cast(dict[str, object], payload))

    def _build_recommendation(
        self,
        *,
        job_id: str,
        bucket: Bucket,
        summary: list[BucketEvaluationSummaryEntry],
        total: int,
    ) -> BucketRecommendation | None:
        if not summary:
            return None

        selected = summary
        decisions = self._compute_allocation(bucket, selected)
        if not decisions:
            return None

        return BucketRecommendation(
            bucketId=bucket.id,
            generatedAt=self._recommendations.utc_now(),
            jobId=job_id,
            totalSymbols=total,
            selected=decisions,
        )

    def _compute_allocation(
        self,
        bucket: Bucket,
        selected: list[BucketEvaluationSummaryEntry],
    ) -> list[BucketAllocationDecision]:
        if not selected:
            return []

        method = bucket.allocation.method
        if method == "equal_weight":
            weight = 1.0 / len(selected)
            return [
                BucketAllocationDecision(symbol=entry.symbol, weight=weight, metrics=entry.metrics)
                for entry in selected
            ]

        if method == "custom":
            weights = bucket.allocation.weights or {}
            decisions: list[BucketAllocationDecision] = []
            for entry in selected:
                if entry.symbol not in weights:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Missing weight for symbol {entry.symbol} in custom allocation",
                    )
                decisions.append(
                    BucketAllocationDecision(
                        symbol=entry.symbol,
                        weight=weights[entry.symbol],
                        metrics=entry.metrics,
                    )
                )
            total_weight = sum(item.weight for item in decisions)
            if not total_weight:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Custom allocation weights must sum to a positive value",
                )
            normalized = [
                BucketAllocationDecision(
                    symbol=item.symbol,
                    weight=item.weight / total_weight,
                    metrics=item.metrics,
                )
                for item in decisions
            ]
            return normalized

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported allocation method: {method}",
        )