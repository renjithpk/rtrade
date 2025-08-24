import type { FormEvent } from "react";
import { useMemo, useState } from "react";
import styles from "./SymbolTabs.module.css";

export type SymbolTabStatus = "idle" | "running" | "completed" | "error";

export interface SymbolTabDescriptor {
  symbol: string;
  status: SymbolTabStatus;
  jobId?: string | null;
  lastRunAt?: string;
}

interface SymbolTabsProps {
  tabs: SymbolTabDescriptor[];
  activeSymbol: string;
  onSelect(symbol: string): void;
  onAdd(symbol: string): void;
  onRemove(symbol: string): void;
  onRunAll?: () => void;
  runAllState?: {
    running: boolean;
    currentIndex: number;
    total: number;
    errors?: number;
    completed?: number;
  };
}

export default function SymbolTabs({ tabs, activeSymbol, onSelect, onAdd, onRemove, onRunAll, runAllState }: SymbolTabsProps) {
  const [draftSymbol, setDraftSymbol] = useState<string>("");
  const active = activeSymbol.toUpperCase();

  const sortedTabs = useMemo(() => {
    return tabs.map((tab) => ({
      ...tab,
      symbol: tab.symbol.toUpperCase(),
    }));
  }, [tabs]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const normalized = draftSymbol.trim().toUpperCase();
    if (!normalized) return;
    onAdd(normalized);
    setDraftSymbol("");
  };

  return (
    <div className={styles.container}>
      <div className={styles.tabsRow}>
        {sortedTabs.map((tab) => {
          const isActive = tab.symbol === active;
          return (
            <button
              key={tab.symbol}
              type="button"
              className={`${styles.tab} ${isActive ? styles.active : ""}`}
              onClick={() => onSelect(tab.symbol)}
            >
              <span className={`${styles.statusDot} ${styles[tab.status]}`} aria-hidden="true" />
              <span className={styles.label}>{tab.symbol}</span>
              <span className={styles.statusText}>{formatStatus(tab.status)}</span>
              <span className={styles.closeBtn} role="button" aria-label={`Remove ${tab.symbol}`} onClick={(event) => {
                event.stopPropagation();
                onRemove(tab.symbol);
              }}>
                ×
              </span>
            </button>
          );
        })}
      </div>
      <div className={styles.controlsRow}>
        <form className={styles.addForm} onSubmit={handleSubmit}>
          <input
            className={styles.input}
            value={draftSymbol}
            onChange={(event) => setDraftSymbol(event.target.value)}
            placeholder="Add symbol"
            aria-label="Add symbol"
          />
          <button type="submit" className={styles.addButton}>Add</button>
        </form>
        {onRunAll && (
          <button
            type="button"
            className={styles.runAllButton}
            onClick={onRunAll}
            disabled={runAllState?.running || sortedTabs.length === 0}
          >
            {runAllState?.running
              ? `Running ${Math.min(runAllState.currentIndex + 1, runAllState.total)}/${runAllState.total}`
              : "Run all"}
          </button>
        )}
      </div>
      <div className={styles.metaRow}>
        <span className={styles.hint}>
          {runAllState?.running
            ? "Sequential batch in progress. Tabs will update as each run completes."
            : runAllState && runAllState.total > 0
            ? buildSummary(runAllState)
            : "Select a tab to load its backtest. Add tickers to plan sequential runs."}
        </span>
      </div>
    </div>
  );
}

function formatStatus(status: SymbolTabStatus): string {
  switch (status) {
    case "running":
      return "Running";
    case "completed":
      return "Done";
    case "error":
      return "Error";
    default:
      return "Idle";
  }
}

function buildSummary(state: NonNullable<SymbolTabsProps["runAllState"]>): string {
  if (state.running) {
    return "Sequential batch in progress.";
  }
  if (state.errors && state.errors > 0) {
    const completed = state.completed ?? (state.total - state.errors);
    return `${completed}/${state.total} runs succeeded, ${state.errors} failed.`;
  }
  if (state.total > 0) {
    const completed = state.completed ?? state.total;
    return `Last batch completed for ${completed}/${state.total} symbol${state.total === 1 ? "" : "s"}.`;
  }
  return "Select a tab to load its backtest.";
}
