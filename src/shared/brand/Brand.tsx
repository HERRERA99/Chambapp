import { Link } from 'react-router-dom';
import { tx } from '../../i18n/tx';

export function Brand({
  compact = false,
  to = '/',
  label = 'Chambapp · Inicio',
}: {
  compact?: boolean;
  to?: string;
  label?: string;
}) {
  return (
    <Link to={to} className={`brand ${compact ? 'brand--compact' : ''}`} aria-label={label}>
      <img src="/brand/chambapp.svg" alt={tx('Chambapp')} width="160" height="40" />
      {compact ? <span className="eyebrow">{tx('Operations')}</span> : null}
    </Link>
  );
}
