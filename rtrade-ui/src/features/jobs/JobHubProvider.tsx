import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef } from "react";
import { BASE_URL } from "../../lib/config";
import logger from "../../lib/logger";
import { nextBackoff } from "../../lib/sse";
import { listJobs, deleteJob as apiDeleteJob } from "./api";
import type { JobEvent, JobSummary, JobStatus } from "./types";

type JobHubStatus = "idle" | "connecting" | "open" | "error";

// Subscription filter for registration-based loading
export interface JobFilter {
  kind?: string; // e.g., 'backtest', 'sweep'
  // Note: status filtering is now handled client-side, not in subscriptions
}

// Subscription tracking
interface Subscription {
  filter: JobFilter;
  refCount: number;
  jobs: Set<string>; // job IDs matching this filter
  loading: boolean;
}

interface JobHubState {
  jobs: Record<string, JobSummary>;
  events: Record<string, JobEvent[]>;
  status: JobHubStatus;
  error: string | null;
  lastEventId: number | null;
  subscriptions: Map<string, Subscription>; // key = filterKey(filter)
}

const initialState: JobHubState = {
  jobs: {},
  events: {},
  status: "idle",
  error: null,
  lastEventId: null,
  subscriptions: new Map(),
};

type Action =
  | { type: "set-jobs"; jobs: JobSummary[] }
  | { type: "upsert-job"; job: Partial<JobSummary> & { id: string } }
  | { type: "remove-job"; jobId: string }
  | { type: "append-events"; jobId: string; events: JobEvent[] }
  | { type: "set-status"; status: JobHubStatus }
  | { type: "set-error"; error: string | null }
  | { type: "set-last-event-id"; id: number | null }
  | { type: "register-filter"; filterKey: string; filter: JobFilter }
  | { type: "unregister-filter"; filterKey: string }
  | { type: "set-filter-jobs"; filterKey: string; jobIds: string[] }
  | { type: "set-filter-loading"; filterKey: string; loading: boolean };

function reducer(state: JobHubState, action: Action): JobHubState {
  switch (action.type) {
    case "set-jobs": {
      const nextJobs: Record<string, JobSummary> = { ...state.jobs };
      for (const job of action.jobs) {
        nextJobs[job.id] = job;
      }
      return { ...state, jobs: nextJobs };
    }
    case "upsert-job": {
      const existing = state.jobs[action.job.id];
      const merged = existing ? { ...existing, ...action.job } : (action.job as JobSummary);
      const jobs = { ...state.jobs, [action.job.id]: merged };
      
      // If this is a new job, add it to all matching subscriptions
      const isNewJob = !existing;
      let subscriptions = state.subscriptions;
      if (isNewJob) {
        subscriptions = new Map(state.subscriptions);
        for (const [filterKey, sub] of subscriptions) {
          if (jobMatchesFilter(merged, sub.filter)) {
            // Create a new subscription object with updated jobs set
            subscriptions.set(filterKey, {
              ...sub,
              jobs: new Set([...sub.jobs, action.job.id])
            });
          }
        }
      }
      
      return { ...state, jobs, subscriptions };
    }
    case "remove-job": {
      const jobs = { ...state.jobs };
      delete jobs[action.jobId];
      const events = { ...state.events };
      delete events[action.jobId];
      return { ...state, jobs, events };
    }
    case "append-events": {
      if (action.events.length === 0) return state;
      const existing = state.events[action.jobId] ?? [];
      const seenSeq = new Set(existing.map((ev) => ev.seq));
      let changed = false;
      const merged = [...existing];
      for (const ev of action.events) {
        if (seenSeq.has(ev.seq)) continue;
        merged.push(ev);
        seenSeq.add(ev.seq);
        changed = true;
      }
      if (!changed) return state;
      merged.sort((a, b) => a.seq - b.seq);
      return {
        ...state,
        events: {
          ...state.events,
          [action.jobId]: merged,
        },
      };
    }
    case "set-status": {
      return { ...state, status: action.status };
    }
    case "set-error": {
      return { ...state, error: action.error };
    }
    case "set-last-event-id": {
      return { ...state, lastEventId: action.id };
    }
    case "register-filter": {
      const subscriptions = new Map(state.subscriptions);
      const existing = subscriptions.get(action.filterKey);
      if (existing) {
        existing.refCount++;
      } else {
        subscriptions.set(action.filterKey, {
          filter: action.filter,
          refCount: 1,
          jobs: new Set(),
          loading: false,
        });
      }
      return { ...state, subscriptions };
    }
    case "unregister-filter": {
      const subscriptions = new Map(state.subscriptions);
      const existing = subscriptions.get(action.filterKey);
      if (existing) {
        existing.refCount--;
        if (existing.refCount <= 0) {
          subscriptions.delete(action.filterKey);
        }
      }
      return { ...state, subscriptions };
    }
    case "set-filter-jobs": {
      const subscriptions = new Map(state.subscriptions);
      const sub = subscriptions.get(action.filterKey);
      if (sub) {
        sub.jobs = new Set(action.jobIds);
        sub.loading = false;
      }
      return { ...state, subscriptions };
    }
    case "set-filter-loading": {
      const subscriptions = new Map(state.subscriptions);
      const sub = subscriptions.get(action.filterKey);
      if (sub) {
        sub.loading = action.loading;
      }
      return { ...state, subscriptions };
    }
    default:
      return state;
  }
}

