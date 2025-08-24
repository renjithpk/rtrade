import type { EquityPoint, Trade, Interval, Adjust } from "../market/types";
import type { JobStatus } from "../jobs/types";

export type SweepVariableKind = "range" | "enum";

export interface PositionSizing {
  type: "use_all_capital";
}

export interface SweepVariableBase {
  id: string;
  label: string;
  path: string;
  kind: SweepVariableKind;
  description?: string;
}

export interface SweepRangeVariable extends SweepVariableBase {
  kind: "range";
  start: number;
  end: number;
  step: number;
}

export interface SweepEnumVariable extends SweepVariableBase {
  kind: "enum";
  values: string[];
}

export type SweepVariable = SweepRangeVariable | SweepEnumVariable;

// New table-based parameter types
export interface TableParameter {
  path: string; // JSON path to the parameter (e.g., "fast_length")
  label: string; // Human-readable name
  type: "number" | "string" | "boolean" | "object"; // JSON schema type
  defaultValue: unknown; // Default value from schema
  description?: string; // Description from schema
  min?: number; // Schema constraints
  max?: number;
  step?: number;
  // User-editable values for sweeping
  sweepMin: number;
  sweepMax: number;
  sweepStep: number;
  // Whether this parameter should be swept (if min != max)
  isSweeping: boolean;
}

export type MetricKey =
  | "netProfit"
  | "CAGR"
  | "maxDrawdown"
  | "winRate"
  | "avgTrade"
  | "totalTrades"
  | "profitFactor";

export type ComparisonOperator = ">" | ">=" | "<" | "<=" | "==" | "!=";

export interface MetricFilter {
  id: string;
  metric: MetricKey;
  operator: ComparisonOperator;
  value: number;
}

export interface MetricConfig {
  primary: MetricKey | null;
  tieBreakers: MetricKey[];
  filters: MetricFilter[];
}

export interface SymbolOverride {
  symbol: string;
  start?: string | null;
  end?: string | null;
}

export interface SweepBuilderState {
  strategyTemplate: string | null;
  strategyParamsJson: string;
  tableParameters: TableParameter[]; // New table-based parameters
  variables: SweepVariable[]; // Keep for backward compatibility during transition
  symbol: string; // Single symbol instead of array
  globalStart?: string | null;
  globalEnd?: string | null;
  overrides: SymbolOverride[];
  metrics: MetricConfig;
  jobName: string;
  notes: string;
}

export interface SweepRequest {
  symbol: string;
  interval?: Interval;
  adjust?: Adjust;
  startDate?: string | null;
  endDate?: string | null;
  initialCapital?: number;
  positionSizing?: PositionSizing | null;
  response_tz?: string;
  includeDetails?: boolean;
  topN?: number | null;
  strategy: {
    template: string;
    paramsList: Array<Record<string, unknown>>;
    defaults?: Record<string, unknown>;
  };
}

export interface SweepSummaryEntry {
  rank: number;
  params: Record<string, unknown>;
  metrics?: Record<string, unknown> | null;
}

export interface SweepRun {
  params: Record<string, unknown>;
  metrics?: Record<string, unknown> | null;
  trades?: Trade[] | null;
  equitySeries?: EquityPoint[] | null;
  errors?: string[] | null;
}

export interface SweepResult {
  summary: SweepSummaryEntry[];
  results?: SweepRun[] | null;
}

export interface SweepJobStatus {
  jobId: string;
  status: JobStatus;
  createdAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  result?: SweepResult | null;
  error?: string | null;
}

export type SweepEventKind =
  | "sweep.progress"
  | "sweep.run_completed"
  | "sweep.leaderboard"
  | "sweep.summary"
  | "sweep.error";

export interface SweepProgressEvent {
  kind: SweepEventKind;
  completed?: number;
  total?: number;
  summary?: SweepSummaryEntry[];
  runs?: SweepRun[];
  lastUpdated?: string;
  raw?: Record<string, unknown>;
}
