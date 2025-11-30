import { http } from "../../lib/http";
import type { JobEventsResponse, JobSummary, PaginatedJobsResponse } from "./types";

export async function listJobs(kind?: string, limit?: number, offset?: number): Promise<PaginatedJobsResponse> {
  const response = await http.get<JobSummary[]>(`/api/v1/jobs`, {
    params: { kind, limit, offset },
  });

  // For now, assume we get all jobs and implement client-side pagination
  // In a real implementation, the backend should return pagination metadata
  return {
    jobs: response.data,
    total: response.data.length,
    limit: limit || response.data.length,
    offset: offset || 0,
  };
}

export async function getJob(jobId: string): Promise<JobSummary> {
  const response = await http.get<JobSummary>(`/api/v1/jobs/${jobId}`);
  return response.data;
}

export async function listJobEvents(jobId: string, since?: number, limit = 100): Promise<JobEventsResponse> {
  const response = await http.get<JobEventsResponse>(`/api/v1/jobs/${jobId}/events`, {
    params: { since, limit },
  });
  return response.data;
}

export async function deleteJob(jobId: string): Promise<void> {
  await http.delete(`/api/v1/jobs/${jobId}`);
}
