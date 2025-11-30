import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import type { Interval, Adjust } from "../features/market/types";
import styles from "./BacktestControls.module.css";
import SymbolSelector from "./SymbolSelector";
import { useEffect, useMemo, useState } from "react";
import Form from "@rjsf/core";
import type { IChangeEvent } from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";
import logger from "../lib/logger";

export type QuickRange = "1M" | "3M" | "6M" | "YTD" | "1Y" | "MAX";

type IndicatorDefinition = {
  id: string;
  name: string;
  paramsSchema?: unknown;
  uiSchema?: unknown;
  defaults?: Record<string, unknown>;
};

type Props = {
  symbol: string;
  interval: Interval;
  adjust: Adjust;
  startDate: Date | null;
  endDate: Date | null;
  indicatorCatalog: IndicatorDefinition[];
  intervals: Interval[];
  onSymbolChange: (v: string) => void;
  onIntervalChange: (v: Interval) => void;
  onAdjustChange: (v: Adjust) => void;
  onStartDateChange: (d: Date | null) => void;
  onEndDateChange: (d: Date | null) => void;
  onQuickRange?: (r: QuickRange) => void;
  onAddIndicator?: (inst: { key: string; id: string; params: Record<string, unknown>; color?: string }) => void;
  showCoreFilters?: boolean;
};

export default function BacktestControls(p: Props) {
  const log = useMemo(() => logger.ns("BacktestControls"), []);
  const showCoreFilters = p.showCoreFilters !== false;

  const [selIndicatorId, setSelIndicatorId] = useState<string>(p.indicatorCatalog[0]?.id ?? "");
  useEffect(() => {
    if (!selIndicatorId && p.indicatorCatalog.length > 0) {
      setSelIndicatorId(p.indicatorCatalog[0]!.id);
    }
  }, [p.indicatorCatalog, selIndicatorId]);

  const [isIndModalOpen, setIndModalOpen] = useState(false);
  const [indFormData, setIndFormData] = useState<Record<string, unknown>>({});

  const selectedDef = useMemo(
    () => p.indicatorCatalog.find((d) => d.id === selIndicatorId) ?? null,
    [p.indicatorCatalog, selIndicatorId]
  );

  const showIndModal = Boolean(isIndModalOpen && selectedDef && selectedDef.paramsSchema);

  const openIndicatorModal = () => {
    if (!selectedDef) return;
    if (selectedDef.paramsSchema) {
      setIndFormData((selectedDef.defaults as Record<string, unknown>) || {});
      setIndModalOpen(true);
      return;
    }
    const instance = {
      key: `${selectedDef.id}-${Date.now()}`,
      id: selectedDef.id,
      params: (selectedDef.defaults as Record<string, unknown>) || {},
      color: undefined,
    };
    log.debug("add indicator (no params needed)", { id: selectedDef.id });
    p.onAddIndicator?.(instance);
  };

  const handleIndicatorSubmit = (evt: IChangeEvent<unknown>) => {
    if (!selectedDef) return;
    const params = (evt.formData as Record<string, unknown>) || {};
    const instance = {
      key: `${selectedDef.id}-${Date.now()}`,
      id: selectedDef.id,
      params,
      color: undefined,
    };
    log.debug("add indicator from modal", { id: selectedDef.id, paramKeys: Object.keys(params) });
    p.onAddIndicator?.(instance);
    setIndModalOpen(false);
  };

  return (
    <div className={styles.controlsRoot} role="group" aria-label="Backtest controls">
      {showCoreFilters && (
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
                  <option key={i} value={i}>
                    {i}
                  </option>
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
      )}

      <div className={styles.block}>
        <div className={`${styles.grid} ${styles.gridCols2}`} style={{ alignItems: "start" }}>
          <div className={styles.field}>
            <label className={styles.fieldLabel}>Indicators</label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <select
                className={styles.field__select}
                value={selIndicatorId}
                onChange={(e) => setSelIndicatorId(e.target.value)}
              >
                {p.indicatorCatalog.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <button type="button" className={styles.editBtn} onClick={openIndicatorModal}>
                Add
              </button>
            </div>
          </div>
          <div>
            <div style={{ color: "#888", fontSize: 12 }}>Indicator list removed</div>
          </div>
        </div>

        {showIndModal && selectedDef && (
          <div className={styles.modalOverlay} role="dialog" aria-modal="true">
            <div className={styles.modalContent}>
              <div className={styles.modalHeader}>
                <div className={styles.modalTitle}>Add {selectedDef.name}</div>
              </div>
              <div className={styles.modalBody}>
                <Form
                  schema={selectedDef.paramsSchema as unknown}
                  uiSchema={(selectedDef.uiSchema || {}) as unknown}
                  formData={indFormData}
                  validator={validator}
                  onChange={(e: IChangeEvent<unknown>) => setIndFormData(e.formData as Record<string, unknown>)}
                  onSubmit={handleIndicatorSubmit}
                  onError={() => {
                    /* keep modal open */
                  }}
                >
                  <div className={styles.modalActions}>
                    <button type="button" className={styles.modalBtn} onClick={() => setIndModalOpen(false)}>
                      Cancel
                    </button>
                    <button type="submit" className={`${styles.modalBtn} ${styles.modalPrimary}`}>
                      Save
                    </button>
                  </div>
                </Form>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
