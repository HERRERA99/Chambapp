import type { TimeEntry } from '../../../domain/models';
import { Icon } from '../../../shared/ui/Icon';
import './odoo-entry-status.css';
import { tx } from '../../../i18n/tx';

export function OdooEntryStatus({ entry }: { entry: TimeEntry }) {
  return (
    <span
      className={`odoo-entry-status ${entry.imputado_en_odoo ? 'odoo-entry-status--imputed' : 'odoo-entry-status--pending'}`}
      aria-label={
        entry.imputado_en_odoo ? tx('Imputado en Odoo') : tx('Pendiente de imputar en Odoo')
      }
    >
      <Icon name={entry.imputado_en_odoo ? 'check' : 'clock'} size={12} />
      <span>
        {tx('Odoo ·')} {entry.imputado_en_odoo ? tx('Imputado') : tx('Pendiente')}
      </span>
    </span>
  );
}
