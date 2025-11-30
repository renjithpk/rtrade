import { useCallback, useMemo, useState } from "react";
import styles from "./SweepWizard.module.css";
import { useStrategies } from "../market/hooks";
import type { StrategyDescriptor } from "../market/types";
import { useJobHub } from "../jobs/JobHubProvider";
import { createSweep } from "./api";
import { METRIC_OPTIONS } from "./constants";
import { extractTableParameters, calculateTableCombinations, generateParameterCombinations } from "./table-utils";
import SweepResultsExplorer from "./SweepResultsExplorer.js";
import { JSONEditor } from "../../components/JSONEditor";
import type {
  MetricConfig,
  MetricFilter,
  MetricKey,
  SweepBuilderState,
  SweepVariable,
  TableParameter,
} from "./types";

const OPERATORS = [">", ">=", "<", "<=", "==", "!="] as const;

const STEPS = [
  { id: "strategy", title: "Strategy" },
  { id: "variables", title: "Parameters" },
  { id: "symbols", title: "Symbols" },
  { id: "metrics", title: "Metrics" },
  { id: "review", title: "Review" },
] as const;

type StepId = (typeof STEPS)[number]["id"];

type StepErrors = Record<StepId, string[]>;

interface LaunchedSweepContext {
  strategy: string | null;
  variables: SweepVariable[];
  metrics: MetricConfig;
  symbol: string;
  totalCombinations: number;
}

const initialState = (): SweepBuilderState => {
  const now = new Date();
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
  return {
    strategyTemplate: null,
    strategyParamsJson: "{}",
    tableParameters: [],
    variables: [],
    symbol: "HDFCBANK.BO", // Single symbol instead of array
    globalStart: toDateInputValue(sixMonthsAgo),
    globalEnd: toDateInputValue(now),
    overrides: [],
    metrics: {
      primary: null,
      tieBreakers: [],
      filters: [],
    },
    jobName: "",
    notes: "",
  };
};

const createId = () => Math.random().toString(36).slice(2, 9);

interface FilterDraft {
  metric: MetricKey;
  operator: typeof OPERATORS[number];
  value: string;
}