// Helper to create a unique key for a filter
function filterKey(filter: JobFilter): string {
  const parts: string[] = [];
  if (filter.kind) parts.push(`kind:${filter.kind}`);
  // Status is now handled client-side, not in subscriptions
  return parts.length > 0 ? parts.join(',') : 'all';
}

// Check if a job matches a filter
function jobMatchesFilter(job: JobSummary, filter: JobFilter): boolean {
  if (filter.kind && job.kind !== filter.kind) return false;
  // Status filtering is now handled client-side
  return true;
}

interface JobHubContextValue extends JobHubState {
  refreshJob(jobId: string): Promise<JobSummary | null>;
  fetchJobEvents(jobId: string, since?: number): Promise<JobEvent[]>;
  registerJob(job: JobSummary): void;
  deleteJob(jobId: string): Promise<boolean>;
  subscribeToFilter(filter: JobFilter): { filterKey: string; unsubscribe: () => void };
}

const JobHubContext = createContext<JobHubContextValue | undefined>(undefined);

export function JobHubProvider({ children }: { children: React.ReactNode }) {
  const log = useMemo(() => logger.ns("JobHub"), []);
  const [state, dispatch] = useReducer(reducer, initialState);
  const lastEventIdRef = useRef<number | null>(null);
  // Track job IDs we created provisionally from SSE so follow-up events can update them immediately
  const provisionalIdsRef = useRef<Set<string>>(new Set());
  // Track when the current SSE connection was established to avoid resurrecting stale historical events
  const sseConnectedAtRef = useRef<number>(Date.now());
  const inflightFilterFetch = useRef<Map<string, Promise<void>>>(new Map());
  const jobsRef = useRef<Record<string, JobSummary>>({});
  const subscriptionsRef = useRef<Map<string, Subscription>>(state.subscriptions);

  // Keep jobsRef and subscriptionsRef in sync with state for stable callbacks
  useEffect(() => {
    jobsRef.current = state.jobs;
    subscriptionsRef.current = state.subscriptions;
  }, [state.jobs, state.subscriptions]);

  // No longer load all jobs on mount - use registration-based loading instead

  const refreshJob = useCallback(async (jobId: string): Promise<JobSummary | null> => {
    // Individual job endpoints may not be available - rely on stream for updates
    log.debug("refreshJob called but relying on SSE stream for updates", { jobId });
    return null;
  }, [log]);

  const fetchJobEvents = useCallback(async (jobId: string, since?: number): Promise<JobEvent[]> => {
    // Individual job events endpoint not available - rely on stream for events
    log.debug("fetchJobEvents called but relying on SSE stream for events", { jobId, since });
    return [];
  }, [log]);

  const registerJob = useCallback((job: JobSummary) => {
    dispatch({ type: "upsert-job", job });
  }, []);

  const deleteJob = useCallback(async (jobId: string): Promise<boolean> => {
    try {
      await apiDeleteJob(jobId);
      // Successful delete
      dispatch({ type: "remove-job", jobId });
      return true;
    } catch (error) {
      // If the server returns 404, treat it as idempotent success (job already gone)
      const e = error as { response?: { status?: number }; message?: string };
      if (e?.response?.status === 404) {
        log.warn("delete returned 404; treating as already-deleted", { jobId });
        dispatch({ type: "remove-job", jobId });
        return true;
      }

      // Other errors - surface and keep in state
      log.error("failed to delete job", { jobId, error });
      dispatch({ type: "set-error", error: e?.message ?? "Failed to delete job" });
      return false;
    }
  }, [log]);

  // Subscription management
  const subscribeToFilter = useCallback((filter: JobFilter) => {
    const key = filterKey(filter);
    log.debug("subscribeToFilter called", { filterKey: key, filter });
    dispatch({ type: "register-filter", filterKey: key, filter });

    // Fetch jobs for this filter if not already cached
    if (!inflightFilterFetch.current.has(key)) {
      const fetchPromise = (async () => {
        try {
          dispatch({ type: "set-filter-loading", filterKey: key, loading: true });
          log.debug("fetching jobs for filter", { filterKey: key, kind: filter.kind });
          // Bound the fetch to avoid pulling large historical lists
          const response = await listJobs(filter.kind, 100);
          const matchingJobs = response.jobs.filter(j => jobMatchesFilter(j, filter));
          log.info("fetched jobs for filter", { filterKey: key, count: matchingJobs.length });
          dispatch({ type: "set-jobs", jobs: matchingJobs });
          dispatch({ type: "set-filter-jobs", filterKey: key, jobIds: matchingJobs.map(j => j.id) });
        } catch (error) {
          log.error("failed to fetch jobs for filter", { filter, error });
        } finally {
          inflightFilterFetch.current.delete(key);
        }
      })();
      inflightFilterFetch.current.set(key, fetchPromise);
    }

    return {
      filterKey: key,
      unsubscribe: () => {
        dispatch({ type: "unregister-filter", filterKey: key });
      },
    };
  }, [log]);

  const handleEvent = useCallback((event: MessageEvent) => {
    const eventType = event.type;
    const data = event.data;
    const eventId = event.lastEventId;

    let payload: { jobId: string; seq: number; ts: string; data?: Record<string, unknown> | null } | null = null;
    try {
      payload = JSON.parse(data);
    } catch (error) {
      log.error("failed to parse SSE payload", { eventType, raw: data, error });
      return;
    }
    if (!payload?.jobId || payload.seq == null) {
      log.warn("received malformed SSE payload", { eventType, payload });
      return;
    }

    log.debug("SSE event received", { 
      eventType, 
      jobId: payload.jobId, 
      eventId,
      status: (payload.data as Record<string, unknown> | null | undefined)?.status 
    });

    if (eventId) {
      const id = Number(eventId);
      if (!Number.isNaN(id)) {
        lastEventIdRef.current = id;
        dispatch({ type: "set-last-event-id", id });
        // Persist to sessionStorage for resume after refresh
        try {
          sessionStorage.setItem('jobhub:lastEventId', String(id));
        } catch (err) {
          // Ignore storage errors
        }
      }
    }

    const jobEvent: JobEvent = {
      jobId: payload.jobId,
      seq: payload.seq,
      ts: payload.ts,
      type: eventType,
      data: payload.data ?? undefined,
    };
    dispatch({ type: "append-events", jobId: jobEvent.jobId, events: [jobEvent] });

    // Note: We don't need to route to subscribers here anymore
    // The reducer handles updating subscription jobs, and components
    // re-render when state.jobs changes

    if (eventType.startsWith("job.")) {
      // Treat SSE as notification-only: append events always, but only
      // upsert job state if the job is already known from an authoritative API fetch.
      if (payload.data) {
        const jobUpdate: Partial<JobSummary> & { id: string } = { id: jobEvent.jobId };
        const data = payload.data as Record<string, unknown>;

        if ('status' in data) jobUpdate.status = data.status as JobStatus;
        if ('startedAt' in data) jobUpdate.startedAt = data.startedAt as string | null;
        if ('finishedAt' in data) jobUpdate.finishedAt = data.finishedAt as string | null;
        if ('result' in data) jobUpdate.result = data.result;
        if ('error' in data) jobUpdate.error = data.error as string | null;

        // For job.created events, also extract createdAt and kind where possible
        if (eventType === 'job.created') {
          if (!('createdAt' in data)) {
            jobUpdate.createdAt = new Date().toISOString();
          } else {
            jobUpdate.createdAt = data.createdAt as string;
          }

          if (!('kind' in data)) {
            if ('payload' in data && data.payload && typeof data.payload === 'object') {
              const payload = data.payload as Record<string, unknown>;
              if ('strategy' in payload || 'template' in payload) jobUpdate.kind = 'backtest';
              else if ('bucket' in payload) jobUpdate.kind = 'bucket-evaluation';
              else if ('sweep' in payload) jobUpdate.kind = 'backtest-sweep';
              else jobUpdate.kind = 'unknown';
            } else {
              jobUpdate.kind = 'unknown';
            }
          } else {
            jobUpdate.kind = data.kind as string;
          }

          if ('payload' in data) jobUpdate.payload = data.payload as Record<string, unknown>;
        }

        const existingJob = jobsRef.current[jobEvent.jobId];
        // Consider the job as known if it exists in the store OR we just inserted a provisional entry
        const isKnownJob = Boolean(existingJob) || provisionalIdsRef.current.has(jobEvent.jobId);
        if (isKnownJob) {
          log.info("updating job from SSE event", { eventType, jobId: jobEvent.jobId, status: jobUpdate.status });
          dispatch({ type: "upsert-job", job: jobUpdate });
        } else {
          // Unknown job id: don't create UI state from SSE alone. For job.created,
          // trigger an authoritative fetch for the matching filter/kind so the
          // API remains the source of truth. For other job.* events, ignore.
          if (eventType === 'job.created') {
            // Ignore obviously stale/historical created events that predate this connection
            // to avoid resurrecting old jobs after refresh.
            let isFreshEvent = true;
            if (jobEvent.ts) {
              const tsMs = Date.parse(jobEvent.ts);
              if (!Number.isNaN(tsMs)) {
                isFreshEvent = tsMs >= sseConnectedAtRef.current - 1000; // allow 1s clock skew
              }
            }

            if (!isFreshEvent) {
              log.debug("skipping provisional creation for stale job.created", { jobId: jobEvent.jobId, ts: jobEvent.ts });
              return;
            }

            const tryFetchForFilter = (filter: JobFilter) => {
              const key = filterKey(filter);
              if (!inflightFilterFetch.current.has(key)) {
                const fetchPromise = (async () => {
                  try {
                    dispatch({ type: "set-filter-loading", filterKey: key, loading: true });
                    const response = await listJobs(filter.kind, 100);
                    const matchingJobs = response.jobs.filter(j => jobMatchesFilter(j, filter));
                    dispatch({ type: "set-jobs", jobs: matchingJobs });
                    dispatch({ type: "set-filter-jobs", filterKey: key, jobIds: matchingJobs.map(j => j.id) });
                  } catch (err) {
                    log.error("failed to fetch jobs for filter", { filter, err });
                  } finally {
                    inflightFilterFetch.current.delete(key);
                  }
                })();
                inflightFilterFetch.current.set(key, fetchPromise);
              }
            };

            // If we inferred a kind, fetch for that filter only; otherwise refresh all registered filters
              if (jobUpdate.kind && jobUpdate.kind !== 'unknown') {
                tryFetchForFilter({ kind: jobUpdate.kind });
              } else {
                for (const [, sub] of subscriptionsRef.current) {
                  tryFetchForFilter(sub.filter);
                }
              }

              log.info("received job.created for unknown id; creating provisional job", { jobId: jobUpdate.id, kind: jobUpdate.kind });
              // Create a minimal provisional job from the SSE event so the UI
              // can reflect the new job immediately. This is a pragmatic
              // compromise: we avoid creating rich job state from SSE alone,
              // but showing a lightweight entry improves UX for freshly
              // created jobs (the authoritative list fetch will reconcile
              // shortly after).
              try {
                const provisional: JobSummary = {
                  id: jobUpdate.id,
                  kind: (jobUpdate.kind as string) || 'unknown',
                  status: (jobUpdate.status as JobStatus) || 'pending',
                  createdAt: jobUpdate.createdAt || new Date().toISOString(),
                  payload: (jobUpdate.payload as Record<string, unknown> | undefined) ?? undefined,
                };
                log.debug("inserting provisional job into store", { jobId: provisional.id });
                dispatch({ type: "upsert-job", job: provisional });
                // Mark this job as provisional now so immediate follow-up events (started/completed)
                // on fast servers update the same entity rather than being ignored as unknown.
                provisionalIdsRef.current.add(provisional.id);
              } catch (err) {
                log.error("failed to create provisional job from SSE", { err, jobId: jobEvent.jobId });
              }
          } else {
            log.debug("ignoring job.* SSE for unknown job id", { eventType, jobId: jobEvent.jobId });
          }
        }
      } else {
        log.warn("job.* event received but no data payload", { eventType, jobId: jobEvent.jobId });
      }
    }

    if (eventType.startsWith("sweep.")) {
      // Instead of calling refreshJob, update job status directly from stream data
      if (payload.data) {
        const jobUpdate: Partial<JobSummary> & { id: string } = { id: jobEvent.jobId };
        const data = payload.data as Record<string, unknown>;
        
        if ('status' in data) jobUpdate.status = data.status as JobStatus;
        if ('startedAt' in data) jobUpdate.startedAt = data.startedAt as string | null;
        if ('finishedAt' in data) jobUpdate.finishedAt = data.finishedAt as string | null;
        if ('result' in data) jobUpdate.result = data.result;
        if ('error' in data) jobUpdate.error = data.error as string | null;
        
        // For sweep.created events, also extract createdAt and kind
        if (eventType === 'sweep.created') {
          if ('createdAt' in data) jobUpdate.createdAt = data.createdAt as string;
          if ('kind' in data) jobUpdate.kind = data.kind as string;
        }
        
        dispatch({ type: "upsert-job", job: jobUpdate });
      }
    }

    if (eventType === "backtest.summary" && payload.data && "result" in payload.data) {
      log.info("received backtest.summary event", { jobId: jobEvent.jobId });
      dispatch({
        type: "upsert-job",
        job: { id: jobEvent.jobId, result: (payload.data as Record<string, unknown>).result, status: "completed" as JobStatus },
      });
    }
    if (eventType === "bucket.summary" && payload.data && "result" in payload.data) {
      log.info("received bucket.summary event", { jobId: jobEvent.jobId });
      dispatch({
        type: "upsert-job",
        job: { id: jobEvent.jobId, result: (payload.data as Record<string, unknown>).result, status: "completed" as JobStatus },
      });
    }
    if (eventType === "backtest.error" && payload.data && "error" in payload.data) {
      log.info("received backtest.error event", { jobId: jobEvent.jobId });
      dispatch({
        type: "upsert-job",
        job: { id: jobEvent.jobId, error: String((payload.data as Record<string, unknown>).error), status: "failed" as JobStatus },
      });
    }
  }, [log]);

  // SSE connection with EventSource and exponential backoff
  useEffect(() => {
    let isMounted = true;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attemptCount = 0;

    // Generate unique connection ID for debugging
    const connectionId = Math.random().toString(36).substring(7);
  log.info(`[${connectionId}] SSE useEffect mounted`);

    // Try to restore lastEventId from sessionStorage
    try {
      const stored = sessionStorage.getItem('jobhub:lastEventId');
      if (stored) {
        const id = Number(stored);
        if (!Number.isNaN(id)) {
          lastEventIdRef.current = id;
        }
      }
    } catch (err) {
      // Ignore storage errors
    }

    const connect = () => {
      if (!isMounted) return;

      log.info(`[${connectionId}] Starting SSE connection`);

      // Clean up previous connection
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }

      const streamUrl = new URL(`/api/v1/jobs/stream`, BASE_URL);
      // Temporarily disabled lastEventId to isolate SSE buffering issue
      // Backend buffers events when lastEventId is provided
      // TODO: Re-enable after backend fixes SSE flushing with lastEventId parameter

      dispatch({ type: "set-status", status: "connecting" });

      try {
        // Create EventSource with credentials
        const es = new EventSource(streamUrl.toString(), {
          withCredentials: true,
        });
        eventSource = es;

        es.onopen = () => {
          log.info(`[${connectionId}] SSE connection established`);
          dispatch({ type: "set-status", status: "open" });
          dispatch({ type: "set-error", error: null });
          // Reset connection timestamp and clear any stale provisional markers on new connection
          sseConnectedAtRef.current = Date.now();
          provisionalIdsRef.current.clear();
          attemptCount = 0; // Reset on successful connection
        };

        // Handle default 'message' events (events without a custom event type)
        es.onmessage = handleEvent;

        // Handle all custom event types - REQUIRED for events with 'event:' field
        const eventTypes = [
          'job.created', 'job.started', 'job.completed', 'job.failed',
          'sweep.created', 'sweep.started', 'sweep.completed', 'sweep.failed',
          'backtest.summary', 'backtest.error',
          'bucket.summary', 'bucket.progress', 'bucket.symbol_completed'
        ];

        // Register listeners for custom event types
        eventTypes.forEach(eventType => {
          es.addEventListener(eventType, handleEvent);
        });

        es.onerror = (error) => {
          log.error(`[${connectionId}] EventSource error`, error);
          dispatch({ type: "set-status", status: "error" });

          // Close current connection
          if (es) {
            es.close();
            eventSource = null;
          }

          // Attempt reconnection with exponential backoff
          if (isMounted) {
            const retryDelay = nextBackoff(attemptCount++, 1000, 30000);
            log.info(`[${connectionId}] reconnecting with backoff`, { attempt: attemptCount, delayMs: retryDelay });
            reconnectTimer = setTimeout(() => {
              connect();
            }, retryDelay);
          }
        };

      } catch (error) {
        log.error(`[${connectionId}] Failed to create EventSource`, error);
        dispatch({ type: "set-status", status: "error" });

        // Attempt reconnection with exponential backoff
        if (isMounted) {
          const retryDelay = nextBackoff(attemptCount++, 1000, 30000);
          log.info(`[${connectionId}] retrying connection with backoff`, { attempt: attemptCount, delayMs: retryDelay });
          reconnectTimer = setTimeout(() => {
            connect();
          }, retryDelay);
        }
      }
    };

    connect();

    return () => {
      log.info(`[${connectionId}] SSE useEffect cleanup`);
      isMounted = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };
  }, [handleEvent, log]);

  const value = useMemo<JobHubContextValue>(() => ({
    ...state,
    refreshJob,
    fetchJobEvents,
    registerJob,
    deleteJob,
    subscribeToFilter,
  }), [state, refreshJob, fetchJobEvents, registerJob, deleteJob, subscribeToFilter]);

  return <JobHubContext.Provider value={value}>{children}</JobHubContext.Provider>;
}

