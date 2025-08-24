import type { FilterValue } from './hooks/useJobsFilter';
import styles from './JobsFilterBar.module.css';

interface JobsFilterBarProps {
  statusFilter: FilterValue;
  kindFilter: string;
  onStatusFilterChange: (filter: FilterValue) => void;
  onKindFilterChange: (filter: string) => void;
}

export function JobsFilterBar({
  statusFilter,
  kindFilter,
  onStatusFilterChange,
  onKindFilterChange
}: JobsFilterBarProps) {
  return (
    <div className={styles.filters}>
      <select
        value={kindFilter}
        onChange={(e) => onKindFilterChange(e.target.value)}
        className={styles.kindSelect}
      >
        <option value="all">All Types</option>
        <option value="bucket-evaluation">Bucket Evaluation</option>
        <option value="backtest">Backtest</option>
      </select>
      <FilterPills value={statusFilter} onChange={onStatusFilterChange} />
    </div>
  );
}

interface FilterPillsProps {
  value: FilterValue;
  onChange(next: FilterValue): void;
}

function FilterPills({ value, onChange }: FilterPillsProps) {
  return (
    <div className={styles.filterPills}>
      {(["all", "active", "completed", "failed"] as FilterValue[]).map((option) => (
        <button
          key={option}
          type="button"
          className={`${styles.filterButton} ${value === option ? styles.filterButtonActive : ""}`}
          onClick={() => onChange(option)}
        >
          {option === "all" ? "All" : option.charAt(0).toUpperCase() + option.slice(1)}
        </button>
      ))}
    </div>
  );
}