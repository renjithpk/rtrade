import { useEffect, useMemo, useState, useRef } from "react";
import { useJob, useJobHub } from "../jobs/JobHubProvider";
import type { JobEvent, JobSummary } from "../jobs/types";
import { getSweep } from "./api";
import type {
  SweepJobStatus,
  SweepResult,
  SweepRun,
  SweepSummaryEntry,
} from "./types";

interface SweepProgressSummary {
  summary: SweepSummaryEntry[] | null;
  runs: SweepRun[];
  completedRuns: number | null;
  totalRuns: number | null;
  lastUpdated?: string;
}

export interface UseSweepJobResult {
  job?: JobSummary;
  status?: JobSummary["status"];
  summary: SweepSummaryEntry[];
  runs: SweepRun[];
  progress: {
    completed: number | null;
    total: number | null;
  };
  lastUpdated?: string;
  error: string | null;
  isLoading: boolean;
}

export function useSweepJob(jobId: string | null | undefined): UseSweepJobResult {
  const { fetchJobEvents, refreshJob } = useJobHub();
  const { job, events } = useJob(jobId);
  const [snapshot, setSnapshot] = useState<SweepJobStatus | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollingInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    if (!jobId) {
      setSnapshot(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    const load = async () => {
      try {
        const status = await getSweep(jobId);
        if (!cancelled) {
          setSnapshot(status);
        }
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message ?? "Failed to load sweep status");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void fetchJobEvents(jobId);
    void refreshJob(jobId);
    void load();

    return () => {
      cancelled = true;
    };
  }, [fetchJobEvents, jobId, refreshJob]);

  useEffect(() => {
    if (!jobId) return;
    if (!job?.status) return;
    if (snapshot?.status === job.status) return;

    let cancelled = false;
    const sync = async () => {
      try {
        const status = await getSweep(jobId);
        if (!cancelled) {
          setSnapshot(status);
        }
      } catch (err) {
        if (!cancelled) {
          setError((err as Error).message ?? "Failed to refresh sweep status");
        }
      }
    };

    void sync();

    return () => {
      cancelled = true;
    };
  }, [job?.status, jobId, snapshot?.status]);

  // Poll for updates when job is running
  useEffect(() => {
    if (!jobId) return;
    const currentStatus = job?.status ?? snapshot?.status;
    if (currentStatus !== "running") return;

    const poll = async () => {
      if (pollingInFlightRef.current) return;
      pollingInFlightRef.current = true;

      try {
        const latestStatus = await getSweep(jobId);
        setSnapshot(latestStatus);
        void refreshJob(jobId);
      } catch (err) {
        setError((err as Error).message ?? "Failed to poll sweep status");
      } finally {
        pollingInFlightRef.current = false;
      }
    };

    const interval = window.setInterval(poll, 2000); // Poll every 2 seconds

    return () => {
      window.clearInterval(interval);
      pollingInFlightRef.current = false;
    };
  }, [jobId, job?.status, snapshot?.status, refreshJob]);

  const parsedEvents = useMemo(() => parseSweepEvents(events), [events]);

  const snapshotResult = snapshot?.result ?? extractSweepResult(job?.result);

  const summary = parsedEvents.summary ?? snapshotResult?.summary ?? [];
  const runs = mergeRuns(snapshotResult?.results, parsedEvents.runs);

  const completedDerived = Math.max(
    parsedEvents.completedRuns ?? 0,
    runs.length,
    snapshotResult?.summary?.length ?? 0
  );
  const totalDerived = parsedEvents.totalRuns ?? null;

  const status = job?.status ?? snapshot?.status;
  const lastUpdatedCandidate = parsedEvents.lastUpdated ?? snapshot?.finishedAt ?? snapshot?.startedAt;
  const lastUpdated = typeof lastUpdatedCandidate === "string" ? lastUpdatedCandidate : undefined;

  const ready = summary.length > 0 || runs.length > 0;

  return {
    job,
    status,
    summary,
    runs,
    progress: {
      completed: ready || parsedEvents.completedRuns != null ? completedDerived : null,
      total: totalDerived,
    },
    lastUpdated,
    error,
    isLoading: isLoading && !ready,
  };
}

function parseSweepEvents(events: JobEvent[]): SweepProgressSummary {
  let summary: SweepSummaryEntry[] | null = null;
  const runs: SweepRun[] = [];
  const seenRuns = new Set<string>();
  let completed: number | null = null;
  let total: number | null = null;
  let lastUpdated: string | undefined;

  for (const event of events) {
    if (!event.type.startsWith("sweep.")) continue;
    const data = event.data ?? undefined;
    if (event.type === "sweep.progress" && data) {
      const completedValue = toNumber((data as Record<string, unknown>).completed);
      const totalValue = toNumber((data as Record<string, unknown>).total);
      if (completedValue != null) {
        completed = Math.max(completed ?? 0, completedValue);
      }
      if (totalValue != null) {
        total = totalValue;
      }
      lastUpdated = event.ts;
      continue;
    }

    if (event.type === "sweep.run_completed" && data) {
      const run = toSweepRun(data);
      if (run) {
        const key = stableStringify(run.params);
        if (!seenRuns.has(key)) {
          runs.push(run);
          seenRuns.add(key);
        }
      }
      const completedValue = toNumber((data as Record<string, unknown>).completed);
      const totalValue = toNumber((data as Record<string, unknown>).total);
      if (completedValue != null) {
        completed = Math.max(completed ?? 0, completedValue);
      } else {
        completed = Math.max(completed ?? 0, runs.length);
      }
      if (totalValue != null) {
        total = totalValue;
      }
      lastUpdated = event.ts;
      continue;
    }

    if ((event.type === "sweep.leaderboard" || event.type === "sweep.summary") && data) {
      const rawSummary = (data as Record<string, unknown>).summary;
      if (Array.isArray(rawSummary)) {
        summary = coerceSummaryEntries(rawSummary);
      }
      const rawRuns = (data as Record<string, unknown>).runs;
      if (Array.isArray(rawRuns)) {
        const parsedRuns = coerceSweepRuns(rawRuns);
        for (const run of parsedRuns) {
          const key = stableStringify(run.params);
          if (!seenRuns.has(key)) {
            runs.push(run);
            seenRuns.add(key);
          }
        }
        completed = Math.max(completed ?? 0, runs.length);
      }
      const completedValue = toNumber((data as Record<string, unknown>).completed);
      const totalValue = toNumber((data as Record<string, unknown>).total);
      if (completedValue != null) {
        completed = Math.max(completed ?? 0, completedValue);
      }
      if (totalValue != null) {
        total = totalValue;
      }
      lastUpdated = event.ts;
      continue;
    }

    if (event.type === "sweep.error") {
      lastUpdated = event.ts;
    }
  }

  return {
    summary,
    runs,
    completedRuns: completed,
    totalRuns: total,
    lastUpdated,
  };
}

function mergeRuns(base: SweepRun[] | null | undefined, fromEvents: SweepRun[]): SweepRun[] {
  const merged: SweepRun[] = [];
  const seen = new Set<string>();
  const add = (run: SweepRun) => {
    const key = stableStringify(run.params);
    if (seen.has(key)) return;
    merged.push(run);
    seen.add(key);
  };

  if (base) {
    for (const run of base) add(run);
  }
  for (const run of fromEvents) add(run);

  return merged;
}

function extractSweepResult(result: unknown): SweepResult | null {
  if (!isPlainObject(result)) return null;
  const rawSummary = (result as Record<string, unknown>).summary;
  if (!Array.isArray(rawSummary)) return null;
  const summary = coerceSummaryEntries(rawSummary);
  const rawRuns = (result as Record<string, unknown>).results;
  const runs = Array.isArray(rawRuns) ? coerceSweepRuns(rawRuns) : null;
  return { summary: summary ?? [], results: runs };
}

function coerceSummaryEntries(entries: unknown[]): SweepSummaryEntry[] {
  const parsed: SweepSummaryEntry[] = [];
  for (const entry of entries) {
    if (!isPlainObject(entry)) continue;
    const rank = (entry as Record<string, unknown>).rank;
    const params = (entry as Record<string, unknown>).params;
    const metrics = (entry as Record<string, unknown>).metrics;
    if (typeof rank !== "number" || !isPlainObject(params)) continue;
    parsed.push({
      rank,
      params: params as Record<string, unknown>,
      metrics: isPlainObject(metrics) ? (metrics as unknown as SweepSummaryEntry["metrics"]) : null,
    });
  }
  return parsed;
}

function coerceSweepRuns(runs: unknown[]): SweepRun[] {
  const parsed: SweepRun[] = [];
  for (const run of runs) {
    if (!isPlainObject(run)) continue;
    const params = (run as Record<string, unknown>).params;
    if (!isPlainObject(params)) continue;
    parsed.push({
      params: params as Record<string, unknown>,
      metrics: isPlainObject((run as Record<string, unknown>).metrics)
        ? ((run as Record<string, unknown>).metrics as unknown as SweepRun["metrics"])
        : null,
      trades: Array.isArray((run as Record<string, unknown>).trades)
        ? ((run as Record<string, unknown>).trades as SweepRun["trades"])
        : null,
      equitySeries: Array.isArray((run as Record<string, unknown>).equitySeries)
        ? ((run as Record<string, unknown>).equitySeries as SweepRun["equitySeries"])
        : null,
      errors: Array.isArray((run as Record<string, unknown>).errors)
        ? ((run as Record<string, unknown>).errors as string[])
        : null,
    });
  }
  return parsed;
}

function toSweepRun(data: Record<string, unknown> | null | undefined): SweepRun | null {
  if (!isPlainObject(data)) return null;
  const params = (data as Record<string, unknown>).params;
  if (!isPlainObject(params)) return null;
  return {
    params: params as Record<string, unknown>,
    metrics: isPlainObject((data as Record<string, unknown>).metrics)
      ? ((data as Record<string, unknown>).metrics as unknown as SweepRun["metrics"])
      : null,
    trades: Array.isArray((data as Record<string, unknown>).trades)
      ? ((data as Record<string, unknown>).trades as SweepRun["trades"])
      : null,
    equitySeries: Array.isArray((data as Record<string, unknown>).equitySeries)
      ? ((data as Record<string, unknown>).equitySeries as SweepRun["equitySeries"])
      : null,
    errors: Array.isArray((data as Record<string, unknown>).errors)
      ? ((data as Record<string, unknown>).errors as string[])
      : null,
  };
}

function stableStringify(value: unknown): string {
  const normalize = (val: unknown): unknown => {
    if (isPlainObject(val)) {
      const sorted: Record<string, unknown> = {};
      for (const key of Object.keys(val).sort()) {
        sorted[key] = normalize((val as Record<string, unknown>)[key]);
      }
      return sorted;
    }
    if (Array.isArray(val)) {
      return val.map((item) => normalize(item));
    }
    return val;
  };
  return JSON.stringify(normalize(value));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value != null && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}
