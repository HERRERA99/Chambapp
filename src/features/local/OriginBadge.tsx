import type { DataOrigin } from '../../domain/models';
import { Icon } from '../../shared/ui/Icon';
import { tx } from '../../i18n/tx';

/** "Local" or "Nube" next to a project, task or entry. */
export function OriginBadge({ origin }: { origin: DataOrigin | undefined }) {
  const local = origin === 'local';
  return (
    <span
      className={`badge origin-badge ${local ? 'badge--warning' : 'badge--neutral'}`}
      title={local ? tx('Guardado en este navegador') : tx('Guardado en la nube')}
    >
      <Icon name={local ? 'hardDrive' : 'cloud'} size={12} />
      {local ? tx('Local') : tx('Nube')}
    </span>
  );
}
