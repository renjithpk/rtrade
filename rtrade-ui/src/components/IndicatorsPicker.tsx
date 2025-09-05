import { useMemo } from "react";
import type { IndicatorDefinition, IndicatorInstance } from "../lib/indicators.types";

export type IndicatorsPickerProps = {
  catalog: IndicatorDefinition[];
  instances: IndicatorInstance[];
  onChange: (instances: IndicatorInstance[]) => void;
  simple?: boolean; // if true, render a compact checkbox list using defaults
};

// Minimal multi-indicator picker: checkbox list that adds/removes instances with default params
export default function IndicatorsPicker({ catalog, instances, onChange, simple = true }: IndicatorsPickerProps) {
  const selected = useMemo(() => new Set(instances.map(i => i.id)), [instances]);

  if (simple) {
    return (
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {catalog.map(def => (
          <label key={def.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={selected.has(def.id)}
              onChange={(e) => {
                const isChecked = e.target.checked;
                if (isChecked) {
                  const inst: IndicatorInstance = {
                    key: `${def.id}-default`,
                    id: def.id,
                    params: def.defaults || {},
                  };
                  onChange([...instances.filter(i => i.id !== def.id), inst]);
                } else {
                  onChange(instances.filter(i => i.id !== def.id));
                }
              }}
            />
            <span>{def.name}</span>
          </label>
        ))}
      </div>
    );
  }

  // Placeholder for a richer picker (per-instance params, colors, etc.)
  return (
    <div>
      {catalog.map(def => (
        <div key={def.id}>{def.name}</div>
      ))}
    </div>
  );
}
