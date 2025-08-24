import { useCallback, useEffect, useRef, useState } from 'react';
import { getJob } from '../api';
import type { JobSummary } from '../types';

type DetailsMap = Map<string, JobSummary>;

export function useJobDetails(jobIds: string[]) {
  const [details, setDetails] = useState<DetailsMap>(new Map());
  const [loading, setLoading] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Map<string, string>>(new Map());

  // track in-flight requests to avoid duplicates
  const inFlightRef = useRef<Set<string>>(new Set());

  const fetchJobDetails = useCallback(async (jobId: string) => {
    if (details.has(jobId) || inFlightRef.current.has(jobId)) return;
    inFlightRef.current.add(jobId);
    setLoading(prev => new Set(prev).add(jobId));

    try {
      const job = await getJob(jobId);
      setDetails(prev => new Map(prev).set(jobId, job));
      setErrors(prev => {
        const next = new Map(prev);
        next.delete(jobId);
        return next;
      });
    } catch (err) {
      setErrors(prev => new Map(prev).set(jobId, String(err)));
    } finally {
      inFlightRef.current.delete(jobId);
      setLoading(prev => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  }, [details]);

  // fetch details for visible job ids
  useEffect(() => {
    const unique = Array.from(new Set(jobIds));
    unique.forEach(id => {
      if (!details.has(id) && !inFlightRef.current.has(id)) {
        void fetchJobDetails(id);
      }
    });
  }, [jobIds, fetchJobDetails, details]);

  const refetch = useCallback((jobId: string) => {
    // Force refetch by removing cached detail and fetching again
    setDetails(prev => {
      const next = new Map(prev);
      next.delete(jobId);
      return next;
    });
    void fetchJobDetails(jobId);
  }, [fetchJobDetails]);

  return { details, loading, errors, fetchJobDetails: fetchJobDetails, refetch } as const;
}
