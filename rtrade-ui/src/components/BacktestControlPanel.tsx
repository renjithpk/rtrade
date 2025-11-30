import { useCallback, useMemo, useState, useEffect } from "react";
import styles from "../pages/BacktestPage.module.css";
import SymbolSelector from "./SymbolSelector";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import Form from "@rjsf/core";
import type { IChangeEvent } from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";
import type {
  Interval,
  Adjust,
  StrategyTemplate,
  StrategyParams
} from "../features/market/types";
import logger from "../lib/logger";

type QuickRange = "1M" | "3M" | "6M" | "YTD" | "1Y" | "MAX";

// New compact API types
type BacktestControlsValue = {
  symbol: string;
  interval: Interval;
  adjust: Adjust;
  startDate: Date | null;
  endDate: Date | null;
  strategyTemplate: StrategyTemplate;
  strategyParams: StrategyParams;
  initialCapital: number;
};

type BacktestControlsData = {
  strategyTemplates: StrategyTemplate[];
  strategyMetaByTemplate?: Record<string, {
    schema?: Record<string, unknown>;
    uiSchema?: Record<string, unknown>;
    defaults?: Record<string, unknown>;
    description?: string;
  }>;
};

type BacktestControlsStatus = {
  isRunning: boolean;
  label?: string | null;
  errorMessage?: string | null;
  badge?: string | null;
  canRun?: boolean;
};

type BacktestControlsActions = {
  onChange?: (next: Partial<BacktestControlsValue>) => void;
  onRun?: () => void;
  onStop?: () => void;
  onExport?: () => void;
  onQuickRange?: (range: QuickRange) => void;
};

type BacktestControlsOptions = {
  canExport?: boolean;
  showDebug?: boolean;
  className?: string;
  indicators?: {
    options: Array<{ id: string; name: string }>;
    selectedId: string;
    disabled?: boolean;
    onChangeSelected: (id: string) => void;
    onAdd: () => void;
  } | null;
};

interface BacktestControlPanelProps {
  value: BacktestControlsValue;
  data: BacktestControlsData;
  status?: BacktestControlsStatus;
  actions?: BacktestControlsActions;
  options?: BacktestControlsOptions;
}

