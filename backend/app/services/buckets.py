from __future__ import annotations

from datetime import datetime
from typing import Sequence

from fastapi import HTTPException, status

from app.schemas.buckets import Bucket, BucketCreate, BucketUpdate
from app.services.bucket_store import BucketStore
from app.services.market_data import MarketDataService


class BucketService:
    def __init__(self, store: BucketStore, market: MarketDataService | None = None) -> None:
        self._store = store
        self._market = market

    def list_buckets(self) -> list[Bucket]:
        return [Bucket.from_store(item) for item in self._store.list()]

    def get_bucket(self, bucket_id: str) -> Bucket:
        existing = self._store.get(bucket_id)
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bucket not found")
        return Bucket.from_store(existing)

    def create_bucket(self, payload: BucketCreate) -> Bucket:
        if self._store.get(payload.id) is not None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Bucket already exists")
        symbols = self._validate_symbols(payload.symbols)
        allocation = payload.allocation
        if allocation.topN is not None and allocation.topN > len(symbols):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="topN cannot exceed number of symbols",
            )
        now = BucketStore.utc_now()
        bucket = Bucket(
            id=payload.id,
            name=payload.name,
            symbols=symbols,
            strategy=payload.strategy,
            allocation=payload.allocation,
            notes=payload.notes,
            createdAt=now,
            updatedAt=now,
        )
        self._store.upsert(bucket.to_store())
        return bucket

    def update_bucket(self, bucket_id: str, payload: BucketUpdate) -> Bucket:
        existing = self._store.get(bucket_id)
        if existing is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bucket not found")
        bucket = Bucket.from_store(existing)

        if payload.name is not None:
            bucket.name = payload.name
        if payload.symbols is not None:
            symbols = self._validate_symbols(payload.symbols)
            if bucket.allocation.topN is not None and bucket.allocation.topN > len(symbols):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="topN cannot exceed number of symbols",
                )
            bucket.symbols = symbols
        if payload.strategy is not None:
            bucket.strategy = payload.strategy
        if payload.allocation is not None:
            allocation = payload.allocation
            symbols = bucket.symbols
            if allocation.topN is not None and allocation.topN > len(symbols):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="topN cannot exceed number of symbols",
                )
            bucket.allocation = allocation
        if payload.notes is not None:
            bucket.notes = payload.notes

        bucket.updatedAt = BucketStore.utc_now()
        self._store.upsert(bucket.to_store())
        return bucket

    def delete_bucket(self, bucket_id: str) -> None:
        deleted = self._store.delete(bucket_id)
        if not deleted:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bucket not found")

    # Internal helpers
    def _validate_symbols(self, symbols: Sequence[str]) -> list[str]:
        normalized: list[str] = []
        for symbol in symbols:
            value = symbol.strip()
            if not value:
                continue
            normalized.append(value)
        if not normalized:
            return []
        if self._market is None:
            return normalized
        invalid: list[str] = []
        for symbol in normalized:
            if not self._symbol_exists(symbol):
                invalid.append(symbol)
        if invalid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown symbols: {', '.join(invalid)}",
            )
        return normalized

    def _symbol_exists(self, symbol: str) -> bool:
        if self._market is None:
            return True
        try:
            response = self._market.search_symbols(symbol, exact=True, limit=1)
        except Exception:
            # Defensive: if provider fails, surface as 502 to caller
            raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Symbol lookup failed")
        if response.total == 0:
            return False
        for item in response.results:
            if item.symbol.upper() == symbol.upper():
                return True
        return False
