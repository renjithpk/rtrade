import IndicatorPill from './IndicatorPill';
import type { UIIndicatorInstance } from '../features/indicators/types';

type Props = {
  instances: UIIndicatorInstance[];
  onToggle: (key: string, enabled: boolean) => void;
  onDelete: (key: string) => void;
  collapseAfter?: number;
};

export default function IndicatorsBar({ instances, onToggle, onDelete }: Props) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {instances.map(i => (
        <IndicatorPill key={i.key} instance={i} onToggle={onToggle} onDelete={onDelete} />
      ))}
    </div>
  );
}