export function useJobHub(): JobHubContextValue {
  const ctx = useContext(JobHubContext);
  if (!ctx) {
    throw new Error("useJobHub must be used within a JobHubProvider");
  }
  return ctx;
}

export function useJob(jobId: string | null | undefined) {
  const { jobs, events } = useJobHub();
  return useMemo(() => {
    if (!jobId) {
      return { job: undefined, events: [] as JobEvent[] };
    }
    return {
      job: jobs[jobId],
      events: events[jobId] ?? [],
    };
  }, [events, jobId, jobs]);
}

/**
 * Subscribe to filtered jobs based on kind.
 * Status and other filtering is handled client-side by components.
 * 
 * @example
 * // Get all backtest jobs
 * const { jobs, loading } = useJobsSubscription({ kind: 'backtest' });
 * 
 * // Get all jobs
 * const { jobs } = useJobsSubscription();
 */
export function useJobsSubscription(filter: JobFilter = {}) {
  const { subscribeToFilter, subscriptions, jobs: allJobs } = useJobHub();

  // Subscribe to filter on mount, unsubscribe on unmount
  // Note: only kind matters for subscriptions, all other filtering is client-side
  useEffect(() => {
    const subscription = subscribeToFilter(filter);
    return () => subscription.unsubscribe();
  }, [subscribeToFilter, filter.kind]);

  // Derive jobs from subscription state
  // Note: no client-side filtering here - components handle all filtering
  return useMemo(() => {
    const key = filterKey(filter);
    const sub = subscriptions.get(key);
    
    if (!sub) {
      return { jobs: [], loading: true };
    }

    const jobs = Array.from(sub.jobs)
      .map(id => allJobs[id])
      .filter((j): j is JobSummary => j !== undefined);

    return {
      jobs,
      loading: sub.loading,
    };
  }, [subscriptions, allJobs, filter.kind]);
}