export default function SweepWizard() {
  const { strategies, isLoading: strategiesLoading, error: strategiesError } = useStrategies();
  const { registerJob, fetchJobEvents, refreshJob } = useJobHub();
  const [stepIndex, setStepIndex] = useState(0);
  const [state, setState] = useState<SweepBuilderState>(() => initialState());
  const [paramsError, setParamsError] = useState<string | null>(null);
  const [errors, setErrors] = useState<StepErrors>({
    strategy: [],
    variables: [],
    symbols: [],
    metrics: [],
    review: [],
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [launchedJobId, setLaunchedJobId] = useState<string | null>(null);
  const [lastLaunchContext, setLastLaunchContext] = useState<LaunchedSweepContext | null>(null);
  const [showResults, setShowResults] = useState(false);

  const [filterDraft, setFilterDraft] = useState<FilterDraft>(() => ({ metric: "netProfit", operator: ">", value: "0" }));

  const currentStep = STEPS[stepIndex];

  const variableCombinationCount = useMemo(() => calculateTableCombinations(state.tableParameters), [state.tableParameters]);
  const totalCombinations = useMemo(() => {
    return variableCombinationCount;
  }, [variableCombinationCount]);

  const isLastStep = stepIndex === STEPS.length - 1;

  const handleTemplateSelect = useCallback((template: string) => {
    setState((prev) => {
      const descriptor = strategies.find((s) => s.name === template);
      const nextJson = descriptor?.defaultParams
        ? safeStringify(descriptor.defaultParams)
        : "{}";
      const tableParameters = extractTableParameters(descriptor?.paramsSchema, descriptor?.defaultParams);
      return {
        ...prev,
        strategyTemplate: template,
        strategyParamsJson: nextJson,
        tableParameters,
      };
    });
    setParamsError(null);
  }, [strategies]);

  const handleParamsChange = useCallback((value: string) => {
    setState((prev) => ({ ...prev, strategyParamsJson: value }));
    try {
      if (!value.trim()) {
        setParamsError("Parameters required (use {} for empty object)");
        return;
      }
      JSON.parse(value);
      setParamsError(null);
    } catch (error) {
      setParamsError((error as Error).message);
    }
  }, []);

  const handleParameterChange = useCallback((path: string, field: keyof TableParameter, value: unknown) => {
    setState((prev) => ({
      ...prev,
      tableParameters: prev.tableParameters.map((param) => {
        if (param.path !== path) return param;

        const updated = { ...param, [field]: value };

        // Update isSweeping based on whether min != max
        if (field === 'sweepMin' || field === 'sweepMax') {
          updated.isSweeping = updated.sweepMin !== updated.sweepMax;
        }

        return updated;
      }),
    }));
  }, []);



  const handleAddFilter = useCallback(() => {
    if (!filterDraft.value.trim()) return;
    const parsed = Number(filterDraft.value);
    if (!Number.isFinite(parsed)) {
      setErrors((prev) => ({
        ...prev,
        metrics: ["Filter value must be a number"],
      }));
      return;
    }
    const filter: MetricFilter = {
      id: createId(),
      metric: filterDraft.metric,
      operator: filterDraft.operator,
      value: parsed,
    };
    setState((prev) => ({
      ...prev,
      metrics: {
        ...prev.metrics,
        filters: [...prev.metrics.filters, filter],
      },
    }));
    setFilterDraft((prev) => ({ ...prev, value: "0" }));
    setErrors((prev) => ({ ...prev, metrics: [] }));
  }, [filterDraft]);

  const handleRemoveFilter = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      metrics: {
        ...prev.metrics,
        filters: prev.metrics.filters.filter((filter) => filter.id !== id),
      },
    }));
  }, []);

  const goToStep = useCallback((index: number) => {
    if (index < 0 || index >= STEPS.length) return;
    setStepIndex(index);
  }, []);

  const goNext = useCallback(() => {
    const validation = validateStep(STEPS[stepIndex].id, state, paramsError);
    setErrors((prev) => ({ ...prev, [STEPS[stepIndex].id]: validation }));
    if (validation.length > 0) return;
    if (stepIndex < STEPS.length - 1) setStepIndex((idx) => idx + 1);
  }, [paramsError, state, stepIndex]);

  const goPrev = useCallback(() => {
    if (stepIndex > 0) setStepIndex((idx) => idx - 1);
  }, [stepIndex]);

  const handleToggleResults = useCallback(() => {
    if (!launchedJobId) return;
    setShowResults((prev) => !prev);
  }, [launchedJobId]);

  const handleSubmit = useCallback(async () => {
    const validation = validateStep("review", state, paramsError);
    setErrors((prev) => ({ ...prev, review: validation }));
    if (validation.length > 0) {
      setSubmitError("Fix the highlighted issues before launching the sweep.");
      return;
    }

    if (!state.strategyTemplate) {
      setSubmitError("Select a strategy template before launching.");
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      const jobStatus = await createSweep({
        symbol: state.symbol,
        startDate: state.globalStart || undefined,
        endDate: state.globalEnd || undefined,
        strategy: {
          template: state.strategyTemplate!,
          paramsList: generateParameterCombinations(state.tableParameters),
        },
      });

      registerJob({
        id: jobStatus.jobId,
        kind: "sweep",
        status: jobStatus.status,
        payload: {
          strategy: state.strategyTemplate,
          symbol: state.symbol,
          totalCombinations,
        },
        createdAt: jobStatus.createdAt ?? new Date().toISOString(),
        startedAt: jobStatus.startedAt ?? null,
        finishedAt: jobStatus.finishedAt ?? null,
        result: jobStatus.result ?? undefined,
        error: jobStatus.error ?? null,
      });

      void fetchJobEvents(jobStatus.jobId);
      void refreshJob(jobStatus.jobId);

      setLaunchedJobId(jobStatus.jobId);
      setLastLaunchContext({
        strategy: state.strategyTemplate,
        variables: [], // No longer used for the new API
        metrics: cloneMetricConfig(state.metrics),
        symbol: state.symbol,
        totalCombinations,
      });
      setShowResults(true);
      setSubmitSuccess(`Sweep launched! Tracking job ${jobStatus.jobId}`);
    } catch (error) {
      setSubmitError((error as Error).message ?? "Failed to launch sweep");
    } finally {
      setIsSubmitting(false);
    }
  }, [fetchJobEvents, paramsError, refreshJob, registerJob, state, totalCombinations]);

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <h1>Parameter sweep</h1>
        <p className={styles.subtitle}>Configure a batch of strategy runs with parameter variations and multiple symbols.</p>
      </div>
      <div className={styles.progress}>
        {STEPS.map((step, index) => {
          const isActive = index === stepIndex;
          const isComplete = index < stepIndex;
          const stepErrors = errors[step.id];
          return (
            <button
              key={step.id}
              type="button"
              className={`${styles.step} ${isActive ? styles.stepActive : ""} ${isComplete ? styles.stepComplete : ""}`}
              onClick={() => goToStep(index)}
            >
              <span className={styles.stepIndex}>{index + 1}</span>
              <span className={styles.stepTitle}>{step.title}</span>
              {stepErrors?.length > 0 && <span className={styles.stepErrorDot} title="Fix errors before launch">!</span>}
            </button>
          );
        })}
      </div>

      <section className={styles.content}>
        {currentStep.id === "strategy" && (
          <StrategyStep
            strategies={strategies}
            loading={strategiesLoading}
            error={strategiesError}
            state={state}
            paramsError={paramsError}
            onTemplateSelect={handleTemplateSelect}
            onParamsChange={handleParamsChange}
            onJobNameChange={(value) => setState((prev) => ({ ...prev, jobName: value }))}
            onNotesChange={(value) => setState((prev) => ({ ...prev, notes: value }))}
          />
        )}

        {currentStep.id === "variables" && (
          <TableParameterStep
            tableParameters={state.tableParameters}
            errors={errors.variables}
            combinationCount={variableCombinationCount}
            onParameterChange={handleParameterChange}
          />
        )}

                {currentStep.id === "symbols" && (
          <div className={styles.stepContent}>
            <h3>Symbol & Date Range</h3>
            <div className={styles.symbolInput}>
              <label htmlFor="symbol-input">Trading Symbol:</label>
              <input
                id="symbol-input"
                type="text"
                value={state.symbol}
                onChange={(e) => setState((prev) => ({ ...prev, symbol: e.target.value.toUpperCase() }))}
                placeholder="e.g., HDFCBANK.BO"
                className={styles.symbolField}
              />
            </div>
            <div className={styles.dateInputs}>
              <div>
                <label htmlFor="start-date">Start Date:</label>
                <input
                  id="start-date"
                  type="date"
                  value={state.globalStart || ""}
                  onChange={(e) => setState((prev) => ({ ...prev, globalStart: e.target.value || null }))}
                  className={styles.dateField}
                />
              </div>
              <div>
                <label htmlFor="end-date">End Date:</label>
                <input
                  id="end-date"
                  type="date"
                  value={state.globalEnd || ""}
                  onChange={(e) => setState((prev) => ({ ...prev, globalEnd: e.target.value || null }))}
                  className={styles.dateField}
                />
              </div>
            </div>
            {errors.symbols.length > 0 && (
              <div className={styles.errors}>
                {errors.symbols.map((error, i) => (
                  <div key={i} className={styles.error}>
                    {error}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {currentStep.id === "metrics" && (
          <MetricStep
            metrics={state.metrics}
            draft={filterDraft}
            errors={errors.metrics}
            onPrimaryChange={(metric) =>
              setState((prev) => ({
                ...prev,
                metrics: { ...prev.metrics, primary: metric },
              }))
            }
            onToggleTieBreaker={(metric) =>
              setState((prev) => ({
                ...prev,
                metrics: toggleTieBreaker(prev.metrics, metric),
              }))
            }
            onDraftChange={setFilterDraft}
            onAddFilter={handleAddFilter}
            onRemoveFilter={handleRemoveFilter}
          />
        )}

        {currentStep.id === "review" && (
          <ReviewStep
            state={state}
            totalCombinations={totalCombinations}
            submitError={submitError}
            submitSuccess={submitSuccess}
            jobId={launchedJobId}
            resultsVisible={showResults}
            onToggleResults={handleToggleResults}
          />
        )}
      </section>

      <footer className={styles.footer}>
        <div className={styles.comboSummary}>
          <strong>{totalCombinations.toLocaleString()} combinations</strong>
          <span>
            {variableCombinationCount.toLocaleString()} parameter sets
          </span>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.secondaryButton} onClick={goPrev} disabled={stepIndex === 0}>
            Back
          </button>
          {!isLastStep && (
            <button type="button" className={styles.primaryButton} onClick={goNext}>
              Continue
            </button>
          )}
          {isLastStep && (
            <button
              type="button"
              className={styles.primaryButton}
              onClick={handleSubmit}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Launching…" : "Launch sweep"}
            </button>
          )}
        </div>
      </footer>
      {launchedJobId && lastLaunchContext && showResults && (
        <section className={styles.resultsSection}>
          <SweepResultsExplorer
            jobId={launchedJobId}
            expectedRuns={lastLaunchContext.totalCombinations}
            variables={lastLaunchContext.variables}
            metrics={lastLaunchContext.metrics}
            symbols={[lastLaunchContext.symbol]}
            template={lastLaunchContext.strategy ?? undefined}
          />
        </section>
      )}
    </div>
  );
}

interface StrategyStepProps {
  strategies: StrategyDescriptor[];
  loading: boolean;
  error: string | null;
  state: SweepBuilderState;
  paramsError: string | null;
  onTemplateSelect(template: string): void;
  onParamsChange(value: string): void;
  onJobNameChange(value: string): void;
  onNotesChange(value: string): void;
}

function StrategyStep({ strategies, loading, error, state, paramsError, onTemplateSelect, onParamsChange, onJobNameChange, onNotesChange }: StrategyStepProps) {
  return (
    <div className={styles.stepCard}>
      <h2>Strategy template</h2>
      {loading && <p className={styles.info}>Loading strategies…</p>}
      {error && <p className={styles.errorText}>{error}</p>}
      <label className={styles.label}>
        Template
        <select
          className={styles.select}
          value={state.strategyTemplate ?? ""}
          onChange={(event) => onTemplateSelect(event.target.value)}
        >
          <option value="" disabled>
            Select template
          </option>
          {strategies.map((strategy) => (
            <option key={strategy.name} value={strategy.name}>
              {strategy.name}
            </option>
          ))}
        </select>
      </label>

      <label className={styles.label}>
        Base parameters (JSON)
        <JSONEditor
          value={state.strategyParamsJson}
          onChange={onParamsChange}
          placeholder='{"fast": 5, "slow": 13}'
        />
        {paramsError && <span className={styles.errorText}>{paramsError}</span>}
      </label>

      <div className={styles.inlineGrid}>
        <label className={styles.label}>
          Job name (optional)
          <input
            className={styles.input}
            value={state.jobName}
            onChange={(event) => onJobNameChange(event.target.value)}
            placeholder="e.g. Momentum sweep Q1"
          />
        </label>
        <label className={styles.label}>
          Notes
          <textarea
            className={styles.textarea}
            value={state.notes}
            onChange={(event) => onNotesChange(event.target.value)}
            rows={5}
            placeholder="Describe the intent or attach experiment links"
          />
        </label>
      </div>
    </div>
  );
}

interface TableParameterStepProps {
  tableParameters: TableParameter[];
  errors: string[];
  combinationCount: number;
  onParameterChange(path: string, field: keyof TableParameter, value: unknown): void;
}

function TableParameterStep({ tableParameters, errors, combinationCount, onParameterChange }: TableParameterStepProps) {
  return (
    <div className={styles.stepCard}>
      <h2>Parameter sweep configuration</h2>
      <p className={styles.info}>
        Configure which parameters to sweep. Edit min/max values to create ranges. Produces {combinationCount.toLocaleString()} parameter sets.
      </p>
      {errors.length > 0 && (
        <ul className={styles.errorList}>
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}

      {tableParameters.length === 0 ? (
        <p className={styles.muted}>No parameters available. Select a strategy first.</p>
      ) : (
        <div className={styles.tableContainer}>
          <table className={styles.parameterTable}>
            <thead>
              <tr>
                <th>Parameter</th>
                <th>Type</th>
                <th>Min</th>
                <th>Max</th>
                <th>Step</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {tableParameters.map((param) => (
                <tr key={param.path}>
                  <td className={styles.parameterName}>
                    {param.label}
                    <div className={styles.parameterPath}>{param.path}</div>
                  </td>
                  <td className={styles.parameterType}>{param.type}</td>
                  <td>
                    {param.type === 'number' ? (
                      <input
                        type="number"
                        className={styles.tableInput}
                        value={param.sweepMin}
                        onChange={(e) => onParameterChange(param.path, 'sweepMin', parseFloat(e.target.value) || 0)}
                        min={param.min}
                        max={param.max}
                        step={param.step || 1}
                      />
                    ) : (
                      <span className={styles.readonlyValue}>{String(param.defaultValue)}</span>
                    )}
                  </td>
                  <td>
                    {param.type === 'number' ? (
                      <input
                        type="number"
                        className={styles.tableInput}
                        value={param.sweepMax}
                        onChange={(e) => onParameterChange(param.path, 'sweepMax', parseFloat(e.target.value) || 0)}
                        min={param.min}
                        max={param.max}
                        step={param.step || 1}
                      />
                    ) : (
                      <span className={styles.readonlyValue}>{String(param.defaultValue)}</span>
                    )}
                  </td>
                  <td>
                    {param.type === 'number' ? (
                      <input
                        type="number"
                        className={styles.tableInput}
                        value={param.sweepStep}
                        onChange={(e) => onParameterChange(param.path, 'sweepStep', parseFloat(e.target.value) || 0)}
                        min={0}
                        step={param.step || 0.1}
                      />
                    ) : (
                      <span className={styles.readonlyValue}>—</span>
                    )}
                  </td>
                  <td className={styles.parameterDescription} title={param.description}>
                    {param.description || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}



interface MetricStepProps {
  metrics: SweepBuilderState["metrics"];
  draft: FilterDraft;
  errors: string[];
  onPrimaryChange(metric: MetricKey): void;
  onToggleTieBreaker(metric: MetricKey): void;
  onDraftChange(next: FilterDraft): void;
  onAddFilter(): void;
  onRemoveFilter(id: string): void;
}

function MetricStep({ metrics, draft, errors, onPrimaryChange, onToggleTieBreaker, onDraftChange, onAddFilter, onRemoveFilter }: MetricStepProps) {
  return (
    <div className={styles.stepSplit}>
      <div className={styles.stepCard}>
        <h2>Evaluation metrics</h2>
        <p className={styles.info}>Pick the leaderboard metrics used to rank and filter sweep results.</p>
        {errors.length > 0 && (
          <ul className={styles.errorList}>
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        )}
        <label className={styles.label}>
          Primary metric
          <select
            className={styles.select}
            value={metrics.primary ?? ""}
            onChange={(event) => onPrimaryChange(event.target.value as MetricKey)}
          >
            <option value="" disabled>
              Select metric
            </option>
            {METRIC_OPTIONS.map((metric) => (
              <option key={metric.value} value={metric.value}>
                {metric.label}
              </option>
            ))}
          </select>
        </label>
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>Tie breakers</legend>
          <div className={styles.checkboxGroup}>
            {METRIC_OPTIONS.map((metric) => (
              <label key={metric.value} className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={metrics.tieBreakers.includes(metric.value)}
                  onChange={() => onToggleTieBreaker(metric.value)}
                />
                {metric.label}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <aside className={styles.stepCard}>
        <h3>Filters</h3>
        <p className={styles.info}>Optional thresholds applied after each run completes.</p>
        <div className={styles.inlineGridSmall}>
          <label className={styles.label}>
            Metric
            <select
              className={styles.select}
              value={draft.metric}
              onChange={(event) => onDraftChange({ ...draft, metric: event.target.value as MetricKey })}
            >
              {METRIC_OPTIONS.map((metric) => (
                <option key={metric.value} value={metric.value}>
                  {metric.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.label}>
            Operator
            <select
              className={styles.select}
              value={draft.operator}
              onChange={(event) => onDraftChange({ ...draft, operator: event.target.value as FilterDraft["operator"] })}
            >
              {OPERATORS.map((op) => (
                <option key={op} value={op}>
                  {op}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.label}>
            Value
            <input
              className={styles.input}
              type="number"
              value={draft.value}
              onChange={(event) => onDraftChange({ ...draft, value: event.target.value })}
            />
          </label>
        </div>
        <button type="button" className={styles.secondaryButton} onClick={onAddFilter}>
          Add filter
        </button>

        <ul className={styles.filterList}>
          {metrics.filters.map((filter) => (
            <li key={filter.id} className={styles.filterItem}>
              <span>
                {getMetricLabel(filter.metric)} {filter.operator} {filter.value}
              </span>
              <button type="button" className={styles.iconButton} onClick={() => onRemoveFilter(filter.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

interface ReviewStepProps {
  state: SweepBuilderState;
  totalCombinations: number;
  submitError: string | null;
  submitSuccess: string | null;
  jobId: string | null;
  resultsVisible: boolean;
  onToggleResults(): void;
}

function ReviewStep({ state, totalCombinations, submitError, submitSuccess, jobId, resultsVisible, onToggleResults }: ReviewStepProps) {
  return (
    <div className={styles.stepCard}>
      <h2>Review & launch</h2>
      <p className={styles.info}>Confirm the sweep configuration before launching.</p>
      <dl className={styles.reviewList}>
        <div>
          <dt>Strategy</dt>
          <dd>{state.strategyTemplate ?? "—"}</dd>
        </div>
        <div>
          <dt>Dimensions</dt>
          <dd>{state.tableParameters.filter(p => p.type === 'number').length}</dd>
        </div>
        <div>
          <dt>Symbols</dt>
          <dd>{state.symbol || "—"}</dd>
        </div>
        <div>
          <dt>Date range</dt>
          <dd>
            {state.globalStart ?? "—"} → {state.globalEnd ?? "—"}
          </dd>
        </div>
        <div>
          <dt>Primary metric</dt>
          <dd>{state.metrics.primary ? getMetricLabel(state.metrics.primary) : "—"}</dd>
        </div>
        <div>
          <dt>Filters</dt>
          <dd>
            {state.metrics.filters.length === 0
              ? "None"
              : state.metrics.filters
                  .map((filter) => `${getMetricLabel(filter.metric)} ${filter.operator} ${filter.value}`)
                  .join(", ")}
          </dd>
        </div>
        <div>
          <dt>Estimated runs</dt>
          <dd>{totalCombinations.toLocaleString()}</dd>
        </div>
      </dl>
      {submitError && <div className={styles.errorBanner}>{submitError}</div>}
      {submitSuccess && (
        <div className={styles.successBanner}>
          <div className={styles.bannerContent}>
            <span>{submitSuccess}</span>
            {jobId && (
              <div className={styles.bannerActions}>
                <button type="button" className={styles.bannerButton} onClick={onToggleResults}>
                  {resultsVisible ? "Hide results" : "View results"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function validateStep(step: StepId, state: SweepBuilderState, paramsError: string | null): string[] {
  const issues: string[] = [];
  switch (step) {
    case "strategy":
      if (!state.strategyTemplate) issues.push("Select a strategy template.");
      if (paramsError) issues.push("Fix the strategy parameters JSON.");
      break;
    case "variables":
      const sweepingParams = state.tableParameters.filter(p => p.type === 'number' && p.isSweeping);
      if (sweepingParams.length === 0) issues.push("Configure at least one parameter to sweep (set different min/max values).");
      for (const param of sweepingParams) {
        if (param.sweepStep <= 0) issues.push(`${param.label}: step must be greater than zero when min ≠ max.`);
        if (param.sweepMin > param.sweepMax) issues.push(`${param.label}: min must be less than or equal to max.`);
        if (param.min !== undefined && param.sweepMin < param.min) issues.push(`${param.label}: min cannot be less than schema minimum (${param.min}).`);
        if (param.max !== undefined && param.sweepMax > param.max) issues.push(`${param.label}: max cannot be greater than schema maximum (${param.max}).`);
      }
      break;
    case "symbols":
      if (!state.symbol.trim()) issues.push("Select a symbol.");
      if (state.globalStart && state.globalEnd && state.globalStart > state.globalEnd) {
        issues.push("Global start date must be before end date.");
      }
      for (const override of state.overrides) {
        if (override.start && override.end && override.start > override.end) {
          issues.push(`${override.symbol}: override start must be before end.`);
        }
      }
      break;
    case "metrics":
      if (!state.metrics.primary) issues.push("Select a primary metric.");
      break;
    case "review":
      if (!state.strategyTemplate) issues.push("Strategy template missing.");
      if (paramsError) issues.push("Fix strategy parameters JSON.");
      const reviewSweepingParams = state.tableParameters.filter(p => p.type === 'number' && p.isSweeping);
      if (reviewSweepingParams.length === 0) issues.push("Configure at least one parameter to sweep (set different min/max values).");
      if (!state.symbol.trim()) issues.push("Select a symbol.");
      if (!state.metrics.primary) issues.push("Pick a primary metric.");
      break;
    default:
      break;
  }
  return issues;
}

function safeStringify(value: unknown) {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "{}";
  }
}

function toDateInputValue(date: Date) {
  const iso = date.toISOString();
  return iso.slice(0, 10);
}



function cloneMetricConfig(metrics: MetricConfig): MetricConfig {
  return {
    primary: metrics.primary,
    tieBreakers: [...metrics.tieBreakers],
    filters: metrics.filters.map((filter) => ({ ...filter })),
  };
}

function toggleTieBreaker(metrics: SweepBuilderState["metrics"], metric: MetricKey) {
  const exists = metrics.tieBreakers.includes(metric);
  return {
    ...metrics,
    tieBreakers: exists
      ? metrics.tieBreakers.filter((m) => m !== metric)
      : [...metrics.tieBreakers, metric],
  };
}

function getMetricLabel(metric: MetricKey) {
  const option = METRIC_OPTIONS.find((opt) => opt.value === metric);
  return option?.label ?? metric;
}




