import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { paths } from '../../app/paths';
import { ButtonLink, IconButton } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { ToolHeader } from '../../shared/ui/ToolHeader';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import {
  CopyFormatSwitch,
  DurationInput,
  DurationPresets,
  DurationValue,
} from './CalculatorControls';
import { formatDecimal, formatHuman, useCopyDuration, useCopyFormat } from './copyFormat';
import { elapsedMinutes, formatClockDuration, parseDurationText } from './calculators.model';
import './calculators.css';
import { tx } from '../../i18n/tx';

type Row = { id: number; sign: 1 | -1; value: string; note: string };

const MAX_ROWS = 30;
const BREAK_PRESETS = [0, 15, 30, 45, 60] as const;

function nowClock() {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

const clockMinutes = (time: string) =>
  /^\d{2}:\d{2}$/.test(time) ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) : null;

export default function TimeCalculatorPage() {
  const [format, setFormat] = useCopyFormat();
  const copyDuration = useCopyDuration(format);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('17:30');
  const [nextDay, setNextDay] = useState(false);
  const [pause, setPause] = useState('0:30');
  const [base, setBase] = useState('8:00');
  const [rows, setRows] = useState<Row[]>([{ id: 1, sign: -1, value: '1:45', note: '' }]);
  const [nextId, setNextId] = useState(2);
  const [convert, setConvert] = useState('7,75');
  const ledger = useRef<HTMLOListElement>(null);
  const notify = useFeedback();
  const focusNew = useRef(false);
  // Focus a new row's duration, so a list can be typed with Enter between values.
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    ledger.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus();
  }, [rows.length]);

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(tx('«{{0}}» copiado.', { 0: text }));
    } catch {
      notify(tx('No se pudo copiar. Puedes seleccionar el resultado y copiarlo.'));
    }
  }

  // ----- between two times
  const automaticNextDay = !!start && !!end && end < start;
  const elapsed = elapsedMinutes(start, end, nextDay);
  const pauseMinutes = pause.trim() ? parseDurationText(pause) : 0;
  const net = elapsed === null || pauseMinutes === null ? null : elapsed - pauseMinutes;
  const crossesMidnight = automaticNextDay || nextDay;
  const startAt = clockMinutes(start);
  const span = elapsed ?? 0;

  // ----- add and subtract
  const baseMinutes = base.trim() ? parseDurationText(base) : 0;
  const values = rows.map((row) => (row.value.trim() ? parseDurationText(row.value) : 0));
  const invalidRows = values.some((value) => value === null) || baseMinutes === null;
  const total = invalidRows
    ? null
    : values.reduce<number>((sum, value, index) => sum + rows[index]!.sign * value!, baseMinutes!);
  const added = rows.reduce(
    (sum, row, index) => sum + (row.sign > 0 ? (values[index] ?? 0) : 0),
    0,
  );
  const subtracted = rows.reduce(
    (sum, row, index) => sum + (row.sign < 0 ? (values[index] ?? 0) : 0),
    0,
  );

  // ----- convert
  const converted = parseDurationText(convert);

  function addRow(sign: 1 | -1 = -1, value = '', note = '') {
    if (rows.length >= MAX_ROWS) return;
    setRows((current) => [...current, { id: nextId, sign, value, note }]);
    setNextId((id) => id + 1);
    focusNew.current = true;
  }
  function updateRow(id: number, change: Partial<Row>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));
  }

  return (
    <div className="page-stack calc-page">
      <ToolHeader
        icon="calculator"
        title={tx('Calculadora de horas')}
        description={tx(
          'Cuánto hay entre dos horas, sumas y restas de duraciones y paso a horas decimales.',
        )}
        actions={
          <>
            <CopyFormatSwitch value={format} onChange={setFormat} />
            <ButtonLink to={paths.percentages} icon="percent" variant="ghost">
              {tx('Porcentajes')}
            </ButtonLink>
          </>
        }
      />

      <div className="tc-layout">
        <div className="tc-column">
          <section className="calc-card" aria-labelledby="tc-span-title">
            <div className="calc-card__head">
              <span className="calc-card__icon">
                <Icon name="timer" size={16} />
              </span>
              <div>
                <p className="eyebrow">{tx('Entre dos horas')}</p>
                <h2 id="tc-span-title">{tx('¿Cuánto tiempo ha pasado?')}</h2>
              </div>
            </div>
            <div className="tc-times">
              <label className="tc-time">
                <span className="calc-duration__label">{tx('Inicio')}</span>
                <span className="tc-time__field">
                  <input
                    type="time"
                    value={start}
                    required
                    aria-invalid={!start}
                    onChange={(event) => setStart(event.target.value)}
                  />
                  <button type="button" className="calc-chip" onClick={() => setStart(nowClock())}>
                    {tx('Ahora')}
                  </button>
                </span>
              </label>
              <IconButton
                icon="refresh"
                className="tc-swap"
                label={tx('Intercambiar inicio y fin')}
                onClick={() => {
                  setStart(end);
                  setEnd(start);
                }}
              />
              <label className="tc-time">
                <span className="calc-duration__label">{tx('Fin')}</span>
                <span className="tc-time__field">
                  <input
                    type="time"
                    value={end}
                    required
                    aria-invalid={!end}
                    onChange={(event) => setEnd(event.target.value)}
                  />
                  <button type="button" className="calc-chip" onClick={() => setEnd(nowClock())}>
                    {tx('Ahora')}
                  </button>
                </span>
              </label>
            </div>

            {/* The interval on a 24 h track (two days when it ends tomorrow). */}
            <div
              className="tc-track"
              aria-hidden="true"
              data-two-days={crossesMidnight}
              style={
                {
                  '--from': `${((startAt ?? 0) / (crossesMidnight ? 2880 : 1440)) * 100}%`,
                  '--width': `${(span / (crossesMidnight ? 2880 : 1440)) * 100}%`,
                } as CSSProperties
              }
            >
              <span className="tc-track__span" />
              <span className="tc-track__labels mono">
                <span>0:00</span>
                <span>{crossesMidnight ? tx('+1 día') : '12:00'}</span>
                <span>{crossesMidnight ? '24:00' : '24:00'}</span>
              </span>
            </div>

            <div className="tc-options">
              <DurationInput
                label={tx('Descanso')}
                value={pause}
                onChange={setPause}
                hint={false}
                size="compact"
              />
              <DurationPresets
                label={tx('Descansos habituales')}
                presets={BREAK_PRESETS}
                value={pauseMinutes}
                onPick={(minutes) => setPause(formatClockDuration(minutes))}
              />
              <label className="checkbox-label tc-next-day">
                <input
                  type="checkbox"
                  checked={crossesMidnight}
                  disabled={automaticNextDay}
                  onChange={(event) => setNextDay(event.target.checked)}
                />
                {automaticNextDay
                  ? tx('Termina al día siguiente (el fin es anterior al inicio)')
                  : tx('Termina al día siguiente')}
              </label>
            </div>

            <div className="calc-result" aria-live="polite" aria-atomic="true">
              <div>
                <span className="eyebrow">
                  {pauseMinutes ? tx('Tiempo neto') : tx('Tiempo transcurrido')}
                </span>
                <DurationValue minutes={net} />
                {pauseMinutes && elapsed !== null ? (
                  <span className="calc-result__detail mono">
                    {tx('{{0}} − {{1}} de descanso', {
                      0: formatHuman(elapsed),
                      1: formatHuman(pauseMinutes),
                    })}
                  </span>
                ) : null}
              </div>
              <div className="calc-result__actions">
                <button
                  type="button"
                  className="calc-copy"
                  disabled={net === null}
                  onClick={() => void copyDuration(net)}
                >
                  <Icon name="copy" size={14} /> {tx('Copiar')}
                </button>
                <button
                  type="button"
                  className="calc-chip"
                  disabled={net === null || net < 0}
                  title={tx('Añadir este tiempo a «Sumar y restar»')}
                  onClick={() =>
                    net !== null && addRow(1, formatClockDuration(net), `${start}–${end}`)
                  }
                >
                  <Icon name="plus" size={13} /> {tx('Llevar a la suma')}
                </button>
              </div>
            </div>
            {net !== null && net < 0 ? (
              <p className="calc-error" role="status">
                {tx('El descanso es más largo que el intervalo.')}
              </p>
            ) : null}
          </section>

          <section className="calc-card" aria-labelledby="tc-convert-title">
            <div className="calc-card__head">
              <span className="calc-card__icon">
                <Icon name="refresh" size={16} />
              </span>
              <div>
                <p className="eyebrow">{tx('Conversor')}</p>
                <h2 id="tc-convert-title">{tx('Decimales ↔ horas y minutos')}</h2>
              </div>
            </div>
            <DurationInput
              label={tx('Duración en cualquier formato')}
              value={convert}
              onChange={setConvert}
              hint={false}
              placeholder="7,75"
            />
            <ul className="tc-formats">
              {[
                {
                  label: tx('Horas y minutos'),
                  text: converted === null ? '—' : formatHuman(converted),
                },
                {
                  label: tx('Reloj'),
                  text: converted === null ? '—' : formatClockDuration(converted),
                },
                {
                  label: tx('Horas decimales'),
                  text: converted === null ? '—' : formatDecimal(converted),
                },
                { label: tx('Minutos'), text: converted === null ? '—' : String(converted) },
              ].map((item) => (
                <li key={item.label}>
                  <span className="eyebrow">{item.label}</span>
                  <button
                    type="button"
                    disabled={converted === null}
                    title={tx('Copiar')}
                    onClick={() => void copyText(item.text)}
                  >
                    <strong className="mono">{item.text}</strong>
                    <Icon name="copy" size={13} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="calc-card tc-ledger" aria-labelledby="tc-ledger-title">
          <div className="calc-card__head">
            <span className="calc-card__icon">
              <Icon name="plus" size={16} />
            </span>
            <div>
              <p className="eyebrow">{tx('Duraciones')}</p>
              <h2 id="tc-ledger-title">{tx('Sumar y restar')}</h2>
            </div>
            <div className="calc-card__tools">
              <button
                type="button"
                className="calc-chip"
                onClick={() => {
                  setBase('');
                  setRows([{ id: nextId, sign: 1, value: '', note: '' }]);
                  setNextId((id) => id + 1);
                }}
              >
                <Icon name="trash" size={13} /> {tx('Vaciar')}
              </button>
            </div>
          </div>

          <div className="tc-ledger__base">
            <DurationInput
              label={tx('Tiempo de partida')}
              value={base}
              onChange={setBase}
              placeholder="0:00"
            />
            <DurationPresets
              label={tx('Jornadas habituales')}
              presets={[420, 450, 480, 510, 2400]}
              value={baseMinutes}
              onPick={(minutes) => setBase(formatClockDuration(minutes))}
            />
          </div>

          <ol className="tc-rows" ref={ledger} aria-label={tx('Duraciones que sumas o restas')}>
            {rows.map((row, index) => (
              <li key={row.id} className="tc-row" data-sign={row.sign > 0 ? 'plus' : 'minus'}>
                <button
                  type="button"
                  className="tc-row__sign"
                  aria-label={
                    row.sign > 0
                      ? tx('Fila {{0}}: suma. Cambiar a resta', { 0: index + 1 })
                      : tx('Fila {{0}}: resta. Cambiar a suma', { 0: index + 1 })
                  }
                  title={tx('Cambiar entre sumar y restar')}
                  onClick={() => updateRow(row.id, { sign: row.sign > 0 ? -1 : 1 })}
                >
                  {row.sign > 0 ? '+' : '−'}
                </button>
                <DurationInput
                  label={tx('Duración {{0}}', { 0: index + 1 })}
                  hideLabel
                  hint={false}
                  size="compact"
                  value={row.value}
                  onChange={(value) => updateRow(row.id, { value })}
                  onEnter={() => addRow(row.sign)}
                />
                <label className="tc-row__note">
                  <span className="sr-only">{tx('Nota de la fila {{0}}', { 0: index + 1 })}</span>
                  <input
                    value={row.note}
                    placeholder={tx('Nota (opcional)')}
                    onChange={(event) => updateRow(row.id, { note: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        addRow(row.sign);
                      }
                    }}
                  />
                </label>
                <span className="tc-row__value mono" data-invalid={values[index] === null}>
                  {values[index] === null
                    ? tx('No válido')
                    : `${row.sign > 0 ? '+' : '−'}${formatHuman(values[index]!)}`}
                </span>
                <IconButton
                  icon="close"
                  label={tx('Quitar la fila {{0}}', { 0: index + 1 })}
                  disabled={rows.length <= 1}
                  onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))}
                />
              </li>
            ))}
          </ol>
          <div className="tc-ledger__add">
            <button
              type="button"
              className="calc-add"
              disabled={rows.length >= MAX_ROWS}
              onClick={() => addRow(1)}
            >
              <Icon name="plus" size={14} /> {tx('Sumar')}
            </button>
            <button
              type="button"
              className="calc-add"
              disabled={rows.length >= MAX_ROWS}
              onClick={() => addRow(-1)}
            >
              <Icon name="minus" size={14} /> {tx('Restar')}
            </button>
            <span className="muted">{tx('Intro en una fila añade otra.')}</span>
          </div>

          <div className="calc-result calc-result--accent" aria-live="polite" aria-atomic="true">
            <div>
              <span className="eyebrow">
                {total !== null && total < 0 ? tx('Te pasas') : tx('Resultado')}
              </span>
              <DurationValue minutes={total} />
              <span className="calc-result__detail mono">
                {baseMinutes === null ? '—' : formatHuman(baseMinutes)}
                {added ? ` + ${formatHuman(added)}` : ''}
                {subtracted ? ` − ${formatHuman(subtracted)}` : ''}
              </span>
            </div>
            <div className="calc-result__actions">
              <button
                type="button"
                className="calc-copy"
                disabled={total === null}
                onClick={() => void copyDuration(total)}
              >
                <Icon name="copy" size={14} /> {tx('Copiar')}
              </button>
            </div>
          </div>
          {invalidRows ? (
            <p className="calc-error" role="status">
              {tx('Revisa las duraciones marcadas: escribe 1:45, 1h45, 1,75 o 105m.')}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
