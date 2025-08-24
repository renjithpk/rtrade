import type { BacktestResult } from "../market/types";

export type JobStatus = "pending" | "running" | "completed" | "failed" | "cancelled";

export interface JobSummary {
  id: string;
  kind: string;
  status: JobStatus;
  payload?: Record<string, unknown> | null;
  createdAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  result?: unknown;
  error?: string | null;
}

export interface JobEvent {
  jobId: string;
  seq: number;
  ts: string;
  type: string;
  data?: Record<string, unknown> | null;
}

export type JobsListResponse = JobSummary[];

export interface PaginatedJobsResponse {
  jobs: JobSummary[];
  total: number;
  limit: number;
  offset: number;
}

export type JobEventsResponse = JobEvent[];

export interface BacktestJobStatus {
  jobId: string;
  status: JobStatus;
  createdAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  result?: BacktestResult | null;
  error?: string | null;
}
