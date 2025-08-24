import { useMemo, useState, useCallback } from "react";
import styles from "./JobHubTimeline.module.css";
import shared from './JobsShared.module.css';
import { useJobHub, useJobsSubscription } from "./JobHubProvider";
import type { JobSummary } from "./types";
import { useNavigate } from 'react-router-dom';
import logger from '../../lib/logger';
import StatusPill from './StatusPill';

type FilterValue = "all" | "active" | "completed" | "failed";

const ITEMS_PER_PAGE = 15;



export default function JobHubTimeline() {
  const { deleteJob } = useJobHub();
  const navigate = useNavigate();
  const log = logger.ns('JobHubTimeline');

  const navigateToJob = useCallback((job: JobSummary) => {
    // normalize kind: backend sometimes emits 'bucket-evaluation' (hyphen) vs 'bucket_evaluation' (underscore)
    const rawKind = typeof job.kind === 'string' ? job.kind : '';
    const normalizedKind = rawKind.replace(/-/g, '_').toLowerCase();
    let url = '';
    if (normalizedKind === 'bucket_evaluation') {
      url = `/research/bucket-evaluation?be.job=${encodeURIComponent(job.id)}`;
    } else if (normalizedKind === 'backtest') {
      url = `/backtests?bt.job=${encodeURIComponent(job.id)}`;
    } else {
      url = `/jobs?job=${encodeURIComponent(job.id)}`;
    }
    log.debug('navigateToJob', { jobId: job.id, kind: rawKind, normalizedKind, url });
    navigate(url);
  }, [navigate, log]);

  const [filter, setFilter] = useState<FilterValue>("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedJobs, setSelectedJobs] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState(false);

  // Subscribe to all jobs (no filtering at subscription level)
  // All filtering (status and kind) is now handled client-side
  const { jobs: subscribedJobs } = useJobsSubscription();

  const filteredJobs = useMemo(() => {
    const filtered = subscribedJobs
      .filter((job) => {
        // Status filtering
        if (filter !== 'all') {
          if (filter === 'active') {
            if (job.status !== 'pending' && job.status !== 'running') return false;
          } else if (job.status !== filter) {
            return false;
          }
        }
        // Kind filtering
        if (kindFilter !== "all" && job.kind !== kindFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    
    return filtered;
  }, [subscribedJobs, filter, kindFilter]);

  // Pagination
  const totalPages = Math.ceil(filteredJobs.length / ITEMS_PER_PAGE);
  const paginatedJobs = useMemo(() => {
    const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
    const endIndex = startIndex + ITEMS_PER_PAGE;
    return filteredJobs.slice(startIndex, endIndex);
  }, [filteredJobs, currentPage]);

  // Selection logic
  const handleSelectJob = useCallback((jobId: string, checked: boolean) => {
    setSelectedJobs(prev => {
      const newSet = new Set(prev);
      if (checked) {
        newSet.add(jobId);
      } else {
        newSet.delete(jobId);
      }
      return newSet;
    });
  }, []);

  const handleSelectAll = useCallback((checked: boolean) => {
    if (checked) {
      setSelectedJobs(new Set(paginatedJobs.map(job => job.id)));
    } else {
      setSelectedJobs(new Set());
    }
  }, [paginatedJobs]);

  const handleDeleteSelected = useCallback(async () => {
    if (selectedJobs.size === 0) return;

    setIsDeleting(true);
    try {
      const deletePromises = Array.from(selectedJobs).map(jobId => deleteJob(jobId));
      await Promise.all(deletePromises);
      setSelectedJobs(new Set());
      setCurrentPage(1); // Reset to first page after deletion
    } catch (error) {
      log.error('Failed to delete jobs', error);
    } finally {
      setIsDeleting(false);
    }
  }, [selectedJobs, deleteJob, log]);

  const isAllSelected = paginatedJobs.length > 0 && paginatedJobs.every(job => selectedJobs.has(job.id));
  const isIndeterminate = selectedJobs.size > 0 && !isAllSelected;

  if (filteredJobs.length === 0) {
    return (
      <section className={styles.emptyState}>
        <header className={styles.header}>
          <h2>Job timeline</h2>
          <FilterPills value={filter} onChange={setFilter} />
        </header>
        <p className={styles.emptyCopy}>Launch a run to see aggregated progress.</p>
      </section>
    );
  }

  return (
    <section className={styles.timeline}>
      <header className={styles.header}>
        <h2>Job timeline</h2>
        <div className={styles.filters}>
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value)}
            className={styles.kindSelect}
          >
            <option value="all">All Types</option>
            <option value="bucket-evaluation">Bucket Evaluation</option>
            <option value="backtest">Backtest</option>
          </select>
          <FilterPills value={filter} onChange={setFilter} />
        </div>
      </header>
  <table className={`${styles.jobTable} ${shared.jobTable}`}>
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                checked={isAllSelected}
                ref={(el) => {
                  if (el) el.indeterminate = isIndeterminate;
                }}
                onChange={(e) => handleSelectAll(e.target.checked)}
                aria-label="Select all jobs on this page"
              />
            </th>
            <th>Symbol</th>
            <th>Type</th>
            <th>Status</th>
            <th>Time</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {paginatedJobs.map((job) => {
            const symbol = getJobSymbol(job);
            const handleKeyDown = (e: React.KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                navigateToJob(job);
              }
            };

            return (
              <tr
                key={job.id}
                className={styles.jobRow}
                role="button"
                tabIndex={0}
                onClick={() => navigateToJob(job)}
                onKeyDown={handleKeyDown}
                aria-label={`Open results for job ${job.id}`}
              >
                <td onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={selectedJobs.has(job.id)}
                    onChange={(e) => handleSelectJob(job.id, e.target.checked)}
                    aria-label={`Select job ${job.id}`}
                  />
                </td>
                <td>{symbol ?? (isRecord(job.payload) && typeof job.payload.bucketId === 'string' ? job.payload.bucketId : 'Multiple')}</td>
                <td>{job.kind}</td>
                <td><StatusPill status={job.status} /></td>
                <td>{formatRelative(job.finishedAt ?? job.startedAt ?? job.createdAt)}</td>
                <td></td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className={`${styles.pagination} ${shared.pagination}`}>
          <button
            onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
            disabled={currentPage === 1}
            className={`${styles.pageButton} ${shared.pageButton}`}
          >
            Previous
          </button>

          <span className={`${styles.pageInfo} ${shared.pageInfo}`}>
            Page {currentPage} of {totalPages}
          </span>

          <button
            onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
            disabled={currentPage === totalPages}
            className={`${styles.pageButton} ${shared.pageButton}`}
          >
            Next
          </button>
        </div>
      )}

      {/* Delete Actions */}
      {selectedJobs.size > 0 && (
        <div className={`${styles.deleteActions} ${shared.deleteActions}`}>
          <span>{selectedJobs.size} job{selectedJobs.size !== 1 ? 's' : ''} selected</span>
          <button
            onClick={handleDeleteSelected}
            disabled={isDeleting}
            className={`${styles.deleteButton} ${shared.deleteButton}`}
          >
            {isDeleting ? 'Deleting...' : 'Delete Selected'}
          </button>
        </div>
      )}
    </section>
  );
}




const relativeFormatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

function formatRelative(value?: string): string {
  if (!value) return "—";
  const ts = new Date(value).getTime();
  if (Number.isNaN(ts)) return "—";
  const diffMs = ts - Date.now();
  const diffMinutes = Math.round(diffMs / 60000);
  if (Math.abs(diffMinutes) < 60) {
    return relativeFormatter.format(diffMinutes, "minute");
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) {
    return relativeFormatter.format(diffHours, "hour");
  }
  const diffDays = Math.round(diffHours / 24);
  return relativeFormatter.format(diffDays, "day");
}

function getJobSymbol(job: JobSummary): string | undefined {
  const payload = job.payload;
  if (isRecord(payload) && typeof payload.symbol === "string") {
    return payload.symbol.toUpperCase();
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

interface FilterPillsProps {
  value: FilterValue;
  onChange(next: FilterValue): void;
}

function FilterPills({ value, onChange }: FilterPillsProps) {
  return (
    <div className={styles.filters}>
      {(["all", "active", "completed", "failed"] as FilterValue[]).map((option) => (
        <button
          key={option}
          type="button"
          className={`${styles.filterButton} ${value === option ? styles.filterButtonActive : ""}`}
          onClick={() => onChange(option)}
        >
          {option === "all" ? "All" : option.charAt(0).toUpperCase() + option.slice(1)}
        </button>
      ))}
    </div>
  );
}
