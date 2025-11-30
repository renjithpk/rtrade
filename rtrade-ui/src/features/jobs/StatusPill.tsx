// React import not required with the new JSX transform
import shared from './JobsShared.module.css';

type Props = {
  status?: string | null;
  className?: string;
};

const mapStatusClass = (s?: string | null) => {
  switch (s) {
    case 'running': return 'dotRunning';
    case 'pending': return 'dotPending';
    case 'completed': return 'dotCompleted';
    case 'failed': return 'dotFailed';
    case 'cancelled': return 'dotCancelled';
    default: return 'dotPending';
  }
};

export default function StatusPill({ status, className }: Props) {
  const tone = status ?? 'pending';
  const dotCls = mapStatusClass(tone);
  return (
    <span className={className}>
      <span className={`${shared.statusDot} ${shared[dotCls]}`} />
      <span className={shared.statusText}>{tone}</span>
    </span>
  );
}
