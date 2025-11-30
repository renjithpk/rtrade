// TypeScript types for bucket entities and operations
// Generated from OpenAPI schema - matches backend API exactly

import type { JobStatus } from '../jobs/types';

// ========== Core API Schemas ==========

export interface Metrics {
  netProfit: number;
  maxDrawdown?: number | null;
  winRate?: number | null;
  totalTrades: number;
  avgTrade?: number | null;
  winTrades?: number | null;
  lossTrades?: number | null;
  largestWin?: number | null;
  largestLoss?: number | null;
  CAGR?: number | null;
}

export interface BucketStrategySpec {
  template: string;
  params?: Record<string, any>;
}

export interface BucketAllocationConfig {
  method?: string; // Pattern: ^[a-z0-9_\-]+$ (e.g., equal_weight, custom)
  topN?: number | null; // Minimum: 1, default: 3
  weights?: Record<string, number> | null; // Optional explicit weights when method=custom
}

export interface BucketAllocationDecision {
  symbol: string;
  weight: number;
  metrics?: Metrics | null;
}

export interface Bucket {
  id: string;
  name: string;
  symbols?: string[]; // List of symbols in the bucket
  strategy?: BucketStrategySpec | null; // Optional strategy template used during evaluation
  allocation: BucketAllocationConfig;
  notes?: string | null;
  createdAt: string; // ISO 8601 datetime
  updatedAt: string; // ISO 8601 datetime
}

export interface BucketCreate {
  id: string; // Pattern: ^[A-Za-z0-9_\-]+$, minLength: 1
  name: string; // minLength: 1
  symbols?: string[];
  strategy?: BucketStrategySpec | null;
  allocation?: BucketAllocationConfig;
  notes?: string | null;
}

export interface BucketUpdate {
  name?: string | null; // minLength: 1
  symbols?: string[] | null;
  strategy?: BucketStrategySpec | null;
  allocation?: BucketAllocationConfig | null;
  notes?: string | null;
}

// ========== Evaluation Schemas ==========

export interface BucketEvaluationRequest {
  startDate?: string | null; // ISO 8601 datetime
  endDate?: string | null; // ISO 8601 datetime
  interval?: 'tick' | '1m' | '5m' | '15m' | '30m' | '60m' | '90m' | '1h' | '1d' | '5d' | '1wk' | '1mo' | '3mo'; // default: 1d
  adjust?: 'none' | 'split' | 'div' | 'all'; // default: split
  initialCapital?: number; // minimum: 0, default: 100000
  positionSizing?: any | null; // Reference to PositionSizing schema
  includeDetails?: boolean; // default: false
  topN?: number | null; // minimum: 1
  response_tz?: string | null; // default: "Asia/Kolkata"
  strategyOverride?: BucketStrategySpec | null;
  symbolsOverride?: string[] | null;
  allocationOverride?: BucketAllocationConfig | null;
}

export interface BucketEvaluationSummaryEntry {
  rank: number;
  symbol: string;
  metrics?: Metrics | null;
}

export interface EquityPoint {
  ts: string; // ISO 8601 datetime
  equity: number;
}

export interface Trade {
  id: string;
  entryTs: string; // ISO 8601 datetime
  exitTs?: string | null; // ISO 8601 datetime
  entryPrice: number;
  exitPrice?: number | null;
  size: number;
  pnl?: number | null;
  side?: 'long' | 'short';
  status?: 'open' | 'closed' | 'stopped' | 'cancelled';
  entry_commission?: number | null;
  exit_commission?: number | null;
  total_commission?: number | null;
}

export interface BucketSymbolEvaluation {
  symbol: string;
  metrics?: Metrics | null;
  trades?: Trade[] | null;
  equitySeries?: EquityPoint[] | null;
  errors?: string[] | null;
}

export interface BucketEvaluationResult {
  bucketId: string;
  totalSymbols: number;
  completed: number;
  summary: BucketEvaluationSummaryEntry[];
  results?: BucketSymbolEvaluation[] | null;
  requestedTopN?: number | null;
  includeDetails?: boolean; // default: false
  allocation?: BucketAllocationDecision[] | null;
}

export interface BucketEvaluationJobStatus {
  jobId: string;
  status: JobStatus;
  createdAt: string; // ISO 8601 datetime
  startedAt?: string | null; // ISO 8601 datetime
  finishedAt?: string | null; // ISO 8601 datetime
  result?: BucketEvaluationResult | null;
  error?: string | null;
}

// ========== UI-Specific Types ==========

export interface BucketFormData extends Omit<BucketCreate, 'allocation'> {
  allocation: Required<BucketAllocationConfig>;
}

export interface BucketListItem {
  id: string;
  name: string;
  symbolCount: number;
  lastEvaluated?: string;
  performance?: {
    netProfit: number;
    maxDrawdown?: number;
    winRate?: number;
    totalTrades: number;
    CAGR?: number;
  };
}

export interface BucketEvaluationStatus {
  jobId?: string;
  status: 'idle' | 'pending' | 'running' | 'completed' | 'failed';
  progress?: number;
  error?: string;
}

// ========== Component Props ==========

export interface AllocationEditorProps {
  allocation: BucketAllocationConfig;
  symbols: string[];
  onChange: (allocation: BucketAllocationConfig) => void;
}

export interface StrategyEditorProps {
  strategy: BucketStrategySpec | null;
  onChange: (strategy: BucketStrategySpec | null) => void;
}

export interface BucketEvaluationProps {
  bucket: Bucket;
  onEvaluate: (request: BucketEvaluationRequest) => Promise<string>; // Returns jobId
}

export interface RecommendationViewerProps {
  result: BucketEvaluationResult;
  onPromoteToBucket?: (allocation: BucketAllocationDecision[]) => void;
}