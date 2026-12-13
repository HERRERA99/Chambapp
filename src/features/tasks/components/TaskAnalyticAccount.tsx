import type { AnalyticAccount } from '../../../domain/odoo';
import { tx } from '../../../i18n/tx';
import '../odoo.css';

/** Displays the Odoo analytic account stored on its task. */
export function TaskAnalyticAccount({ task }: { task?: Partial<AnalyticAccount> | null }) {
  const name = task?.cuenta_analitica?.trim();
  if (!name) return null;
  const code = task?.codigo_cuenta_analitica?.trim();
  return (
    <span className="task-analytic-account">
      {tx('Cuenta analítica')} · {code ? `[${code}] ` : ''}
      {name}
    </span>
  );
}
