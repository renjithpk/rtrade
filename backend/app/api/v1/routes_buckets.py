from fastapi import APIRouter, Body, Depends, status

from app.schemas.buckets import (
    Bucket,
    BucketCreate,
    BucketUpdate,
    BucketEvaluationJobStatus,
    BucketEvaluationRequest,
)
from app.services.bucket_evaluation import BucketEvaluationJobService
from app.services.buckets import BucketService
from app.api.deps import get_bucket_service, get_bucket_evaluation_job_service

router = APIRouter(prefix="/buckets", tags=["buckets"])


@router.get("", response_model=list[Bucket])
def list_buckets(service: BucketService = Depends(get_bucket_service)) -> list[Bucket]:
    return service.list_buckets()


@router.get("/{bucket_id}", response_model=Bucket)
def get_bucket(bucket_id: str, service: BucketService = Depends(get_bucket_service)) -> Bucket:
    return service.get_bucket(bucket_id)


@router.post("", response_model=Bucket, status_code=status.HTTP_201_CREATED)
def create_bucket(payload: BucketCreate, service: BucketService = Depends(get_bucket_service)) -> Bucket:
    return service.create_bucket(payload)


@router.put("/{bucket_id}", response_model=Bucket)
def update_bucket(
    bucket_id: str,
    payload: BucketUpdate,
    service: BucketService = Depends(get_bucket_service),
) -> Bucket:
    return service.update_bucket(bucket_id, payload)


@router.delete("/{bucket_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_bucket(bucket_id: str, service: BucketService = Depends(get_bucket_service)) -> None:
    service.delete_bucket(bucket_id)


@router.post(
    "/{bucket_id}/evaluate",
    response_model=BucketEvaluationJobStatus,
    status_code=status.HTTP_202_ACCEPTED,
)
def evaluate_bucket(
    bucket_id: str,
    payload: BucketEvaluationRequest | None = Body(default=None),
    service: BucketEvaluationJobService = Depends(get_bucket_evaluation_job_service),
) -> BucketEvaluationJobStatus:
    return service.submit(bucket_id, payload)
