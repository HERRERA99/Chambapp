import { useState } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { Icon } from '../../../shared/ui/Icon';
import { formatClock } from '../../../domain/time';
import { msg, tx } from '../../../i18n/tx';

const days = [
  { day: msg('Lunes'), label: msg('Lun'), worked: 27000, imputed: 25200 },
  { day: msg('Martes'), label: msg('Mar'), worked: 28800, imputed: 27000 },
  { day: msg('Miércoles'), label: msg('Mié'), worked: 25560, imputed: 24300 },
  { day: msg('Jueves'), label: msg('Jue'), worked: 27900, imputed: 26100 },
  { day: msg('Viernes'), label: msg('Vie'), worked: 24840, imputed: 21600 },
];
const workedTotal = days.reduce((total, day) => total + day.worked, 0);
const imputedTotal = days.reduce((total, day) => total + day.imputed, 0);

export function WeekExplorer() {
  const [selected, setSelected] = useState(2);
  const reduced = useReducedMotion();
  const current = days[selected]!;
  return (
    <div className="landing-week-explorer">
      <div className="landing-week-explorer__heading">
        <div>
          <span className="landing-eyebrow">{tx('BALANCE SEMANAL · EJEMPLO')}</span>
          <h3>{tx('Cada día tiene su historia.')}</h3>
        </div>
        <span className="landing-week-explorer__period">
          <Icon name="calendar" size={15} /> {tx('Lunes — viernes')}
        </span>
      </div>
      <div className="landing-week-explorer__content">
        <div className="landing-week-bars">
          <div className="landing-week-bars__legend">
            <span>
              <i /> {tx('Fichado')}
            </span>
            <span>
              <i /> {tx('Imputado')}
            </span>
            <small>{tx('Selecciona un día')}</small>
          </div>
          <div
            className="landing-week-bars__chart"
            role="group"
            aria-label={tx('Seleccionar un día del balance ilustrativo')}
          >
            {days.map((day, index) => (
              <button
                type="button"
                key={day.day}
                className={`landing-week-bars__day ${selected === index ? 'landing-week-bars__day--active' : ''}`}
                aria-pressed={selected === index}
                aria-label={tx('{{0}}: fichado {{1}}, imputado {{2}}', {
                  0: day.day,
                  1: formatClock(day.worked),
                  2: formatClock(day.imputed),
                })}
                onClick={() => setSelected(index)}
              >
                <span className="landing-week-bars__columns" aria-hidden="true">
                  <m.i
                    className="landing-week-bars__worked"
                    style={{ height: `${(day.worked / 30600) * 100}%` }}
                    initial={reduced ? false : { scaleY: 0 }}
                    whileInView={{ scaleY: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: reduced ? 0 : 0.75, delay: index * 0.08 }}
                  />
                  <m.i
                    className="landing-week-bars__imputed"
                    style={{ height: `${(day.imputed / 30600) * 100}%` }}
                    initial={reduced ? false : { scaleY: 0 }}
                    whileInView={{ scaleY: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: reduced ? 0 : 0.75, delay: 0.15 + index * 0.08 }}
                  />
                </span>
                <span>{tx(day.label)}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="landing-week-detail" aria-live="polite">
          <span className="landing-week-detail__day">
            <i />
            {current.day}
          </span>
          <div>
            <span>{tx('Fichado exacto')}</span>
            <strong className="mono">{formatClock(current.worked)}</strong>
          </div>
          <div>
            <span>{tx('Imputado en tareas')}</span>
            <strong className="mono">{formatClock(current.imputed)}</strong>
          </div>
          <div className="landing-week-detail__percent">
            <span>{tx('Horas imputadas')}</span>
            <strong>
              {Math.round((current.imputed / current.worked) * 100)}
              <small>%</small>
            </strong>
          </div>
        </div>
      </div>
      <div className="landing-week-explorer__totals">
        <span>
          <Icon name="gauge" size={16} /> {tx('Una mirada al conjunto')}
        </span>
        <div>
          <small>{tx('Fichado semanal')}</small>
          <strong className="mono">{formatClock(workedTotal)}</strong>
        </div>
        <div>
          <small>{tx('Imputado semanal')}</small>
          <strong className="mono">{formatClock(imputedTotal)}</strong>
        </div>
        <div>
          <small>{tx('% imputado')}</small>
          <strong className="mono">
            {((imputedTotal / workedTotal) * 100).toLocaleString('es', {
              maximumFractionDigits: 1,
            })}
            %
          </strong>
        </div>
      </div>
    </div>
  );
}
