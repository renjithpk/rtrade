import { useEffect, useMemo, useState } from "react";
import type { IndicatorDefinition, IndicatorInstance } from "../lib/indicators.types";
import Form from "@rjsf/core";
import type { IChangeEvent } from "@rjsf/core";
import validator from "@rjsf/validator-ajv8";

type Props = {
  catalog: IndicatorDefinition[];
  instances: IndicatorInstance[];
  onChange: (instances: IndicatorInstance[]) => void;
};

export default function IndicatorManager({ catalog, instances, onChange }: Props) {
  const [selectedId, setSelectedId] = useState<string>(catalog[0]?.id ?? "");
  useEffect(() => {
    if (!selectedId && catalog.length > 0) setSelectedId(catalog[0]!.id);
  }, [catalog.length]);

  const selectedDef = useMemo(() => catalog.find(c => c.id === selectedId), [catalog, selectedId]);
  const existingInst = useMemo(() => instances.find(i => i.id === selectedId), [instances, selectedId]);

  // Modal state for params editing
  const [isOpen, setOpen] = useState(false);
  const [formData, setFormData] = useState<Record<string, unknown>>({});

  const openForAdd = () => {
    if (!selectedDef) return;
    const needsForm = !!selectedDef.paramsSchema;
    if (needsForm) {
      setFormData((selectedDef.defaults as Record<string, unknown>) || {});
      setOpen(true);
    } else {
      const inst: IndicatorInstance = { key: `${selectedDef.id}-1`, id: selectedDef.id, params: selectedDef.defaults || {} };
      onChange([...instances.filter(i => i.id !== selectedDef.id), inst]);
    }
  };

  const openForEdit = () => {
    if (!selectedDef || !existingInst || !selectedDef.paramsSchema) return;
    setFormData((existingInst.params as Record<string, unknown>) || (selectedDef.defaults as Record<string, unknown>) || {});
    setOpen(true);
  };

  const removeSelected = () => {
    if (!selectedDef) return;
    onChange(instances.filter(i => i.id !== selectedDef.id));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          style={{ padding: 6 }}
        >
          {catalog.map(def => (
            <option key={def.id} value={def.id}>{def.name}</option>
          ))}
        </select>
        {!existingInst ? (
          <button type="button" className="btn btn--primary" onClick={openForAdd}>Add</button>
        ) : (
          <>
            {selectedDef?.paramsSchema && (
              <button type="button" className="btn btn--dark" onClick={openForEdit}>Edit</button>
            )}
            <button type="button" className="btn btn--dark" onClick={removeSelected}>Remove</button>
          </>
        )}
      </div>

      {/* Simple list of active indicators */}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {instances.map(inst => (
          <span key={inst.key} style={{ background: "#2a2a2a", border: "1px solid #444", borderRadius: 4, padding: "2px 6px", fontSize: 12 }}>
            {catalog.find(c => c.id === inst.id)?.name || inst.id}
          </span>
        ))}
      </div>

      {isOpen && selectedDef?.paramsSchema && (
        <div style={modalOverlayStyle} role="dialog" aria-modal="true">
          <div style={modalContentStyle}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Configure {selectedDef.name}</div>
            <Form
              schema={selectedDef.paramsSchema as any}
              uiSchema={(selectedDef.uiSchema || {}) as any}
              formData={formData}
              validator={validator}
              onChange={(e: IChangeEvent<unknown>) => setFormData(e.formData as Record<string, unknown>)}
              onSubmit={(e: IChangeEvent<unknown>) => {
                const inst: IndicatorInstance = { key: `${selectedDef.id}-1`, id: selectedDef.id, params: e.formData as Record<string, unknown> };
                onChange([...instances.filter(i => i.id !== selectedDef.id), inst]);
                setOpen(false);
              }}
              onError={() => { /* keep form open */ }}
            >
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn--primary">Save</button>
              </div>
            </Form>
          </div>
        </div>
      )}
    </div>
  );
}

const modalOverlayStyle: React.CSSProperties = {
  position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 9999,
};
const modalContentStyle: React.CSSProperties = {
  width: 420, maxWidth: "90%", background: "#1b1b1b", color: "#ddd", border: "1px solid #444", borderRadius: 6, padding: 12,
};
