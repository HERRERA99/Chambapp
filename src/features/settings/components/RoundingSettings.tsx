import { Panel, Badge } from '../../../shared/ui/Panel';
import { RoundingPreview } from '../../time-entries/components/RoundingPreview';
import { msg, tx } from '../../../i18n/tx';

const choices = [
  { value: 0, title: msg('Exacto'), detail: msg('Sin redondeo') },
  { value: 5, title: msg('5 min'), detail: msg('R05 · Fino') },
  { value: 10, title: msg('10 min'), detail: msg('R10 · Intermedio') },
  { value: 15, title: msg('15 min'), detail: msg('R15 · Cuartos de hora') },
  { value: 30, title: msg('30 min'), detail: msg('R30 · Medias horas') },
  { value: 60, title: msg('60 min'), detail: msg('R60 · Horas completas') },
] as const;

export function RoundingSettings({
  interval,
  onChange,
  disabled,
}: {
  interval: number;
  onChange: (interval: number) => void;
  disabled: boolean;
}) {
  return (
    <Panel
      id="redondeo"
      title={tx('Redondeo del Tiempo Total')}
      icon="settings"
      action={
        <Badge tone="accent">
          {interval === 0
            ? tx('Tiempo exacto')
            : tx('R{{0}}', { 0: String(interval).padStart(2, '0') })}
        </Badge>
      }
    >
      <p className="muted section-intro">
        {tx(
          'Solo se redondea hacia arriba la duración total de cada parte; inicio y fin son exactos.',
        )}
      </p>
      <fieldset className="choice-fieldset" disabled={disabled}>
        <legend>{tx('Intervalo de imputación')}</legend>
        <div className="choice-grid choice-grid--six">
          {choices.map((option) => (
            <label
              className={`choice-card ${interval === option.value ? 'choice-card--selected' : ''}`}
              key={option.value}
            >
              <input
                type="radio"
                name="rounding-interval"
                value={option.value}
                checked={interval === option.value}
                onChange={() => onChange(option.value)}
              />
              <strong>{tx(option.title)}</strong>
              <span className="muted">{tx(option.detail)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <details className="settings-help">
        <summary>{tx('Ver un ejemplo y cómo afecta a los partes')}</summary>
        <RoundingPreview interval={String(interval)} />
        <p className="field__hint">
          {tx(
            'El intervalo se guarda en cada parte al crearlo: cambiarlo solo afecta a los nuevos registros.',
          )}
        </p>
      </details>
    </Panel>
  );
}
