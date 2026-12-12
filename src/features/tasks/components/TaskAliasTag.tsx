import { Icon } from '../../../shared/ui/Icon';
import { tx } from '../../../i18n/tx';
import '../task-alias.css';

/** Displays the personal, local alias of a task alongside its real title. */
export function TaskAliasTag({ alias, block = false }: { alias?: string | null; block?: boolean }) {
  const value = alias?.trim();
  if (!value) return null;
  return (
    <span
      className={`task-alias ${block ? 'task-alias--block' : ''}`}
      title={tx('Alias personal: {{0}}', { 0: value })}
    >
      <Icon name="tag" size={11} />
      <span>{value}</span>
    </span>
  );
}
