import { useExtension } from './useExtension';
import './extension.css';
import { tx } from '../../i18n/tx';

/** Header chip: green when the browser extension answers in this tab, red otherwise. */
export function ExtensionStatusChip() {
  const extension = useExtension();
  const label = !extension.available
    ? tx('Extensión no instalada')
    : extension.connected
      ? tx('Extensión instalada (v{{0}}) y conectada', { 0: extension.version })
      : tx('Extensión instalada (v{{0}}) sin sesión con esta cuenta', { 0: extension.version });
  return (
    <button
      type="button"
      className={`ext-status ${extension.available ? 'ext-status--on' : ''}`}
      title={tx('{{0}}. Pulsa para ver cómo instalarla y configurarla.', { 0: label })}
      aria-label={tx('{{0}}. Ver tutorial de la extensión', { 0: label })}
      onClick={() => extension.openTutorial()}
    >
      <i aria-hidden="true" />
      {tx('Extensión')}
    </button>
  );
}
