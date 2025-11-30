// Bucket evaluation page - Research section  
// Handles bucket testing, performance analysis, recommendations
import { useState, useEffect } from 'react';
import { useQueryState, stringCodec, numberCodec, boolCodec, type Codec } from '../../lib/useQueryState';
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { useBuckets, useBucketEvaluation, useBucketEvaluationResults } from './hooks';
import { useJob } from '../jobs/JobHubProvider';
import PortfolioEquityChart from '../../components/charts/PortfolioEquityChart';
import { BucketEditModal } from './BucketEditModal';
import type { 
  Bucket, 
  BucketCreate,
  BucketEvaluationRequest, 
  BucketEvaluationResult, 
  BucketEvaluationSummaryEntry,
  BucketAllocationDecision 
} from './types';
import styles from './BucketEvaluationPage.module.css';

interface BucketEvaluationPageProps {
  // Future: may accept bucket ID from URL params
}

export function BucketEvaluationPage(_props: BucketEvaluationPageProps) {
  const { buckets, loading: bucketsLoading, updateBucket } = useBuckets();
  // URL-driven state for bucket evaluation page
  const defaultStartDate = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const defaultEndDate = new Date().toISOString().split('T')[0];

  const [selectedBucketId, setSelectedBucketId] = useQueryState<string>('be.bucket', '', stringCodec(''));
  // codec for optional ISO date strings (string | undefined)
  const optionalStringCodec = (fallback?: string): Codec<string | undefined> => ({
    encode: (v?: string) => (v ? v : null),
    decode: (s: string | null) => (s ?? fallback)
  });

  const [startQ, setStartQ] = useQueryState<string | undefined>('be.start', defaultStartDate, optionalStringCodec(defaultStartDate));
  const [endQ, setEndQ] = useQueryState<string | undefined>('be.end', defaultEndDate, optionalStringCodec(defaultEndDate));
  const [intervalQ, setIntervalQ] = useQueryState<string>('be.interval', '1d', stringCodec('1d'));
  const [adjustQ, setAdjustQ] = useQueryState<string>('be.adjust', 'split', stringCodec('split'));
  const [initialCapitalQ, setInitialCapitalQ] = useQueryState<number>('be.capital', 100000, numberCodec(100000));
  // additional URL-backed options
  const [topNQ, setTopNQ] = useQueryState<number>('be.topN', 5, numberCodec(5));
  const [includeDetailsQ, setIncludeDetailsQ] = useQueryState<boolean>('be.includeDetails', true, boolCodec(true));
  const [jobQ] = useQueryState<string>('be.job', '', stringCodec(''));

  const [selectedBucket, setSelectedBucket] = useState<Bucket | null>(null);
  const [tempBucket, setTempBucket] = useState<Bucket | null>(null); // For "Try it" functionality
  const [editingBucket, setEditingBucket] = useState<Bucket | null>(null); // For modal
  const [evaluationRequest, setEvaluationRequest] = useState<BucketEvaluationRequest>(() => ({
    interval: intervalQ as any || '1d',
    adjust: adjustQ as any || 'split',
    initialCapital: initialCapitalQ || 100000,
    includeDetails: includeDetailsQ ?? true, // Enable to get equity time series for chart
    topN: topNQ || 5,
    startDate: startQ || defaultStartDate,
    endDate: endQ || defaultEndDate
  }));
  const [currentJobId, setCurrentJobId] = useState<string | null>(null);
  const [evaluationResults, setEvaluationResults] = useState<BucketEvaluationResult | null>(null);
  const [liveProgress, setLiveProgress] = useState<{
    completed: number;
    total: number;
    currentSymbol?: string;
    summary: BucketEvaluationSummaryEntry[];
    allocation?: BucketAllocationDecision[] | null;
  } | null>(null);

  // Use temp bucket for evaluation if it exists, otherwise use selected bucket
  const bucketForEvaluation = tempBucket || selectedBucket;

  // Derive selectedBucket from selectedBucketId when buckets load
  useEffect(() => {
    if (!selectedBucketId) {
      setSelectedBucket(null);
      return;
    }
    const found = buckets.find(b => b.id === selectedBucketId) ?? null;
    setSelectedBucket(found);
  }, [selectedBucketId, buckets]);
  const { triggerEvaluation, loading: evaluating } = useBucketEvaluation(bucketForEvaluation?.id || '');
  const { results, fetchResults } = useBucketEvaluationResults();
  const { job: currentJob, events: jobEvents } = useJob(currentJobId);



  // Handle real-time bucket evaluation events
  useEffect(() => {
    if (!currentJobId || !jobEvents.length) {
      return;
    }

    // Process the latest events
    for (const event of jobEvents) {
      if (event.type === 'bucket.progress') {
        const data = event.data as { completed: number; total: number; currentSymbol?: string };
        setLiveProgress(prev => prev ? { 
          ...prev, 
          completed: data.completed, 
          total: data.total, 
          currentSymbol: data.currentSymbol 
        } : {
          completed: data.completed,
          total: data.total,
          currentSymbol: data.currentSymbol,
          summary: []
        });
      } else if (event.type === 'bucket.summary') {
        const data = event.data as { completed: number; total: number; summary: BucketEvaluationSummaryEntry[] };
        setLiveProgress(prev => prev ? { 
          ...prev, 
          completed: data.completed, 
          total: data.total,
          summary: data.summary 
        } : {
          completed: data.completed,
          total: data.total,
          summary: data.summary
        });
      } else if (event.type === 'bucket.recommendation') {
        const data = event.data as { recommendation: { selected: BucketAllocationDecision[] } };
        setLiveProgress(prev => prev ? { 
          ...prev, 
          allocation: data.recommendation.selected 
        } : null);
      }
    }

  }, [jobEvents, currentJob, currentJobId]);

  // Check job completion when job status or progress changes
  useEffect(() => {
    if (!currentJobId) {
      return;
    }

    // Check completion either via job status or live progress
    const statusCompleted = currentJob?.status === 'completed';
    const progressCompleted = liveProgress && liveProgress.completed === liveProgress.total;
    const hasJobId = !!currentJobId;
    
    const isCompleted = statusCompleted || progressCompleted;
    
    if (isCompleted && hasJobId) {
      fetchResults(currentJobId, currentJob?.result as BucketEvaluationResult | null);
      setCurrentJobId(null);
      setLiveProgress(null);
    }
  }, [currentJob, liveProgress, currentJobId, fetchResults]);

  // Prevent body scrolling when modal is open
  useEffect(() => {
    if (editingBucket) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }

    // Cleanup on unmount
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [editingBucket]);

  // Update evaluation results when they change
  useEffect(() => {
    if (results) {
      setEvaluationResults(results);
    }
  }, [results]);

  // If be.job is present in URL, fetch and display its results (do not auto-run)
  useEffect(() => {
    if (!jobQ) return;
    // set current job id so job events (if any) attach and live progress can show
    setCurrentJobId(jobQ || null);
    // fetch persisted results for the job and show them
    void fetchResults(jobQ).catch(err => {
      // fetchResults handles internal errors; just log to console for visibility
      // eslint-disable-next-line no-console
      console.error('Failed to fetch job results for be.job', jobQ, err);
    });
  }, [jobQ, fetchResults]);

  const handleStartEvaluation = async () => {
    if (!selectedBucket) return;

    // Close any open modal
    setEditingBucket(null);

    // If tempBucket is present, override bucket data in evaluationRequest
    let request = { ...evaluationRequest };
    if (tempBucket) {
      request = {
        ...request,
        symbolsOverride: tempBucket.symbols,
        strategyOverride: tempBucket.strategy,
        allocationOverride: tempBucket.allocation
      };
    }

    try {
      const job = await triggerEvaluation(request);
      setCurrentJobId(job.jobId);
      setEvaluationResults(null);
      setLiveProgress(null);
    } catch (err) {
      console.error('Failed to start bucket evaluation:', err);
    }
  };

  const handleNavigateToBucket = (bucketId: string) => {
    // Navigate to bucket management page
    window.location.href = `/portfolio/buckets#${bucketId}`;
  };

  const handleEditBucket = (bucket: Bucket) => {
    setEditingBucket(bucket);
  };

  const handleSaveBucket = async (bucketData: BucketCreate) => {
    if (!editingBucket) return;
    
    try {
      await updateBucket(editingBucket.id, {
        name: bucketData.name,
        symbols: bucketData.symbols,
        strategy: bucketData.strategy,
        allocation: bucketData.allocation,
        notes: bucketData.notes
      });
      
      // Update the selected bucket in the list
      setSelectedBucket(prev => prev?.id === editingBucket.id ? { ...prev, ...bucketData } : prev);
      setEditingBucket(null);
    } catch (err) {
      console.error('Failed to update bucket:', err);
      alert('Failed to update bucket. Please try again.');
    }
  };

  // Sync evaluationRequest into query params so the URL reflects current controls
  useEffect(() => {
    if (!evaluationRequest) return;
    setIntervalQ(evaluationRequest.interval || '1d');
    setAdjustQ(evaluationRequest.adjust || 'split');
    setStartQ(evaluationRequest.startDate ?? undefined);
    setEndQ(evaluationRequest.endDate ?? undefined);
    setInitialCapitalQ(evaluationRequest.initialCapital || 100000);
    setTopNQ(evaluationRequest.topN || 5);
    setIncludeDetailsQ(evaluationRequest.includeDetails ?? true);
  }, [evaluationRequest, setIntervalQ, setAdjustQ, setStartQ, setEndQ, setInitialCapitalQ]);

  const handleTryBucket = (bucketData: BucketCreate) => {
    if (!editingBucket) return;
    
    // Create a temporary bucket for testing
    const tempBucketData: Bucket = {
      ...editingBucket,
      name: bucketData.name,
      symbols: bucketData.symbols,
      strategy: bucketData.strategy,
      allocation: bucketData.allocation || {
        method: 'equal_weight',
        topN: 3
      },
      notes: bucketData.notes
    };
    
    setTempBucket(tempBucketData);
    setSelectedBucket(editingBucket); // Keep original as selected for reference
    setEditingBucket(null);
  };

  if (bucketsLoading) {
    return (
      <div className={styles.container}>
        <div className={styles.loading}>Loading buckets...</div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>Bucket Evaluation</h1>
        <p className={styles.subtitle}>
          Test bucket performance, analyze recommendations, and optimize allocation strategies
        </p>
      </div>

      {/* Top Controls Bar */}
      <div className={styles.topControls}>
        <BucketSelector
          buckets={buckets}
          selectedBucket={selectedBucket}
          tempBucket={tempBucket}
          onSelectBucket={(b) => {
            // update canonical URL-backed selected bucket id
            setSelectedBucketId(b.id);
            // clear any temp bucket when selecting a bucket
            setTempBucket(null);
          }}
          onEditBucket={handleEditBucket}
        />
        
        {selectedBucket && (
          <EvaluationControls
            request={evaluationRequest}
            onChange={setEvaluationRequest}
            onStartEvaluation={handleStartEvaluation}
            loading={evaluating}
            disabled={!selectedBucket}
          />
        )}
      </div>

      <div className={styles.content}>
        <div className={styles.mainContent}>
          {evaluationResults ? (
            <EvaluationResults 
              results={evaluationResults} 
              bucket={selectedBucket || undefined}
              onNavigateToBucket={handleNavigateToBucket}
              initialCapital={evaluationRequest.initialCapital || 100000}
            />
          ) : !selectedBucket ? (
            <div className={styles.emptyState}>
              <h3>Select a bucket to evaluate</h3>
              <p>Choose a bucket from the list to run performance analysis and view recommendations.</p>
              {buckets.length === 0 && (
                <p>
                  <a href="/portfolio/buckets" className={styles.link}>
                    Create your first bucket
                  </a> to get started.
                </p>
              )}
            </div>
          ) : (currentJobId && liveProgress) ? (
            <EvaluationResults 
              results={{
                summary: liveProgress.summary,
                allocation: liveProgress.allocation,
                totalSymbols: liveProgress.total,
                completed: liveProgress.completed,
                bucketId: selectedBucket.id
              }} 
              bucket={selectedBucket}
              onNavigateToBucket={handleNavigateToBucket}
              initialCapital={evaluationRequest.initialCapital || 100000}
            />
          ) : (
            <div className={styles.emptyState}>
              <h3>Ready to evaluate "{selectedBucket?.name || 'Bucket'}"</h3>
              <p>Configure your evaluation parameters and click "Start Evaluation" to analyze performance.</p>
            </div>
          )}
        </div>
      </div>

      {/* Bucket Edit Modal */}
      {editingBucket && (
        <BucketEditModal
          bucket={editingBucket}
          onSave={handleSaveBucket}
          onTry={handleTryBucket}
          onCancel={() => setEditingBucket(null)}
          loading={false}
          mode="test"
        />
      )}
    </div>
  );
}

// Bucket selector component
interface BucketSelectorProps {
  buckets: Bucket[];
  selectedBucket: Bucket | null;
  tempBucket: Bucket | null;
  onSelectBucket: (bucket: Bucket) => void;
  onEditBucket: (bucket: Bucket) => void;
}

function BucketSelector({ buckets, selectedBucket, tempBucket, onSelectBucket, onEditBucket }: BucketSelectorProps) {
  return (
    <div className={styles.bucketSelector}>
      <h3 className={styles.sectionTitle}>Available Buckets</h3>
      {buckets.length === 0 ? (
        <div className={styles.noBuckets}>
          <p>No buckets available.</p>
          <a href="/portfolio/buckets" className={styles.link}>
            Create a bucket first
          </a>
        </div>
      ) : (
        <div className={styles.bucketList}>
          {buckets.map(bucket => {
            const isSelected = selectedBucket?.id === bucket.id;
            const hasTempChanges = tempBucket && tempBucket.id === bucket.id;
            
            return (
              <button
                key={bucket.id}
                onClick={() => {
                  if (selectedBucket?.id === bucket.id) {
                    // If already selected, open edit modal
                    onEditBucket(bucket);
                  } else {
                    // Otherwise, select the bucket
                    onSelectBucket(bucket);
                  }
                }}
                className={`${styles.bucketItem} ${isSelected ? styles.selected : ''} ${hasTempChanges ? styles.tempModified : ''}`}
              >
                <div className={styles.bucketName}>
                  {bucket.name}
                  {hasTempChanges && <span className={styles.tempIndicator}> (Modified)</span>}
                  {isSelected && <span className={styles.selectedIndicator}> (Selected)</span>}
                </div>
                <div className={styles.bucketMeta}>
                  {bucket.symbols?.length || 0} symbols
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Evaluation controls component
interface EvaluationControlsProps {
  request: BucketEvaluationRequest;
  onChange: (request: BucketEvaluationRequest) => void;
  onStartEvaluation: () => void;
  loading?: boolean;
  disabled?: boolean;
}

function EvaluationControls({ 
  request, 
  onChange, 
  onStartEvaluation, 
  loading, 
  disabled 
}: EvaluationControlsProps) {
  const updateRequest = (updates: Partial<BucketEvaluationRequest>) => {
    onChange({ ...request, ...updates });
  };

  return (
    <div className={styles.evaluationControls}>
      <h3 className={styles.sectionTitle}>Evaluation Parameters</h3>
      
      <div className={styles.controlsGrid}>
        <div className={styles.controlGroup}>
          <label htmlFor="interval">Data Interval:</label>
          <select
            id="interval"
            value={request.interval}
            onChange={(e) => updateRequest({ interval: e.target.value as any })}
          >
            <option value="1d">Daily</option>
            <option value="1h">Hourly</option>
            <option value="15m">15 Minutes</option>
            <option value="5m">5 Minutes</option>
          </select>
        </div>

        <div className={styles.controlGroup}>
          <label htmlFor="initialCapital">Initial Capital:</label>
          <input
            id="initialCapital"
            type="number"
            min="1000"
            step="1000"
            value={request.initialCapital || 100000}
            onChange={(e) => updateRequest({ initialCapital: parseInt(e.target.value) })}
          />
        </div>

        <div className={styles.controlGroup}>
          <label htmlFor="topN">Top N Symbols:</label>
          <input
            id="topN"
            type="number"
            min="1"
            max="20"
            value={request.topN || 5}
            onChange={(e) => updateRequest({ topN: parseInt(e.target.value) })}
          />
        </div>

        <div className={styles.controlGroup}>
          <label htmlFor="startDate">Start Date (optional):</label>
          <DatePicker
            id="startDate"
            selected={request.startDate ? new Date(request.startDate) : null}
            onChange={(date: Date | null) => updateRequest({ 
              startDate: date ? date.toISOString() : undefined 
            })}
            placeholderText="Select start date"
            dateFormat="MM/dd/yyyy"
            className="field__input"
            isClearable
            maxDate={request.endDate ? new Date(request.endDate) : undefined}
            popperPlacement="bottom-start"
            showPopperArrow={false}
          />
        </div>

        <div className={styles.controlGroup}>
          <label htmlFor="endDate">End Date (optional):</label>
          <DatePicker
            id="endDate"
            selected={request.endDate ? new Date(request.endDate) : null}
            onChange={(date: Date | null) => updateRequest({ 
              endDate: date ? date.toISOString() : undefined 
            })}
            placeholderText="Select end date"
            dateFormat="MM/dd/yyyy"
            className="field__input"
            isClearable
            minDate={request.startDate ? new Date(request.startDate) : undefined}
            popperPlacement="bottom-end"
            showPopperArrow={false}
          />
        </div>
      </div>

      <div className={styles.controlGroup}>
        <label>
          <input
            type="checkbox"
            checked={request.includeDetails || false}
            onChange={(e) => updateRequest({ includeDetails: e.target.checked })}
          />
          Include detailed results & equity charts
        </label>
      </div>

      <button 
        className={styles.evaluateButton}
        onClick={onStartEvaluation}
        disabled={disabled || loading}
      >
        {loading ? 'Starting Evaluation...' : 'Start Evaluation'}
      </button>
    </div>
  );
}



// Helper functions for enhanced metrics
interface PortfolioMetrics {
  totalNetProfit: number;
  totalTrades: number;
  averageWinRate: number;
  maxDrawdown: number;
  portfolioCagr: number;
  sharpeRatio?: number;
  profitFactor?: number;
}



function calculatePortfolioMetrics(results: BucketEvaluationResult): PortfolioMetrics {
  const allocation = results.allocation || [];
  
  const totalNetProfit = allocation.reduce((sum, entry) => 
    sum + (entry.metrics?.netProfit || 0), 0
  );
  
  const totalTrades = allocation.reduce((sum, entry) => 
    sum + (entry.metrics?.totalTrades || 0), 0
  );
  
  const avgWinRate = allocation.length > 0 ? 
    allocation.reduce((sum, entry) => sum + (entry.metrics?.winRate || 0), 0) / allocation.length 
    : 0;
  
  const maxDrawdown = Math.max(
    ...allocation.map(entry => entry.metrics?.maxDrawdown || 0)
  );
  
  const weightedCagr = allocation.reduce((sum, entry) => 
    sum + (entry.metrics?.CAGR || 0) * entry.weight, 0
  );
  
  // Calculate profit factor (gross profit / gross loss)
  const profitFactor = calculateProfitFactor(allocation);
  
  return {
    totalNetProfit,
    totalTrades,
    averageWinRate: avgWinRate,
    maxDrawdown,
    portfolioCagr: weightedCagr,
    profitFactor
  };
}





function calculateProfitFactor(allocation: BucketAllocationDecision[]): number {
  // Simple profit factor calculation - would need more detailed trade data for accuracy
  const totalProfit = allocation.reduce((sum, entry) => {
    const profit = entry.metrics?.netProfit || 0;
    return sum + (profit > 0 ? profit : 0);
  }, 0);
  
  const totalLoss = Math.abs(allocation.reduce((sum, entry) => {
    const profit = entry.metrics?.netProfit || 0;
    return sum + (profit < 0 ? profit : 0);
  }, 0));
  
  return totalLoss > 0 ? totalProfit / totalLoss : 0;
}



// Evaluation results component
interface EvaluationResultsProps {
  results: BucketEvaluationResult;
  bucket?: Bucket;
  onNavigateToBucket: (bucketId: string) => void;
  initialCapital: number;
}

function EvaluationResults({ results, bucket, onNavigateToBucket, initialCapital }: EvaluationResultsProps) {
  // Calculate portfolio-level metrics for summary
  const portfolioMetrics = calculatePortfolioMetrics(results);

  return (
    <div className={styles.evaluationResults}>
      <div className={styles.resultsHeader}>
        <h3 className={styles.sectionTitle}>
          Evaluation Results{bucket ? `: "${bucket.name}"` : ''}
        </h3>
        <div className={styles.headerActions}>
          <button 
            className={styles.exportButton}
            onClick={() => {/* TODO: Implement export */}}
          >
            Export Results
          </button>
          {bucket && (
            <button 
              className={styles.manageBucketButton}
              onClick={() => onNavigateToBucket(bucket.id)}
            >
              Manage Bucket
            </button>
          )}
        </div>
      </div>

      {/* Portfolio Summary */}
      <div className={styles.portfolioSummary}>
        <div className={styles.summaryMetric}>
          <span className={styles.metricLabel}>Total Symbols:</span>
          <span className={styles.metricValue}>{results.totalSymbols}</span>
        </div>
        <div className={styles.summaryMetric}>
          <span className={styles.metricLabel}>Portfolio Profit:</span>
          <span className={`${styles.metricValue} ${portfolioMetrics.totalNetProfit >= 0 ? styles.positive : styles.negative}`}>
            ${portfolioMetrics.totalNetProfit.toLocaleString()}
          </span>
        </div>
        <div className={styles.summaryMetric}>
          <span className={styles.metricLabel}>Portfolio CAGR:</span>
          <span className={`${styles.metricValue} ${portfolioMetrics.portfolioCagr >= 0 ? styles.positive : styles.negative}`}>
            {(portfolioMetrics.portfolioCagr * 100).toFixed(1)}%
          </span>
        </div>
        <div className={styles.summaryMetric}>
          <span className={styles.metricLabel}>Avg Win Rate:</span>
          <span className={styles.metricValue}>
            {(portfolioMetrics.averageWinRate * 100).toFixed(1)}%
          </span>
        </div>
        <div className={styles.summaryMetric}>
          <span className={styles.metricLabel}>Max Drawdown:</span>
          <span className={`${styles.metricValue} ${styles.negative}`}>
            -{(portfolioMetrics.maxDrawdown * 100).toFixed(1)}%
          </span>
        </div>
      </div>

      {/* Comprehensive Symbol Metrics Table */}
      {results.summary && results.summary.length > 0 && (
        <EnhancedSymbolMetricsTable 
          summary={results.summary} 
          allocation={results.allocation}
        />
      )}

      {/* Portfolio Equity Curve Chart */}
      {(() => {
        const hasAllocation = results.allocation && results.allocation.length > 0;
        const hasResults = results.results && results.results.length > 0;
        
        return hasAllocation && hasResults && results.allocation && results.results ? (
          <PortfolioEquityChart 
            allocationResults={results.allocation}
            symbolDetails={results.results}
            initialCapital={initialCapital}
          />
        ) : (
          <div style={{ padding: '20px', border: '1px dashed #ccc', margin: '20px 0', textAlign: 'center' }}>
            <p>📊 Portfolio Equity Chart</p>
            <p style={{ color: '#666', fontSize: '14px' }}>
              {!results.allocation || results.allocation.length === 0 
                ? "No allocation results available"
                : !results.results 
                  ? `Detailed results not available (includeDetails: ${results.includeDetails}) - ensure 'Include Details' is enabled`
                  : "No symbol evaluation data available"
              }
            </p>
            <details style={{ marginTop: '10px', fontSize: '12px', textAlign: 'left' }}>
              <summary>Debug Info</summary>
              <pre style={{ fontSize: '10px', overflow: 'auto' }}>
                {JSON.stringify({
                  hasAllocation,
                  hasResults,
                  allocationLength: results.allocation?.length,
                  resultsLength: results.results?.length,
                  includeDetails: results.includeDetails,
                  resultKeys: Object.keys(results)
                }, null, 2)}
              </pre>
            </details>
          </div>
        );
      })()}
    </div>
  );
}

// Enhanced Symbol Metrics Table component
interface EnhancedSymbolMetricsTableProps {
  summary: BucketEvaluationSummaryEntry[];
  allocation?: BucketAllocationDecision[] | null;
}

function EnhancedSymbolMetricsTable({ summary, allocation }: EnhancedSymbolMetricsTableProps) {
  const [sortField, setSortField] = useState<string>('rank');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Sort data based on current sort field and direction
  const sortedSummary = [...summary].sort((a, b) => {
    let aVal: number | string = 0;
    let bVal: number | string = 0;

    switch (sortField) {
      case 'rank':
        aVal = a.rank;
        bVal = b.rank;
        break;
      case 'symbol':
        aVal = a.symbol;
        bVal = b.symbol;
        break;
      case 'netProfit':
        aVal = a.metrics?.netProfit || 0;
        bVal = b.metrics?.netProfit || 0;
        break;
      case 'totalTrades':
        aVal = a.metrics?.totalTrades || 0;
        bVal = b.metrics?.totalTrades || 0;
        break;
      case 'winRate':
        aVal = a.metrics?.winRate || 0;
        bVal = b.metrics?.winRate || 0;
        break;
      case 'maxDrawdown':
        aVal = a.metrics?.maxDrawdown || 0;
        bVal = b.metrics?.maxDrawdown || 0;
        break;
      case 'cagr':
        aVal = a.metrics?.CAGR || 0;
        bVal = b.metrics?.CAGR || 0;
        break;
      case 'weight':
        const aAlloc = allocation?.find(al => al.symbol === a.symbol);
        const bAlloc = allocation?.find(al => al.symbol === b.symbol);
        aVal = aAlloc?.weight || 0;
        bVal = bAlloc?.weight || 0;
        break;
      default:
        aVal = a.rank;
        bVal = b.rank;
    }

    if (typeof aVal === 'string' && typeof bVal === 'string') {
      return sortDirection === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
    } else {
      return sortDirection === 'asc' ? Number(aVal) - Number(bVal) : Number(bVal) - Number(aVal);
    }
  });

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection(field === 'rank' ? 'asc' : 'desc'); // Default to desc for most metrics
    }
  };

  const getSortIcon = (field: string) => {
    if (sortField !== field) return '↕️';
    return sortDirection === 'asc' ? '↑' : '↓';
  };

  return (
    <div className={styles.metricsTableContainer}>
      <div className={styles.tableHeader}>
        <h4 className={styles.tableTitle}>Symbol Performance Metrics</h4>
        <div className={styles.tableControls}>
          <span className={styles.tableInfo}>
            {summary.length} symbols • {allocation?.length || 0} allocated
          </span>
        </div>
      </div>

      <div className={styles.tableWrapper}>
        <table className={styles.metricsTable}>
          <thead>
            <tr>
              <th onClick={() => handleSort('rank')} className={styles.sortableHeader}>
                Rank {getSortIcon('rank')}
              </th>
              <th onClick={() => handleSort('symbol')} className={styles.sortableHeader}>
                Symbol {getSortIcon('symbol')}
              </th>
              <th onClick={() => handleSort('netProfit')} className={styles.sortableHeader}>
                Net Profit {getSortIcon('netProfit')}
              </th>
              <th onClick={() => handleSort('cagr')} className={styles.sortableHeader}>
                CAGR {getSortIcon('cagr')}
              </th>
              <th onClick={() => handleSort('totalTrades')} className={styles.sortableHeader}>
                Trades {getSortIcon('totalTrades')}
              </th>
              <th onClick={() => handleSort('winRate')} className={styles.sortableHeader}>
                Win Rate {getSortIcon('winRate')}
              </th>
              <th onClick={() => handleSort('maxDrawdown')} className={styles.sortableHeader}>
                Max DD {getSortIcon('maxDrawdown')}
              </th>
              <th className={styles.header}>
                Avg Trade
              </th>
              <th className={styles.header}>
                Largest Win
              </th>
              <th className={styles.header}>
                Largest Loss
              </th>
              <th onClick={() => handleSort('weight')} className={styles.sortableHeader}>
                Weight {getSortIcon('weight')}
              </th>
              <th className={styles.header}>
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {sortedSummary.map(entry => {
              const allocationEntry = allocation?.find(a => a.symbol === entry.symbol);
              const isAllocated = !!allocationEntry;
              const metrics = entry.metrics;
              
              return (
                <tr key={entry.symbol} className={`${styles.tableRow} ${isAllocated ? styles.allocatedRow : ''}`}>
                  {/* Rank */}
                  <td className={styles.rankCell}>
                    <div className={`${styles.rankBadge} ${entry.rank <= 3 ? styles.topRank : ''}`}>
                      #{entry.rank}
                    </div>
                  </td>
                  
                  {/* Symbol */}
                  <td className={styles.symbolCell}>
                    <div className={styles.symbolName}>{entry.symbol}</div>
                  </td>
                  
                  {/* Net Profit */}
                  <td className={styles.numberCell}>
                    <span className={`${styles.profitValue} ${(metrics?.netProfit || 0) >= 0 ? styles.positive : styles.negative}`}>
                      {metrics?.netProfit ? `$${metrics.netProfit.toLocaleString()}` : 'N/A'}
                    </span>
                  </td>
                  
                  {/* CAGR */}
                  <td className={styles.numberCell}>
                    <span className={`${styles.cagrValue} ${(metrics?.CAGR || 0) >= 0 ? styles.positive : styles.negative}`}>
                      {metrics?.CAGR ? `${(metrics.CAGR * 100).toFixed(1)}%` : 'N/A'}
                    </span>
                  </td>
                  
                  {/* Total Trades */}
                  <td className={styles.numberCell}>
                    {metrics?.totalTrades || 0}
                  </td>
                  
                  {/* Win Rate */}
                  <td className={styles.numberCell}>
                    <span className={styles.winRateValue}>
                      {metrics?.winRate ? `${(metrics.winRate * 100).toFixed(1)}%` : 'N/A'}
                    </span>
                  </td>
                  
                  {/* Max Drawdown */}
                  <td className={styles.numberCell}>
                    <span className={`${styles.drawdownValue} ${styles.negative}`}>
                      {metrics?.maxDrawdown ? `-${(metrics.maxDrawdown * 100).toFixed(1)}%` : 'N/A'}
                    </span>
                  </td>
                  
                  {/* Average Trade */}
                  <td className={styles.numberCell}>
                    <span className={`${(metrics?.avgTrade || 0) >= 0 ? styles.positive : styles.negative}`}>
                      {metrics?.avgTrade ? `$${metrics.avgTrade.toFixed(2)}` : 'N/A'}
                    </span>
                  </td>
                  
                  {/* Largest Win */}
                  <td className={styles.numberCell}>
                    <span className={styles.positive}>
                      {metrics?.largestWin ? `$${metrics.largestWin.toFixed(2)}` : 'N/A'}
                    </span>
                  </td>
                  
                  {/* Largest Loss */}
                  <td className={styles.numberCell}>
                    <span className={styles.negative}>
                      {metrics?.largestLoss ? `$${Math.abs(metrics.largestLoss).toFixed(2)}` : 'N/A'}
                    </span>
                  </td>
                  
                  {/* Weight */}
                  <td className={styles.numberCell}>
                    {allocationEntry ? (
                      <span className={styles.weightValue}>
                        {(allocationEntry.weight * 100).toFixed(1)}%
                      </span>
                    ) : (
                      <span className={styles.noWeight}>-</span>
                    )}
                  </td>
                  
                  {/* Status */}
                  <td className={styles.statusCell}>
                    {isAllocated ? (
                      <span className={styles.allocatedBadge}>✓ Allocated</span>
                    ) : (
                      <span className={styles.notAllocatedBadge}>Not Selected</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      
      <div className={styles.tableFooter}>
        <div className={styles.legend}>
          <div className={styles.legendItem}>
            <div className={`${styles.legendColor} ${styles.allocatedColor}`}></div>
            <span>Allocated to Portfolio</span>
          </div>
          <div className={styles.legendItem}>
            <div className={`${styles.legendColor} ${styles.notAllocatedColor}`}></div>
            <span>Not Selected</span>
          </div>
        </div>
      </div>
    </div>
  );
}

