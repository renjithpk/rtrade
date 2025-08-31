import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import type { Interval, Adjust, StrategyTemplate, StrategyParams } from "../features/market/types";
import type { IndicatorDefinition, IndicatorInstance } from "../lib/indicators.types";
import styles from "./BacktestControls.module.css";
import SymbolSelector from "./SymbolSelector";
import { useEffect, useMemo, useState } from "react";
import Form from "@rjsf/core";
import type { IChangeEvent } from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";
import logger from "../lib/logger";
import { Highlight, themes } from "prism-react-renderer";
import type { RenderProps } from "prism-react-renderer";

export type QuickRange = "1M" | "3M" | "6M" | "YTD" | "1Y" | "MAX";

type Props = {
  symbol: string;
  interval: Interval;
  adjust: Adjust;
  startDate: Date | null;
  endDate: Date | null;
  // indicator selection managed at page level now
  indicatorCatalog: IndicatorDefinition[];
  indicatorInstances: IndicatorInstance[];
  // Optional: computed results map keyed by instance key; used to show backend-provided short labels
  indicatorResults?: Record<string, { short?: string }>;
  onIndicatorsChange: (instances: IndicatorInstance[]) => void;
  
  // Backtesting specific props
  strategyTemplate: StrategyTemplate;
  strategyParams: StrategyParams;
  initialCapital: number;
  slippagePct: number;
  commissionPerTrade: number;

  intervals: Interval[];
  strategyTemplates: StrategyTemplate[];
  strategyDescriptions?: Record<string, string | undefined>;
  strategySchemas?: Record<string, unknown>; // name -> JSON schema
  strategyUiSchemas?: Record<string, unknown>; // optional RJSF uiSchemas
  strategyDefaults?: Record<string, unknown>; // name -> default params

  onSymbolChange: (v: string) => void;
  onIntervalChange: (v: Interval) => void;
  onAdjustChange: (v: Adjust) => void;
  onStartDateChange: (d: Date | null) => void;
  onEndDateChange: (d: Date | null) => void;
  
  // Backtesting specific handlers
  onStrategyTemplateChange: (v: StrategyTemplate) => void;
  onStrategyParamsChange: (params: StrategyParams) => void;
  onInitialCapitalChange: (v: number) => void;
  onSlippagePctChange: (v: number) => void;
  onCommissionPerTradeChange: (v: number) => void;

  onQuickRange?: (r: QuickRange) => void;
  onRunBacktest?: () => void;
  onStopBacktest?: () => void;

  isRunning?: boolean;
  error?: string | null;
};

