// React hooks for bucket data management
import { useCallback, useEffect, useState } from 'react';
import type { 
  Bucket, 
  BucketCreate, 
  BucketUpdate, 
  BucketEvaluationRequest, 
  BucketEvaluationResult
} from './types';
import { useJobHub } from '../jobs/JobHubProvider';
import type { JobSummary } from '../jobs/types';

import { bucketsApi, bucketEvaluationApi } from './api';

// Bucket Management Hooks
export function useBuckets() {
  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchBuckets = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await bucketsApi.list();
      setBuckets(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch buckets');
    } finally {
      setLoading(false);
    }
  }, []);

  const updateBucket = useCallback(async (id: string, updates: BucketUpdate) => {
    try {
      setLoading(true);
      setError(null);
      const updatedBucket = await bucketsApi.update(id, updates);
      setBuckets(prev => prev.map(bucket => 
        bucket.id === id ? updatedBucket : bucket
      ));
      return updatedBucket;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to update bucket';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBuckets();
  }, [fetchBuckets]);

  return {
    buckets,
    loading,
    error,
    refetch: fetchBuckets,
    updateBucket,
  };
}

export function useBucket(id: string) {
  const [bucket, setBucket] = useState<Bucket | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchBucket = useCallback(async () => {
    if (!id) return;
    
    try {
      setLoading(true);
      setError(null);
      const data = await bucketsApi.get(id);
      setBucket(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch bucket');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchBucket();
  }, [fetchBucket]);

  return {
    bucket,
    loading,
    error,
    refetch: fetchBucket,
  };
}

export function useBucketMutations() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createBucket = useCallback(async (bucket: BucketCreate) => {
    try {
      setLoading(true);
      setError(null);
      const result = await bucketsApi.create(bucket);
      return result;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to create bucket';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const updateBucket = useCallback(async (id: string, bucket: BucketUpdate) => {
    try {
      setLoading(true);
      setError(null);
      const result = await bucketsApi.update(id, bucket);
      return result;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to update bucket';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  const deleteBucket = useCallback(async (id: string) => {
    try {
      setLoading(true);
      setError(null);
      await bucketsApi.delete(id);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to delete bucket';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    createBucket,
    updateBucket,
    deleteBucket,
    loading,
    error,
  };
}

// Bucket Evaluation Hooks  
export function useBucketEvaluation(bucketId: string) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { registerJob } = useJobHub();

  const triggerEvaluation = useCallback(async (request?: BucketEvaluationRequest) => {
    try {
      setLoading(true);
      setError(null);
      const job = await bucketEvaluationApi.evaluate(bucketId, request);
      
      // Create job summary to register with job hub
      const jobSummary: JobSummary = {
        id: job.jobId,
        kind: 'bucket_evaluation',
        status: job.status,
        createdAt: job.createdAt,
        startedAt: job.startedAt || null,
        finishedAt: job.finishedAt || null,
        result: job.result || null,
        error: job.error || null
      };
      
      // Register with job hub for SSE monitoring
      registerJob(jobSummary);
      
      return job;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to start bucket evaluation';
      setError(errorMessage);
      throw new Error(errorMessage);
    } finally {
      setLoading(false);
    }
  }, [bucketId, registerJob]);

  return {
    triggerEvaluation,
    loading,
    error,
  };
}

export function useBucketEvaluationResults() {
  const [results, setResults] = useState<BucketEvaluationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchResults = useCallback(async (jobId: string, existingResult?: BucketEvaluationResult | null) => {
    if (!jobId) return;
    
    // If we already have results from SSE, use them
    if (existingResult) {
      setResults(existingResult);
      return;
    }
    
    try {
      setLoading(true);
      setError(null);
      const data = await bucketEvaluationApi.getJobStatus(jobId);
      if (data.result) {
        setResults(data.result);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch evaluation results');
    } finally {
      setLoading(false);
    }
  }, []);

  return {
    results,
    fetchResults,
    loading,
    error,
  };
}