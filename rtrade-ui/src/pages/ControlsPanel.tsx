import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import type { Interval, Adjust } from "../features/market/types";
import styles from "./ControlsPanel.module.css"
import SymbolSelector from "../components/SymbolSelector";

export type QuickRange = "1M" | "3M" | "6M" | "YTD" | "1Y" | "MAX";

type Props = {
  symbol: string;
  interval: Interval;
  adjust: Adjust;
  startDate: Date | null;
  endDate: Date | null;

  intervals: Interval[];

  onSymbolChange: (v: string) => void;
  onIntervalChange: (v: Interval) => void;
  onAdjustChange: (v: Adjust) => void;
  onStartDateChange: (d: Date | null) => void;
  onEndDateChange: (d: Date | null) => void;

  onQuickRange?: (r: QuickRange) => void;
  onRefresh?: () => void;
  onDownload?: () => void;

  isDownloading?: boolean;
  error?: string | null;
};

export default function ControlsPanel(p: Props) {
  return (
  <div className={`card ${styles.controlsCard}`}>
  <h2 className={["card__title", styles.title].join(" ")}>Parameters</h2>

      <div className={styles.controlsGrid}>
        {/* Symbol */}
  <div className={`${styles.field} ${styles['field--full']}`}>
          <label className="field__label" htmlFor="cp-symbol">Symbol</label>
          <SymbolSelector
            id="cp-symbol"
            value={p.symbol}
            onChange={(v) => p.onSymbolChange(v)}
            placeholder="INFY.NS or search by name"
            className={styles.field__input}
            maxResults={50}
          />
        </div>

        {/* Interval */}
    <div className={styles.field}>
          <label className="field__label" htmlFor="cp-interval">Interval</label>
          <select
            id="cp-interval"
      className={styles.field__select}
            value={p.interval}
            onChange={(e) => p.onIntervalChange(e.target.value as Interval)}
          >
            {p.intervals.map((i) => (
              <option key={i} value={i}>{i}</option>
            ))}
          </select>
        </div>

        {/* Adjust */}
    <div className={styles.field}>
          <label className="field__label" htmlFor="cp-adjust">Adjust</label>
          <select
            id="cp-adjust"
      className={styles.field__select}
            value={p.adjust}
            onChange={(e) => p.onAdjustChange(e.target.value as Adjust)}
          >
            <option value="split">split</option>
            <option value="none">none</option>
          </select>
        </div>

        {/* Dates row (Start | End) */}
    <div className={`${styles.field} ${styles['field--dates']}`}>
      <div className={`${styles.field} ${styles['field--half']}`}>
            <label className="field__label" htmlFor="cp-start">Start</label>
            <DatePicker
              id="cp-start"
              selected={p.startDate}
        onChange={(d) => p.onStartDateChange(d)}
              placeholderText="Select start date"
              dateFormat="yyyy-MM-dd"
        className={styles.field__input}
              isClearable
              maxDate={p.endDate ?? undefined}
              popperPlacement="bottom-start"
              showPopperArrow={false}
            />
          </div>

      <div className={`${styles.field} ${styles['field--half']}`}>
            <label className="field__label" htmlFor="cp-end">End</label>
            <DatePicker
              id="cp-end"
              selected={p.endDate}
        onChange={(d) => p.onEndDateChange(d)}
              placeholderText="Select end date"
              dateFormat="yyyy-MM-dd"
        className={styles.field__input}
              isClearable
              minDate={p.startDate ?? undefined}
              popperPlacement="bottom-start"
              showPopperArrow={false}
            />
          </div>
        </div>
      </div>

      {/* Quick ranges */}
      {p.onQuickRange && (
        <div className={styles.quickRanges}>
          {(["1M","3M","6M","YTD","1Y","MAX"] as QuickRange[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => p.onQuickRange?.(r)}
              className={styles.quickBtn}
              title={`Set range to ${r}`}
            >
              {r}
            </button>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className={styles.actions}>
        <button onClick={p.onRefresh} className="btn btn--dark">Refresh</button>
        <button
          onClick={p.onDownload}
          disabled={!!p.isDownloading}
          className="btn btn--primary"
        >
          {p.isDownloading ? "Downloading…" : "Download (Yahoo)"}
        </button>
        {p.error && <div className="error">{p.error}</div>}
      </div>
    </div>
  );
}