export default function BacktestControls(p: Props) {
  const log = useMemo(() => logger.ns("BacktestControls"), []);
  // Modal state for JSON-schema-based params editor
  const [isParamsOpen, setParamsOpen] = useState(false);
  const [formData, setFormData] = useState<Record<string, unknown>>({});
  const schema = useMemo(() => (p.strategySchemas?.[p.strategyTemplate] ?? null), [p.strategySchemas, p.strategyTemplate]);
  const uiSchema = useMemo(() => (p.strategyUiSchemas?.[p.strategyTemplate] ?? undefined), [p.strategyUiSchemas, p.strategyTemplate]);
  const previewCode = useMemo(() => {
    try { return JSON.stringify(p.strategyParams ?? {}, null, 2); } catch { return "{}"; }
  }, [p.strategyParams]);
  const description = p.strategyDescriptions?.[p.strategyTemplate];

  // validity: simple required check from root object schema
  const isParamsValid = useMemo(() => {
    const s = schema as any;
    if (!s || typeof s !== 'object') return true;
    if (s.type !== 'object' || !Array.isArray(s.required)) return true;
    const params = p.strategyParams || {} as Record<string, unknown>;
    for (const key of s.required as string[]) {
      const v = (params as any)[key];
      if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) return false;
    }
    return true;
  }, [schema, p.strategyParams]);

  // Prefill local formData if template changes and no params yet
  // (preview remains driven by p.strategyParams from parent)
  useEffect(() => {
    const hasParams = p.strategyParams && Object.keys(p.strategyParams).length > 0;
    const defaults = (p.strategyDefaults?.[p.strategyTemplate] as Record<string, unknown> | undefined) ?? {};
    if (!hasParams) {
      log.debug("prefill formData on template change", {
        template: p.strategyTemplate,
        reason: "noParams",
        defaultsKeys: Object.keys(defaults)
      });
      setFormData(defaults);
    } else {
      log.debug("skip prefill (already have params)", {
        template: p.strategyTemplate,
        paramKeys: Object.keys(p.strategyParams as Record<string, unknown>)
      });
    }
  }, [p.strategyTemplate]);

  // Trace critical prop changes
  useEffect(() => {
    const req = Array.isArray((schema as any)?.required) ? (schema as any).required : [];
    log.debug("props", {
      template: p.strategyTemplate,
      schemaHas: schema ? "yes" : "no",
      required: req,
      paramsKeys: Object.keys((p.strategyParams || {}) as Record<string, unknown>),
      defaultsKeys: Object.keys(((p.strategyDefaults?.[p.strategyTemplate] as Record<string, unknown>) ?? {}))
    });
  }, [p.strategyTemplate, p.strategyParams, schema]);

  // -------- Indicator Manager (embedded grid) --------
  const [selIndicatorId, setSelIndicatorId] = useState<string>(p.indicatorCatalog[0]?.id ?? "");
  useEffect(() => {
    if (!selIndicatorId && p.indicatorCatalog.length > 0) setSelIndicatorId(p.indicatorCatalog[0]!.id);
  }, [p.indicatorCatalog.length]);

  // Modal state for indicator params
  const [isIndModalOpen, setIndModalOpen] = useState(false);
  const [indFormData, setIndFormData] = useState<Record<string, unknown>>({});

  const selectedDef = useMemo(() => p.indicatorCatalog.find(d => d.id === selIndicatorId), [p.indicatorCatalog, selIndicatorId]);

  const nextInstanceKey = (id: string) => {
    const nums = p.indicatorInstances
      .filter(i => i.id === id)
      .map(i => {
        const m = /-(\d+)$/.exec(i.key);
        return m ? Number(m[1]) : 0;
      });
    const max = nums.length ? Math.max(...nums) : 0;
    return `${id}-${max + 1}`;
  };

  const addIndicator = () => {
    if (!selectedDef) return;
    if (selectedDef.paramsSchema) {
      setIndFormData((selectedDef.defaults as Record<string, unknown>) || {});
      setIndModalOpen(true);
    } else {
      const key = nextInstanceKey(selectedDef.id);
      const inst: IndicatorInstance = { key, id: selectedDef.id, params: selectedDef.defaults || {} };
      p.onIndicatorsChange([...p.indicatorInstances, inst]);
    }
  };

  const removeIndicator = (key: string) => {
    p.onIndicatorsChange(p.indicatorInstances.filter(i => i.key !== key));
  };

  const shortLabel = (inst: IndicatorInstance) => {
  // Use server-provided short label only; do not compute locally.
  const serverShort = p.indicatorResults?.[inst.key]?.short;
  return serverShort || inst.id.toUpperCase();
  };

  const fullLabel = (inst: IndicatorInstance) => {
    const def = p.indicatorCatalog.find(d => d.id === inst.id);
    const name = def?.name || inst.id.toUpperCase();
    const params = (inst.params || {}) as Record<string, unknown>;
    const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null);
    if (entries.length === 0) return name;
    const kv = entries
      .map(([k, v]) => `${k}=${Array.isArray(v) ? v.join('/') : (typeof v === 'object' ? JSON.stringify(v) : String(v))}`)
      .join(', ');
    return `${name} (${kv})`;
  };
  return (
    <div className={styles.controlsRoot} role="group" aria-label="Backtest controls">
      {/* Filters block */}
      <div className={styles.block}>
        <div className={`${styles.grid} ${styles.gridCols1}`}>
          <div className={`${styles.field} ${styles.symbolField}`}>
            <label className={styles.fieldLabel}>Symbol</label>
            <SymbolSelector
              value={p.symbol}
              onChange={(v) => p.onSymbolChange(v)}
              placeholder="Search symbol…"
              className={styles.symbolInput}
              maxResults={20}
            />
          </div>
        </div>

        <div className={styles.gridFilters}>
          <div className={`${styles.field} ${styles.intervalField}`}>
            <label className={styles.fieldLabel}>Interval</label>
            <select
              className={styles.field__select}
              value={p.interval}
              onChange={(e) => p.onIntervalChange(e.target.value as Interval)}
            >
              {p.intervals.map((i) => (
                <option key={i} value={i}>{i}</option>
              ))}
            </select>
          </div>

          <div className={`${styles.field} ${styles.adjustField}`}>
            <label className={styles.fieldLabel}>Adjust</label>
            <select
              className={styles.field__select}
              value={p.adjust}
              onChange={(e) => p.onAdjustChange(e.target.value as Adjust)}
            >
              <option value="split">split</option>
              <option value="none">none</option>
            </select>
          </div>

          <div className={styles.field}>
            <label className={styles.fieldLabel}>Start</label>
            <DatePicker
              selected={p.startDate}
              onChange={(d) => p.onStartDateChange(d)}
              placeholderText="Start"
              dateFormat="MM/dd/yyyy"
              className={styles.field__input}
              isClearable
              maxDate={p.endDate ?? undefined}
              popperPlacement="bottom-start"
              showPopperArrow={false}
            />
          </div>

          <div className={styles.field}>
            <label className={styles.fieldLabel}>End</label>
            <DatePicker
              selected={p.endDate}
              onChange={(d) => p.onEndDateChange(d)}
              placeholderText="End"
              dateFormat="MM/dd/yyyy"
              className={styles.field__input}
              isClearable
              minDate={p.startDate ?? undefined}
              popperPlacement="bottom-end"
              showPopperArrow={false}
            />
          </div>
        </div>

        {p.onQuickRange && (
          <div className={styles.quickRangesRow}>
            {["1M", "3M", "6M", "YTD", "1Y", "MAX"].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => p.onQuickRange?.(r as QuickRange)}
                className={styles.quickBtn}
                title={`Set range to ${r}`}
              >
                {r}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Indicators block (2 columns): selector on left, pills on right */}
      <div className={styles.block}>
        <div className={`${styles.grid} ${styles.gridCols2}`} style={{ alignItems: 'start' }}>
          <div className={styles.field}>
            <label className={styles.fieldLabel}>Indicators</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select
                className={styles.field__select}
                value={selIndicatorId}
                onChange={(e) => setSelIndicatorId(e.target.value)}
              >
                {p.indicatorCatalog.map(d => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              <button type="button" className={styles.editBtn} onClick={addIndicator}>Add</button>
            </div>
          </div>
          <div>
            {p.indicatorInstances.length === 0 ? (
              <div style={{ color: '#888', fontSize: 12 }}>No indicators</div>
            ) : (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {p.indicatorInstances.map((inst) => {
                  const label = shortLabel(inst);
                  return (
                    <span key={inst.key} title={fullLabel(inst)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#1f1f1f', border: '1px solid #444', borderRadius: 12, padding: '2px 8px', fontSize: 12 }}>
                      <span>{label}</span>
                      <button
                        type="button"
                        title="Remove indicator"
                        onClick={() => removeIndicator(inst.key)}
                        style={{ cursor: 'pointer', background: 'transparent', border: 'none', color: '#bbb', padding: 0, lineHeight: 1 }}
                        aria-label={`Remove ${inst.id}`}
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {isIndModalOpen && selectedDef?.paramsSchema && (
          <div className={styles.modalOverlay} role="dialog" aria-modal="true">
            <div className={styles.modalContent}>
              <div className={styles.modalHeader}>
                <div className={styles.modalTitle}>Add {selectedDef.name}</div>
              </div>
              <div className={styles.modalBody}>
                <Form
                  schema={selectedDef.paramsSchema as any}
                  uiSchema={(selectedDef.uiSchema || {}) as any}
                  formData={indFormData}
                  validator={validator}
                  onChange={(e: IChangeEvent<unknown>) => setIndFormData(e.formData as Record<string, unknown>)}
                  onSubmit={(e: IChangeEvent<unknown>) => {
                    const key = nextInstanceKey(selectedDef.id);
                    const newInst: IndicatorInstance = { key, id: selectedDef.id, params: e.formData as Record<string, unknown> };
                    p.onIndicatorsChange([...p.indicatorInstances, newInst]);
                    setIndModalOpen(false);
                  }}
                  onError={() => { /* keep open */ }}
                >
                  <div className={styles.modalActions}>
                    <button type="button" className={styles.modalBtn} onClick={() => setIndModalOpen(false)}>Cancel</button>
                    <button type="submit" className={`${styles.modalBtn} ${styles.modalPrimary}`}>Save</button>
                  </div>
                </Form>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Strategy + Capital block (merged) */}
      <div className={styles.block}>
        <div className={styles.gridStrategy}>
          <div className={`${styles.field} ${styles.strategyField}`}>
            <label className={styles.fieldLabel}>Template</label>
            <select
              className={styles.field__select}
              value={p.strategyTemplate}
              onChange={(e) => p.onStrategyTemplateChange(e.target.value as StrategyTemplate)}
            >
              {p.strategyTemplates.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            {description && (
              <div className={styles.strategyDescription}>{description}</div>
            )}
          </div>
          <div className={styles.paramJsonPreview}>
            <label className={styles.fieldLabel}>Params</label>
            <div className={styles.jsonPreviewWrap}>
              <Highlight code={previewCode} language="json" theme={themes.nightOwl}>
                {({ className, tokens, getLineProps, getTokenProps }: RenderProps) => (
                  <pre className={`${styles.jsonBox} ${className}`} aria-label="Strategy parameters JSON preview">
                    {tokens.map((line, i) => (
                      <div key={i} {...getLineProps({ line })}>
                        {line.map((token, key) => (
                          <span key={key} {...getTokenProps({ token })} />
                        ))}
                      </div>
                    ))}
                  </pre>
                )}
              </Highlight>
              <button
                type="button"
                className={styles.jsonEditIcon}
                title="Edit parameters"
                aria-label="Edit parameters"
                onClick={() => {
                  const defaults = (p.strategyDefaults?.[p.strategyTemplate] as Record<string, unknown> | undefined) ?? {};
                  const current = (p.strategyParams && Object.keys(p.strategyParams).length > 0)
                    ? (p.strategyParams as Record<string, unknown>)
                    : defaults;
                  log.debug("open modal", {
                    template: p.strategyTemplate,
                    source: (p.strategyParams && Object.keys(p.strategyParams).length > 0) ? "current" : "defaults",
                    currentKeys: Object.keys(current),
                    defaultsKeys: Object.keys(defaults)
                  });
                  setFormData(current);
                  setParamsOpen(true);
                }}
              >✎</button>
            </div>
          </div>
        </div>

        {/* Capital & costs + Run/Stop (inline) */}
        <div className={styles.gridCapital}>
          <div className={`${styles.field} ${styles.capitalField}`}>
            <label className={styles.fieldLabel}>Initial</label>
            <input
              type="number"
              value={p.initialCapital}
              onChange={(e) => p.onInitialCapitalChange(Number(e.target.value))}
              className={`${styles.field__input} ${styles.narrowInput}`}
              min="1000"
              step="1000"
            />
          </div>

          <div className={`${styles.field} ${styles.paramField}`}>
            <label className={styles.fieldLabel}>Slip (%)</label>
            <input
              type="number"
              value={p.slippagePct}
              onChange={(e) => p.onSlippagePctChange(Number(e.target.value))}
              className={`${styles.field__input} ${styles.narrowInput}`}
              min="0"
              max="5"
              step="0.01"
            />
          </div>

          <div className={`${styles.field} ${styles.paramField}`}>
            <label className={styles.fieldLabel}>Comm</label>
            <input
              type="number"
              value={p.commissionPerTrade}
              onChange={(e) => p.onCommissionPerTradeChange(Number(e.target.value))}
              className={`${styles.field__input} ${styles.narrowInput}`}
              min="0"
              step="0.1"
            />
          </div>

          <div className={styles.actionsInline}>
            {p.isRunning ? (
              <button
                type="button"
                onClick={p.onStopBacktest}
                className={`${styles.actionBtn} ${styles.stopBtn}`}
                title="Stop backtest"
              >
                ⏹ Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={p.onRunBacktest}
                className={`${styles.actionBtn} ${styles.runBtn}`}
                title="Run backtest"
                disabled={!isParamsValid}
              >
                ▶ Run
              </button>
            )}
          </div>
        </div>
        {p.error && <div className={styles.error} style={{ marginTop: 8 }}>{p.error}</div>}
      </div>

      {isParamsOpen && (
        <div className={styles.modalOverlay} role="dialog" aria-modal="true">
          <div className={styles.modalContent}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitle}>Edit Parameters</div>
            </div>
            <div className={styles.modalBody}>
              {schema ? (
                <Form
                  schema={schema}
                  uiSchema={uiSchema}
                  formData={formData}
                  validator={validator}
                  onChange={(e: IChangeEvent<unknown>) => { setFormData(e.formData as Record<string, unknown>); }}
                  onSubmit={(e: IChangeEvent<unknown>) => {
                    log.debug("save params", {
                      template: p.strategyTemplate,
                      keys: Object.keys((e.formData as Record<string, unknown>) || {})
                    });
                    p.onStrategyParamsChange(e.formData as StrategyParams);
                    setParamsOpen(false);
                  }}
                  onError={() => {
                    // Try to focus first invalid control in the modal
                    try {
                      const modal = document.querySelector(`.${styles.modalContent}`);
                      const firstInvalid = modal?.querySelector('[aria-invalid="true"]') as HTMLElement | null;
                      firstInvalid?.focus();
                    } catch { /* no-op */ }
                  }}
                >
                  <div className={styles.modalActions}>
                    <button
                      type="button"
                      className={styles.modalBtn}
                      onClick={() => {
                        const defaults = (p.strategyDefaults?.[p.strategyTemplate] as Record<string, unknown> | undefined) ?? {};
                        log.debug("reset to defaults", {
                          template: p.strategyTemplate,
                          defaultsKeys: Object.keys(defaults)
                        });
                        setFormData(defaults);
                      }}
                    >Reset to defaults</button>
                    <button type="button" className={styles.modalBtn} onClick={() => setParamsOpen(false)}>Cancel</button>
                    <button type="submit" className={`${styles.modalBtn} ${styles.modalPrimary}`}>Save</button>
                  </div>
                </Form>
              ) : (
                <div>
                  <div className={styles.error}>No schema available for this strategy.</div>
                  <div className={styles.modalActions}>
                    <button type="button" className={styles.modalBtn} onClick={() => setParamsOpen(false)}>Close</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
