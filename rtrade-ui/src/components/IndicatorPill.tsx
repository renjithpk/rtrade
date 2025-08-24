import React from 'react';
import styles from './IndicatorPill.module.css';
import { hexToRgba, getReadableTextColor } from '../lib/colors';
import { formatInstanceLabel } from '../features/indicators/utils';
import type { UIIndicatorInstance } from '../features/indicators/types';

type Props = {
  instance: UIIndicatorInstance;
  onToggle: (key: string, enabled: boolean) => void;
  onDelete: (key: string) => void;
};

export default function IndicatorPill({ instance, onToggle, onDelete }: Props) {
  // Prefer human-friendly label via util; fallbacks handled by the util
  const label = formatInstanceLabel(instance) || instance.key || instance.id || '';
  // Consider an instance a "backtest" series only when it explicitly
  // came from the backtest flow (source === 'backtest') or is marked
  // readOnly by the server. If a UI-added indicator later receives a
  // seriesId we should NOT show the BT prefix.
  const isBacktest = Boolean(instance.source === 'backtest' || instance.readOnly === true);
  // Use centralized color function for consistency with chart lines
  const color = instance.color || "#FFFF00";
  const bg = hexToRgba(color, 0.12);
  const textColor = getReadableTextColor(color);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Delete/backspace removes the indicator
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      onDelete(instance.key);
      return;
    }
    // Enter/Space toggles enabled state
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggle(instance.key, !instance.enabled);
    }
  };

  const handleClick = () => {
    onToggle(instance.key, !instance.enabled);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      className={`${styles.pill} ${styles.pillAccentSpaced} ${isBacktest ? styles.backtest : ''}`}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      style={{ 
        background: bg, 
        borderColor: color, 
        '--pill-color': color, 
        '--pill-text-color': textColor 
      } as React.CSSProperties & { '--pill-color': string; '--pill-text-color': string }}
      aria-pressed={Boolean(instance.enabled)}
      aria-label={`${label}${isBacktest ? ' (backtest)' : ''}`}
    >
      <span className={styles.label}>{isBacktest ? `BT: ${label}` : label}</span>
      <button
        className={styles.remove}
        aria-label={`Remove ${label}`}
        onClick={(e) => {
          e.stopPropagation();
          onDelete(instance.key);
        }}
      >
        ×
      </button>
    </div>
  );
}