export default function BacktestControlPanel({
  value: valueProp,
  data: dataProp,
  status: statusProp,
  actions: actionsProp,
  options: optionsProp,
}: BacktestControlPanelProps) {
  const log = useMemo(() => logger.ns("BacktestControlPanel"), []);

  // Resolve props (new API only)
  const value = valueProp;
  const data = dataProp ?? { strategyTemplates: [], strategyMetaByTemplate: {} };
  const status: BacktestControlsStatus = {
    isRunning: statusProp?.isRunning ?? false,
    label: statusProp?.label ?? null,
    errorMessage: statusProp?.errorMessage ?? null,
    badge: statusProp?.badge ?? null,
    canRun: statusProp?.canRun,
  };
  const actions: BacktestControlsActions = actionsProp ?? {};
  const options: BacktestControlsOptions = optionsProp ?? {};

  // Helpers to apply changes via new API, with legacy fallback for each field
  const applyChange = useCallback((patch: Partial<BacktestControlsValue>) => {
    actions.onChange?.(patch);
  }, [actions]);

  // Helper to filter out legacy stake parameter from strategy params
  const filterOutStake = useCallback((params: StrategyParams): StrategyParams => {
    if (!params || typeof params !== 'object') return params;
    const { stake, ...filtered } = params as StrategyParams & { stake?: unknown };
    if (stake !== undefined) {
      log.debug("filtered out legacy stake parameter from strategy params", { stake });
    }
    return filtered;
  }, [log]);

  // Debug helper to clear URL-encoded strategy params/template so the URL
  // no longer contains `bt.template` / `bt.params`. This intentionally avoids
  // any use of localStorage — the URL is the single source of truth.
  const clearAllSavedParams = useCallback(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const hadTemplate = params.has('bt.template');
      const hadParams = params.has('bt.params');
      params.delete('bt.template');
      params.delete('bt.params');
      const newSearch = params.toString();
      const newUrl = newSearch ? `${window.location.pathname}?${newSearch}` : window.location.pathname;
      window.history.replaceState({}, document.title, newUrl);
      log.info('cleared bt.* query params', { hadTemplate, hadParams });
      if (hadTemplate || hadParams) {
        alert('✅ Cleared URL strategy template and params (bt.template, bt.params)');
      } else {
        alert('ℹ️ No bt.template or bt.params found in the current URL');
      }
    } catch (e) {
      log.error('failed to clear bt.* URL params', e);
      alert('⚠️ Failed to clear URL parameters');
    }
  }, [log]);

  // Show HUD only when explicitly requested via query param ?debug=1
  const showDebugHud = useMemo(() => {
    if (options.showDebug !== undefined) return !!options.showDebug;
    // Legacy: fall back to URL param
    if (typeof window === 'undefined') return false;
    try {
      return new URLSearchParams(window.location.search).get('debug') === '1';
    } catch {
      return false;
    }
  }, [options.showDebug]);

  const intervals: Interval[] = ["1m", "5m", "15m", "1h", "1d", "1wk"];

  const strategyTemplates: StrategyTemplate[] = useMemo(() => (data.strategyTemplates ?? []) as StrategyTemplate[], [data]);

  // Debug log strategies
  useEffect(() => {
    log.debug('BacktestControlPanel strategies', {
      strategiesCount: data.strategyTemplates?.length ?? 0,
      strategyTemplatesCount: strategyTemplates.length
    });
  }, [data, strategyTemplates, log]);

  // Helper: infer a minimal JSON schema from defaults when server schema isn't present
  const inferSchemaFromDefaults = useCallback((defaults: Record<string, unknown> | undefined) => {
    if (!defaults || typeof defaults !== 'object') return { type: 'object', properties: {} } as Record<string, unknown>;
    const properties: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(defaults)) {
      const val = v as unknown;
      let t: string | null = null;
      if (val === null || val === undefined) {
        t = 'string';
      } else if (Array.isArray(val)) {
        const first = val[0];
        const itemType = first === undefined || first === null ? 'string' : typeof first === 'number' ? 'number' : typeof first === 'boolean' ? 'boolean' : 'string';
        t = 'array';
        properties[k] = { type: 'array', items: { type: itemType } };
        continue;
      } else if (typeof val === 'number') {
        t = 'number';
      } else if (typeof val === 'boolean') {
        t = 'boolean';
      } else if (typeof val === 'object') {
        t = 'object';
      } else {
        t = 'string';
      }

      properties[k] = { type: t };
    }

    return {
      type: 'object',
      properties,
    } as Record<string, unknown>;
  }, []);

  // Return a schema for a given template: server-provided or inferred from defaults
  const getSchemaForTemplate = useCallback((tpl: string | undefined) => {
    if (!tpl) return null;
    const meta = data.strategyMetaByTemplate?.[tpl];
    if (meta && meta.schema && typeof meta.schema === 'object') return meta.schema as Record<string, unknown>;
    const defs = meta?.defaults as Record<string, unknown> | undefined;
    const inferred = inferSchemaFromDefaults(defs);
    return inferred ?? { type: 'object', properties: {} } as Record<string, unknown>;
  }, [data, inferSchemaFromDefaults]);

  const activeStrategySchema = useMemo(() => getSchemaForTemplate(value.strategyTemplate ?? ''), [getSchemaForTemplate, value.strategyTemplate]);
  const activeStrategyUiSchema = useMemo(() => (data.strategyMetaByTemplate?.[value.strategyTemplate]?.uiSchema ?? undefined), [data, value.strategyTemplate]);

  const isStrategyParamsValid = useMemo(() => {
    if (!activeStrategySchema) return true;
    const required = Array.isArray((activeStrategySchema as any)?.required) ? (activeStrategySchema as any).required as string[] : [];
    if (!required.length) return true;
    const params = (value.strategyParams || {}) as Record<string, unknown>;
    return required.every((key) => {
      const value = params[key];
      if (value === undefined || value === null) return false;
      if (typeof value === 'string' && value.trim() === '') return false;
      return true;
    });
  }, [activeStrategySchema, value.strategyParams]);

  const paramsSummary = useMemo(() => {
    if (!isStrategyParamsValid) return "Missing required values";
    const params = (value.strategyParams ?? {}) as Record<string, unknown>;
    const keys = Object.keys(params);
    if (keys.length === 0) return "Defaults";
    if (keys.length <= 3) return keys.join(", ");
    return `${keys.slice(0, 3).join(", ")} +${keys.length - 3} more`;
  }, [value.strategyParams, isStrategyParamsValid]);

  const paramsSummaryFull = useMemo(() => {
    try {
      return JSON.stringify(value.strategyParams ?? {}, null, 2);
    } catch {
      return "{}";
    }
  }, [value.strategyParams]);

  const [isParamsModalOpen, setParamsModalOpen] = useState(false);
  const [paramsFormData, setParamsFormData] = useState<Record<string, unknown>>({});
  const [deferredOpenRequested, setDeferredOpenRequested] = useState(false);

  const openParamsModal = useCallback(() => {
    if (!value.strategyTemplate || value.strategyTemplate === '') {
      log.info('openParamsModal: no template selected; deferring open until template is set');
      setParamsFormData((value.strategyParams || {}) as Record<string, unknown>);
      setDeferredOpenRequested(true);
      return;
    }

    const rawDefaults = (data.strategyMetaByTemplate?.[value.strategyTemplate]?.defaults as Record<string, unknown> | undefined) ?? {};
    const defaults = filterOutStake(rawDefaults as StrategyParams);
    const hasCurrent = value.strategyParams && Object.keys(value.strategyParams as Record<string, unknown>).length > 0;
    const rawCurrent = (hasCurrent ? value.strategyParams : rawDefaults) as Record<string, unknown>;
    const current = filterOutStake(rawCurrent as StrategyParams);

    log.debug('opening params modal', {
      template: value.strategyTemplate,
      currentKeys: Object.keys(current as Record<string, unknown>),
      defaultsKeys: Object.keys(defaults as Record<string, unknown>)
    });
    setParamsFormData(current as Record<string, unknown>);
    setParamsModalOpen(true);
  }, [data, value.strategyTemplate, value.strategyParams, filterOutStake, log]);

  const closeParamsModal = useCallback(() => {
    setParamsModalOpen(false);
  }, []);

  useEffect(() => {
    if (!deferredOpenRequested) return;
    if (activeStrategySchema) {
      log.info('deferred open: schema now available, opening modal', { template: value.strategyTemplate });
      setParamsModalOpen(true);
      setDeferredOpenRequested(false);
      return;
    }

    const t = setTimeout(() => {
      log.warn('deferred open: timeout reached, opening modal without schema', { template: value.strategyTemplate });
      setParamsModalOpen(true);
      setDeferredOpenRequested(false);
    }, 1000);

    return () => clearTimeout(t);
  }, [deferredOpenRequested, activeStrategySchema, value.strategyTemplate, log]);

  const resetParamsToDefaults = useCallback(() => {
    const rawDefaults = (data.strategyMetaByTemplate?.[value.strategyTemplate]?.defaults as Record<string, unknown> | undefined) ?? {};
    const defaults = filterOutStake(rawDefaults as StrategyParams);
    log.debug("reset params to defaults", {
      template: value.strategyTemplate,
      defaultKeys: Object.keys(defaults as Record<string, unknown>)
    });
    setParamsFormData(defaults as Record<string, unknown>);
  }, [data, value.strategyTemplate, filterOutStake, log]);

  const handleParamsSubmit = useCallback((evt: IChangeEvent<unknown>) => {
    const rawParams = evt.formData as Record<string, unknown>;
    const filtered = filterOutStake(rawParams as StrategyParams);
    log.debug("save params", {
      template: value.strategyTemplate,
      keys: Object.keys(filtered)
    });
    applyChange({ strategyParams: filtered });
    setParamsModalOpen(false);
  }, [filterOutStake, value.strategyTemplate, applyChange]);

  const handleStrategyTemplateChange = useCallback((newTemplate: StrategyTemplate) => {
    log.debug("strategy template changing", {
      from: value.strategyTemplate,
      to: newTemplate,
      hasStrategies: strategyTemplates.length > 0
    });

    applyChange({ strategyTemplate: newTemplate });

    if (strategyTemplates.length > 0) {
      const rawDef = (data.strategyMetaByTemplate?.[newTemplate]?.defaults as Record<string, unknown> | undefined) ?? {};
      const def = filterOutStake(rawDef as StrategyParams);

      if (Object.keys(def).length > 0) {
        log.debug("immediately setting defaults for new template", {
          template: newTemplate,
          defaultKeys: Object.keys(def)
        });
        applyChange({ strategyParams: def });
      }
    }
  }, [value.strategyTemplate, strategyTemplates, data, filterOutStake, log, applyChange]);

  return (
    <>
      {showDebugHud && (
        <div style={{
          position: 'fixed', top: 8, right: 8, zIndex: 9999,
          background: 'rgba(0,0,0,0.7)', color: '#ddd', border: '1px solid #444',
          borderRadius: 6, padding: '8px 10px', fontSize: 12, maxWidth: 360, lineHeight: 1.3
        }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Debug</div>
          <div>symbol: <b>{value.symbol}</b></div>
          <div>interval: <b>{value.interval}</b> | adjust: <b>{value.adjust}</b></div>
          <div>start: <b>{value.startDate?.toISOString()}</b></div>
          <div>end: <b>{value.endDate?.toISOString()}</b></div>
          <div>exportable: <b>{String(!!options.canExport)}</b> | running: <b>{String(status.isRunning)}</b></div>
          {status.badge && (<div>badge: <b>{status.badge}</b></div>)}
          {/* progress details are parent-responsibility now; label covers it */}
          {status.errorMessage && <div style={{ color: '#ff6b6b' }}>error: {status.errorMessage}</div>}
          <button
            onClick={clearAllSavedParams}
            style={{
              marginTop: 8, padding: '4px 8px', fontSize: 11,
              background: '#dc3545', color: 'white', border: 'none',
              borderRadius: 4, cursor: 'pointer'
            }}
          >
            Clear Saved Params
          </button>
        </div>
      )}
      <header className={styles.pageHeader}>
        <div className={styles.headerTopRow}>
          <div className={`${styles.headerField} ${styles.symbolField}`}>
            <label className={styles.headerLabel}>Symbol</label>
            <SymbolSelector
              value={value.symbol}
              onChange={(v) => applyChange({ symbol: v })}
              placeholder="Search symbol…"
              className={styles.symbolInput}
              maxResults={20}
            />
          </div>

          <div className={`${styles.headerField} ${styles.intervalField}`}>
            <label className={styles.headerLabel}>Interval</label>
            <select
              className={styles.headerSelect}
              value={value.interval}
              onChange={(e) => applyChange({ interval: e.target.value as Interval })}
            >
              {intervals.map((i) => (
                <option key={i} value={i}>{i}</option>
              ))}
            </select>
          </div>

          <div className={`${styles.headerField} ${styles.adjustField}`}>
            <label className={styles.headerLabel}>Adjust</label>
            <select
              className={styles.headerSelect}
              value={value.adjust}
              onChange={(e) => applyChange({ adjust: e.target.value as Adjust })}
            >
              <option value="split">split</option>
              <option value="none">none</option>
            </select>
          </div>

          {options.indicators && (
            <div className={`${styles.headerField} ${styles.indicatorField}`}>
              <label className={styles.headerLabel}>Indicators</label>
              <div className={styles.indicatorControls}>
                <select
                  className={styles.headerSelect}
                  value={options.indicators.selectedId}
                  onChange={(e) => options.indicators!.onChangeSelected(e.target.value)}
                  disabled={!!options.indicators.disabled}
                >
                  {options.indicators.options.length === 0 ? (
                    <option value="">No indicators</option>
                  ) : (
                    options.indicators.options.map((def) => (
                      <option key={def.id} value={def.id}>{def.name}</option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  className={styles.indicatorButton}
                  onClick={() => options.indicators && options.indicators.onAdd()}
                  disabled={!!options.indicators.disabled}
                  title={options.indicators.disabled ? "No indicators available" : "Add indicator"}
                >
                  Add
                </button>
              </div>
            </div>
          )}

          <div className={styles.headerQuickRanges}>
            {(["1M", "3M", "6M", "YTD", "1Y", "MAX"] as QuickRange[]).map((range) => (
              <button
                key={range}
                type="button"
                className={styles.quickRangeButton}
                onClick={() => actions.onQuickRange && actions.onQuickRange(range)}
              >
                {range}
              </button>
            ))}
          </div>

          <div className={styles.headerDateGroup}>
            <div className={styles.headerField}>
              <label className={styles.headerLabel}>Start</label>
              <DatePicker
                selected={value.startDate}
                onChange={(d) => applyChange({ startDate: d })}
                placeholderText="Start"
                dateFormat="MM/dd/yyyy"
                className={styles.headerInput}
                isClearable
                maxDate={value.endDate ?? undefined}
                popperPlacement="bottom-start"
                showPopperArrow={false}
              />
            </div>
            <div className={styles.headerField}>
              <label className={styles.headerLabel}>End</label>
              <DatePicker
                selected={value.endDate}
                onChange={(d) => applyChange({ endDate: d })}
                placeholderText="End"
                dateFormat="MM/dd/yyyy"
                className={styles.headerInput}
                isClearable
                minDate={value.startDate ?? undefined}
                popperPlacement="bottom-end"
                showPopperArrow={false}
              />
            </div>
          </div>
        </div>

        <div className={styles.headerBottomRow}>
          <div className={styles.strategyGroup}>
            <label className={styles.headerLabel}>Strategy</label>
            <div className={styles.strategyRow}>
              <select
                className={styles.headerSelect}
                value={strategyTemplates.length === 0 ? "" : value.strategyTemplate}
                onChange={(e) => handleStrategyTemplateChange(e.target.value as StrategyTemplate)}
              >
                {strategyTemplates.length === 0 ? (
                  <option value="">Loading strategies...</option>
                ) : (
                  strategyTemplates.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))
                )}
              </select>
              {data.strategyMetaByTemplate?.[value.strategyTemplate]?.description && (
                <span className={styles.strategyHint}>{data.strategyMetaByTemplate[value.strategyTemplate]!.description}</span>
              )}
            </div>
          </div>

          <div className={styles.paramsGroup}>
            <label className={styles.headerLabel}>Parameters</label>
            <div className={styles.paramsRow}>
              <div
                className={`${styles.paramsSummary} ${isStrategyParamsValid ? '' : styles.paramsSummaryInvalid}`}
                title={paramsSummaryFull}
              >
                {paramsSummary}
              </div>
              <button type="button" className={styles.paramsButtonInline} onClick={openParamsModal} aria-label="Edit parameters">
                Edit
              </button>
            </div>
          </div>

          <div className={`${styles.headerField} ${styles.capitalField}`}>
            <label className={styles.headerLabel}>Initial capital</label>
            <input
              type="number"
              className={styles.headerInput}
              value={Number.isFinite(value.initialCapital) ? value.initialCapital : 0}
              onChange={(e) => {
                const next = Number(e.target.value);
                applyChange({ initialCapital: Number.isFinite(next) ? next : 0 });
              }}
              min={1000}
              step={1000}
              inputMode="decimal"
            />
          </div>

          <div className={styles.statusCluster}>
            {status.label && (
              <span className={`${styles.statusBadge} ${styles['status-progress']}`}>{status.label}</span>
            )}
            {status.badge && (
              <span className={styles.jobTag} title={status.badge}>
                {status.badge}
              </span>
            )}
            {status.errorMessage && (
              <span className={styles.headerError} title={status.errorMessage || undefined}>
                Error
              </span>
            )}
          </div>

          <div className={styles.headerActions}>
            <button type="button" className={`${styles.headerButton} ${styles.headerGhost}`} onClick={() => actions.onExport && actions.onExport()} disabled={!options.canExport} title={!options.canExport ? 'No data to export' : undefined}>
              Result
            </button>
            {status.isRunning ? (
              <button
                type="button"
                className={`${styles.headerButton} ${styles.headerStop}`}
                onClick={() => { if (actions.onStop) actions.onStop(); }}
                disabled
                title="Stop is not yet available"
              >
                Stop
              </button>
            ) : (
              <button
                type="button"
                className={styles.headerButton}
                onClick={() => actions.onRun && actions.onRun()}
                disabled={status.canRun === false}
              >
                Run
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Params Modal */}
      {isParamsModalOpen && (
        <div className={styles.modalOverlay}>
          <div className={styles.modal}>
            <h3>Strategy Parameters</h3>
            <Form
              schema={activeStrategySchema || {}}
              uiSchema={activeStrategyUiSchema}
              formData={paramsFormData}
              onChange={(e) => setParamsFormData(e.formData as Record<string, unknown>)}
              onSubmit={handleParamsSubmit}
              validator={validator}
            >
              <div className={styles.modalActions}>
                <button type="button" onClick={resetParamsToDefaults} className={styles.resetButton}>
                  Reset to Defaults
                </button>
                <button type="button" onClick={closeParamsModal} className={styles.cancelButton}>
                  Cancel
                </button>
                <button type="submit" className={styles.saveButton}>
                  Save
                </button>
              </div>
            </Form>
          </div>
        </div>
      )}
    </>
  );
}