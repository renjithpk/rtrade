import { useMemo, useState } from 'react';
import { useJobsSubscription } from '../JobHubProvider';
import type { JobSummary } from '../types';

export type FilterValue = "all" | "active" | "completed" | "failed";

export interface JobsFilterState {
  statusFilter: FilterValue;
  kindFilter: string;
}

export interface JobsFilterActions {
  setStatusFilter: (filter: FilterValue) => void;
  setKindFilter: (filter: string) => void;
}

export interface JobsFilterResult {
  jobs: JobSummary[];
  filter: JobsFilterState;
  actions: JobsFilterActions;
}

/**
 * Hook for filtering jobs by status and kind
 */
export function useJobsFilter(): JobsFilterResult {
  const [statusFilter, setStatusFilter] = useState<FilterValue>("all");
  const [kindFilter, setKindFilter] = useState<string>("all");

  // Subscribe to all jobs (no filtering at subscription level)
  // All filtering (status and kind) is now handled client-side
  const { jobs: subscribedJobs } = useJobsSubscription();

  const filteredJobs = useMemo(() => {
    const filtered = subscribedJobs
      .filter((job) => {
        // Status filtering
        if (statusFilter !== 'all') {
          if (statusFilter === 'active') {
            if (job.status !== 'pending' && job.status !== 'running') return false;
          } else if (job.status !== statusFilter) {
            return false;
          }
        }
        // Kind filtering
        if (kindFilter !== "all" && job.kind !== kindFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return filtered;
  }, [subscribedJobs, statusFilter, kindFilter]);

  return {
    jobs: filteredJobs,
    filter: {
      statusFilter,
      kindFilter,
    },
    actions: {
      setStatusFilter,
      setKindFilter,
    },
  };
}