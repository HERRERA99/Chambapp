import { useState } from 'react';
import { paths } from '../../app/paths';
import { Button, ButtonLink, IconButton } from '../../shared/ui/Button';
import { InputField } from '../../shared/ui/FormField';
import { Icon } from '../../shared/ui/Icon';
import { PageHeader } from '../../shared/ui/PageHeader';
import { Badge } from '../../shared/ui/Panel';
import { CopyResult, DurationFields, DurationValue } from './CalculatorControls';
import {
  MAX_SUBTRACTIONS,
  elapsedMinutes,
  formatMinutes,
  formatSignedMinutes,
  parseDurationMinutes,
  remainingMinutes,
  sumDurations,
} from './calculators.model';
import './calculators.css';

export default function TimeCalculatorPage() {
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('17:30');
  const [nextDay, setNextDay] = useState(false);
  // The starting amount of time (e.g. a working day of 8 h), not a time of day.
  const [baseHours, setBaseHours] = useState('8');
  const [baseMinutes, setBaseMinutes] = useState('0');
  // Several durations can be subtracted; each row has a stable id for React keys.
  const [rows, setRows] = useState([{ id: 1, hours: '1', minutes: '45' }]);
  const [nextId, setNextId] = useState(2);
  const automaticNextDay = !!start && !!end && end < start;
  const elapsed = elapsedMinutes(start, end, nextDay);
  const duration = sumDurations(rows);
  function updateRow(id: number, change: Partial<{ hours: string; minutes: string }>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));
  }
  const base = parseDurationMinutes(baseHours, baseMinutes);
  const remaining = duration === null || base === null ? null : remainingMinutes(base, duration);

  return (
    <div className="page-stack calculator-page">
      <PageHeader
        eyebrow="Herramientas / Calculadora de horas"
        title="Las cuentas del tiempo, claras."
        description="Calcula cuánto ha pasado entre dos horas o cuánto queda de un tiempo al restarle otros."
        actions={
          <ButtonLink to={paths.percentages} icon="percent">
            Calcular porcentajes
          </ButtonLink>
        }
      />
      <div className="calculator-caption">
        <span>
          <Icon name="zap" size={15} /> Resultados al instante
        </span>
        <span className="mono">DOS FORMAS DE HACER TUS CUENTAS</span>
      </div>

      <div className="time-calculators">
        <section className="panel time-calculator" aria-labelledby="elapsed-title">
          <div className="time-calculator__heading">
            <span className="calculator-tool-icon">
              <Icon name="timer" size={23} />
            </span>
            <span className="eyebrow">01 / Entre dos horas</span>
          </div>
          <div>
            <h2 id="elapsed-title">¿Cuánto tiempo ha pasado?</h2>
            <p className="calculator-description">De una hora a otra, en horas y minutos.</p>
          </div>

          <div className="time-calculator__fields">
            <InputField
              label="Hora de inicio"
              type="time"
              value={start}
              required
              aria-invalid={!start}
              onChange={(event) => setStart(event.target.value)}
            />
            <span className="time-calculator__operator" aria-hidden="true">
              <Icon name="arrow" />
            </span>
            <InputField
              label="Hora de fin"
              type="time"
              value={end}
              required
              aria-invalid={!end}
              onChange={(event) => setEnd(event.target.value)}
            />
          </div>
          <div className="time-calculator__day-choice">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={automaticNextDay || nextDay}
                disabled={automaticNextDay}
                onChange={(event) => setNextDay(event.target.checked)}
              />
              La hora de fin es del día siguiente
            </label>
            <p className="calculator-description">
              {automaticNextDay
                ? 'La hora de fin es anterior al inicio: contamos hasta mañana.'
                : 'Actívalo si el intervalo termina mañana, incluso a la misma hora.'}
            </p>
          </div>
          {elapsed === null ? (
            <p className="calculator-error" role="status">
              Completa las dos horas para calcular el intervalo.
            </p>
          ) : null}

          <div className="time-calculator__result">
            <div className="split-label">
              <p className="eyebrow">Tiempo transcurrido</p>
              <Badge tone="accent">
                {automaticNextDay || nextDay ? 'Hasta el día siguiente' : 'Mismo día'}
              </Badge>
            </div>
            <div aria-live="polite" aria-atomic="true">
              <DurationValue minutes={elapsed} />
            </div>
            <div className="calculator-timeline" aria-hidden="true">
              <span>{start || '--:--'}</span>
              <span className="calculator-timeline__line" />
              <Icon name="arrow" size={14} />
              <span>
                {end || '--:--'}
                {automaticNextDay || nextDay ? ' (+1 día)' : ''}
              </span>
            </div>
            <CopyResult value={elapsed === null ? null : formatMinutes(elapsed)} />
          </div>
        </section>

        <section className="panel time-calculator" aria-labelledby="subtract-title">
          <div className="time-calculator__heading">
            <span className="calculator-tool-icon">
              <Icon name="minus" size={23} />
            </span>
            <span className="eyebrow">02 / Restar una duración</span>
          </div>
          <div>
            <h2 id="subtract-title">Lo que queda de un tiempo.</h2>
            <p className="calculator-description">
              Parte de una duración —tu jornada, una bolsa de horas— y réstale los tiempos que
              necesites.
            </p>
          </div>

          <div className="time-calculator__base-duration">
            <span className="eyebrow">Tiempo de partida</span>
            <DurationFields
              legend="Tiempo de partida"
              hours={baseHours}
              minutes={baseMinutes}
              onHoursChange={setBaseHours}
              onMinutesChange={setBaseMinutes}
              invalid={base === null}
            />
          </div>
          <ol className="time-calculator__subtractions" aria-label="Duraciones que quieres restar">
            {rows.map((row, index) => (
              <li key={row.id} className="time-calculator__subtract-duration">
                <span className="time-calculator__operator" aria-hidden="true">
                  <Icon name="minus" />
                </span>
                <DurationFields
                  legend={`Duración ${index + 1} que quieres restar`}
                  hours={row.hours}
                  minutes={row.minutes}
                  onHoursChange={(value) => updateRow(row.id, { hours: value })}
                  onMinutesChange={(value) => updateRow(row.id, { minutes: value })}
                  invalid={parseDurationMinutes(row.hours, row.minutes) === null}
                />
                {rows.length > 1 ? (
                  <IconButton
                    icon="close"
                    className="time-calculator__remove"
                    label={`Quitar la resta ${index + 1}`}
                    onClick={() =>
                      setRows((current) => current.filter((item) => item.id !== row.id))
                    }
                  />
                ) : null}
              </li>
            ))}
          </ol>
          <Button
            icon="plus"
            variant="ghost"
            className="time-calculator__add"
            disabled={rows.length >= MAX_SUBTRACTIONS}
            onClick={() => {
              setRows((current) => [...current, { id: nextId, hours: '0', minutes: '0' }]);
              setNextId((value) => value + 1);
            }}
          >
            Añadir otra resta
          </Button>
          {duration === null || base === null ? (
            <p className="calculator-error" role="status">
              Completa las horas enteras (0–9999) y los minutos (0–59) de cada tiempo.
            </p>
          ) : null}

          <div className="time-calculator__result time-calculator__result--accent">
            <div className="split-label">
              <p className="eyebrow">Tiempo restante</p>
              <Badge tone={remaining !== null && remaining < 0 ? 'warning' : 'accent'}>
                {remaining === null ? '—' : remaining < 0 ? 'Te pasas' : 'Te queda'}
              </Badge>
            </div>
            <div aria-live="polite" aria-atomic="true">
              {remaining !== null && remaining < 0 ? (
                <span className="calculator-value calculator-value--negative">
                  <span aria-hidden="true">−</span>
                  <DurationValue minutes={-remaining} />
                </span>
              ) : (
                <DurationValue minutes={remaining} />
              )}
            </div>
            <p className="calculator-equation mono">
              {base === null ? '—' : formatMinutes(base)}{' '}
              {rows.map((row) => {
                const minutes = parseDurationMinutes(row.hours, row.minutes);
                return (
                  <span key={row.id} className="calculator-equation__term">
                    <span>−</span> {minutes === null ? '—' : formatMinutes(minutes)}{' '}
                  </span>
                );
              })}
              <span>=</span> {remaining === null ? '—' : formatSignedMinutes(remaining)}
            </p>
            {rows.length > 1 && duration !== null ? (
              <p className="calculator-description">Total restado: {formatMinutes(duration)}</p>
            ) : null}
            <CopyResult value={remaining === null ? null : formatSignedMinutes(remaining)} />
          </div>
        </section>
      </div>

      <div className="calculator-tips">
        <div>
          <Icon name="calendar" size={18} />
          <div>
            <strong>También después de medianoche</strong>
            <p>Si la hora final es anterior a la inicial, el cálculo continúa al día siguiente.</p>
          </div>
        </div>
        <div>
          <Icon name="clock" size={18} />
          <div>
            <strong>Resta tanto tiempo como necesites</strong>
            <p>
              Admite más de 24 horas y, si lo restado supera el tiempo de partida, te dice cuánto te
              pasas.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
