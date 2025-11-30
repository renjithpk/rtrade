import { http } from "../../lib/http";
import type { SweepJobStatus, SweepRequest } from "./types";

export async function createSweep(req: SweepRequest): Promise<SweepJobStatus> {
  const response = await http.post<SweepJobStatus>("/api/v1/backtest/sweeps", req);
  return response.data;
}

export async function getSweep(jobId: string): Promise<SweepJobStatus> {
  const response = await http.get<SweepJobStatus>(`/api/v1/backtest/sweeps/${jobId}`);
  return response.data;
}
