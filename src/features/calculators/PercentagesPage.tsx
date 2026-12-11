import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { DateTime } from 'luxon';
import { paths } from '../../app/paths';
import { ButtonLink, IconButton } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { ToolHeader } from '../../shared/ui/ToolHeader';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { useAttendance } from '../attendance/useAttendance';
import { useWorkspace } from '../workspace/useWorkspace';
import { dashboardSummary } from '../dashboard/dashboardSelectors';
import {
  CopyFormatSwitch,
  DurationInput,
  DurationPresets,
  DurationValue,
} from './CalculatorControls';
import { formatForCopy, formatHuman, useCopyDuration, useCopyFormat } from './copyFormat';
import {
  parseDurationText,
  parsePercentage,
  percentageMinutes,
  splitByPercentages,
  todayWorkedSeconds,
} from './calculators.model';
import './calculators.css';
import { currentLocale } from '../../i18n';
import { msg, tx } from '../../i18n/tx';

type Source = 'manual' | 'target' | 'worked';

const SOURCES: readonly { value: Source; label: string; icon: 'edit' | 'flag' | 'timer' }[] = [
  { value: 'manual', label: msg('Escribir'), icon: 'edit' },
  { value: 'target', label: msg('Jornada de hoy'), icon: 'flag' },
  { value: 'worked', label: msg('Fichado hoy'), icon: 'timer' },
];
const BASE_PRESETS = [240, 360, 420, 450, 480, 510, 2400] as const;
const COMMON = [10, 20, 25, 30, 40, 50, 60, 70, 75, 80, 90, 100] as const;
const HIGHLIGHT = new Set<number>([80, 90]);
const MAX_SHARES = 12;

type Share = { id: number; name: string; percentage: string };

/** A stable hue per row of the split, like the projects on the task board. */
const hue = (index: number) => (index * 67 + 340) % 360;

export default function PercentagesPage() {
  const { data, isLoading } = useWorkspace();
  const attendance = useAttendance();
  const notify = useFeedback();
  const [format, setFormat] = useCopyFormat();
  const copyDuration = useCopyDuration(format);
  const [source, setSource] = useState<Source>('manual');
  const [base, setBase] = useState('8:00');
  const [percentage, setPercentage] = useState('85');
  const [reverse, setReverse] = useState('6:00');
  const [shares, setShares] = useState<Share[]>([
    { id: 1, name: tx('Proyecto A'), percentage: '50' },
    { id: 2, name: tx('Proyecto B'), percentage: '30' },
    { id: 3, name: tx('Reuniones'), percentage: '20' },
  ]);
  const [nextId, setNextId] = useState(4);

  const zone = data?.profile.zona_horaria ?? 'Europe/Madrid';
  const workedSeconds = useMemo(
    () => (data ? todayWorkedSeconds(data.fichajes, zone, attendance.now) : null),
    [data, zone, attendance.now],
  );
  const targetSeconds = useMemo(() => {
    if (!data) return null;
    const today = DateTime.fromISO(attendance.now, { zone }).toISODate();
    if (!today) return null;
    try {
      return dashboardSummary(data, today, attendance.now).today.targetSeconds;
    } catch {
      return null;
    }
  }, [data, zone, attendance.now]);

  const manualMinutes = parseDurationText(base);
  const baseSeconds =
    source === 'manual'
      ? manualMinutes === null
        ? null
        : manualMinutes * 60
      : source === 'target'
        ? targetSeconds
        : workedSeconds;
  const baseMinutes = baseSeconds === null ? null : Math.floor(baseSeconds / 60);
  const customPercentage = parsePercentage(percentage);
  const customMinutes =
    baseSeconds !== null && customPercentage !== null
      ? percentageMinutes(baseSeconds, customPercentage)
      : null;
  const reverseMinutes = parseDurationText(reverse);
  const reversePercent =
    baseSeconds && reverseMinutes !== null ? ((reverseMinutes * 60) / baseSeconds) * 100 : null;
  const sharePercentages = shares.map((share) => parsePercentage(share.percentage));
  const shareMinutes =
    baseMinutes === null
      ? shares.map(() => null)
      : splitByPercentages(baseMinutes, sharePercentages);
  const sharedPercent = sharePercentages.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const sharedMinutes = shareMinutes.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const live = source === 'worked' && attendance.active !== null;
  const percentFormat = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 });

  function updateShare(id: number, change: Partial<Share>) {
    setShares((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)));
  }
  function addShare() {
    if (shares.length >= MAX_SHARES) return;
    const left = Math.max(0, Math.round((100 - sharedPercent) * 100) / 100);
    setShares((current) => [
      ...current,
      { id: nextId, name: tx('Parte {{0}}', { 0: current.length + 1 }), percentage: String(left) },
    ]);
    setNextId((value) => value + 1);
  }
  function equalSplit() {
    const each = Math.round((100 / shares.length) * 100) / 100;
    setShares((current) => current.map((item) => ({ ...item, percentage: String(each) })));
  }
  async function copySplit() {
    const text = shares
      .map((share, index) => {
        const minutes = shareMinutes[index];
        return `${share.name || tx('Parte {{0}}', { 0: index + 1 })}\t${share.percentage} %\t${
          minutes === null || minutes === undefined ? '—' : formatForCopy(minutes, format)
        }`;
      })
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify(tx('Reparto copiado.'));
    } catch {
      notify(tx('No se pudo copiar. Puedes seleccionar el resultado y copiarlo.'));
    }
  }

  const sourceNote =
    source === 'manual'
      ? null
      : source === 'target'
        ? targetSeconds === null
          ? isLoading
            ? tx('Cargando tu jornada…')
            : tx('No se pudo calcular tu jornada de hoy.')
          : targetSeconds === 0
            ? tx('Hoy no tienes jornada: es libre, festivo o vacaciones.')
            : tx('Tu jornada objetivo de hoy, según tu horario y tus ausencias.')
        : workedSeconds === null
          ? isLoading
            ? tx('Cargando tus fichajes…')
            : tx('No se pudieron cargar tus fichajes.')
          : workedSeconds === 0
            ? tx('Todavía no hay tiempo fichado hoy.')
            : tx('Tus fichajes de hoy y el tramo en curso, sin los descansos.');

  return (
    <div className="page-stack calc-page">
      <ToolHeader
        icon="percent"
        title={tx('Porcentajes de tu jornada')}
        description={tx(
          'Convierte porcentajes en horas y minutos, al revés, y reparte tu tiempo entre proyectos.',
        )}
        actions={
          <>
            <CopyFormatSwitch value={format} onChange={setFormat} />
            <ButtonLink to={paths.timeCalculator} icon="calculator" variant="ghost">
              {tx('Calculadora de horas')}
            </ButtonLink>
          </>
        }
      />

      <div className="pct-layout">
        <aside className="calc-card pct-base" aria-labelledby="pct-base-title">
          <div className="calc-card__head">
            <span className="calc-card__icon">
              <Icon name="clock" size={16} />
            </span>
            <div>
              <p className="eyebrow">{tx('El 100 %')}</p>
              <h2 id="pct-base-title">{tx('Tu tiempo base')}</h2>
            </div>
          </div>
          <div className="pct-sources" role="group" aria-label={tx('Origen del tiempo base')}>
            {SOURCES.map((item) => (
              <button
                key={item.value}
                type="button"
                aria-pressed={source === item.value}
                onClick={() => setSource(item.value)}
              >
                <Icon name={item.icon} size={15} />
                {tx(item.label)}
              </button>
            ))}
          </div>
          {source === 'manual' ? (
            <>
              <DurationInput
                label={tx('Tiempo base')}
                value={base}
                onChange={setBase}
                size="large"
              />
              <DurationPresets
                label={tx('Duraciones habituales')}
                presets={BASE_PRESETS}
                value={manualMinutes}
                onPick={(minutes) =>
                  setBase(`${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`)
                }
              />
            </>
          ) : (
            <p className="pct-base__note">
              {live ? <span className="calc-live-dot" aria-hidden="true" /> : null}
              {sourceNote}
            </p>
          )}
          <div className="pct-base__total" aria-live="polite">
            <span className="eyebrow">{tx('100 % de tu tiempo')}</span>
            <DurationValue minutes={baseMinutes} size="large" />
          </div>
          <p className="calc-footnote">
            <Icon name="info" size={14} />
            {tx('Los resultados se redondean al minuto más cercano.')}
          </p>
        </aside>

        <div className="pct-main">
          <section className="calc-card" aria-labelledby="pct-common-title">
            <div className="calc-card__head">
              <span className="calc-card__icon">
                <Icon name="grid" size={16} />
              </span>
              <div>
                <p className="eyebrow">{tx('De un vistazo')}</p>
                <h2 id="pct-common-title">{tx('Porcentajes habituales')}</h2>
              </div>
              <span className="calc-card__hint">{tx('Pulsa uno para copiarlo')}</span>
            </div>
            <ul className="pct-tiles">
              {COMMON.map((preset, index) => {
                const minutes =
                  baseSeconds === null ? null : percentageMinutes(baseSeconds, preset);
                return (
                  <li key={preset} style={{ '--i': index } as CSSProperties}>
                    <button
                      type="button"
                      className="pct-tile"
                      data-highlight={HIGHLIGHT.has(preset)}
                      disabled={minutes === null}
                      onClick={() => void copyDuration(minutes)}
                      aria-label={
                        minutes === null
                          ? `${preset} %`
                          : tx('{{0}} %: {{1}}. Copiar', { 0: preset, 1: formatHuman(minutes) })
                      }
                    >
                      <span className="pct-tile__percent">
                        {preset}
                        <small>%</small>
                      </span>
                      <DurationValue minutes={minutes} size="small" />
                      <span className="pct-tile__track" aria-hidden="true">
                        <span style={{ width: `${preset}%` }} />
                      </span>
                      <Icon name="copy" size={13} className="pct-tile__copy" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <div className="pct-pair">
            <section className="calc-card calc-card--accent" aria-labelledby="pct-custom-title">
              <div className="calc-card__head">
                <span className="calc-card__icon">
                  <Icon name="percent" size={16} />
                </span>
                <div>
                  <p className="eyebrow">{tx('Porcentaje → tiempo')}</p>
                  <h2 id="pct-custom-title">{tx('Tu propio porcentaje')}</h2>
                </div>
              </div>
              <div className="pct-custom">
                <label className="pct-number">
                  <span className="sr-only">{tx('Porcentaje personalizado')}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={percentage}
                    aria-invalid={customPercentage === null}
                    onChange={(event) => setPercentage(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                      event.preventDefault();
                      const step = (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
                      setPercentage(
                        String(Math.min(100, Math.max(0, (customPercentage ?? 0) + step))),
                      );
                    }}
                  />
                  <span aria-hidden="true">%</span>
                </label>
                <Icon name="arrow" size={18} className="pct-custom__arrow" />
                <div aria-live="polite" aria-atomic="true">
                  <DurationValue minutes={customMinutes} size="medium" />
                </div>
              </div>
              <input
                className="calc-slider"
                aria-label={tx('Ajustar porcentaje personalizado')}
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={customPercentage ?? 0}
                style={{ '--value': `${customPercentage ?? 0}%` } as CSSProperties}
                onChange={(event) => setPercentage(event.target.value)}
              />
              {customPercentage === null ? (
                <p className="calc-error" role="status">
                  {tx('Introduce un porcentaje entre 0 y 100.')}
                </p>
              ) : null}
              <button
                type="button"
                className="calc-copy"
                disabled={customMinutes === null}
                onClick={() => void copyDuration(customMinutes)}
              >
                <Icon name="copy" size={14} /> {tx('Copiar resultado')}
              </button>
            </section>

            <section className="calc-card" aria-labelledby="pct-reverse-title">
              <div className="calc-card__head">
                <span className="calc-card__icon">
                  <Icon name="refresh" size={16} />
                </span>
                <div>
                  <p className="eyebrow">{tx('Tiempo → porcentaje')}</p>
                  <h2 id="pct-reverse-title">{tx('¿Qué parte es?')}</h2>
                </div>
              </div>
              <DurationInput label={tx('Tiempo')} value={reverse} onChange={setReverse} />
              <div className="pct-reverse" aria-live="polite">
                <strong className="pct-reverse__value">
                  {reversePercent === null ? '—' : percentFormat.format(reversePercent)}
                  <small>%</small>
                </strong>
                <span className="muted">
                  {baseMinutes === null
                    ? tx('Elige antes tu tiempo base.')
                    : tx('de {{0}}', { 0: formatHuman(baseMinutes) })}
                </span>
              </div>
              <span className="pct-track" aria-hidden="true">
                <span
                  data-over={(reversePercent ?? 0) > 100}
                  style={{ width: `${Math.min(100, reversePercent ?? 0)}%` }}
                />
              </span>
              {reversePercent !== null && reversePercent > 100 ? (
                <p className="calc-error" role="status">
                  {tx('Supera tu tiempo base.')}
                </p>
              ) : null}
            </section>
          </div>

          <section className="calc-card" aria-labelledby="pct-split-title">
            <div className="calc-card__head">
              <span className="calc-card__icon">
                <Icon name="kanban" size={16} />
              </span>
              <div>
                <p className="eyebrow">{tx('Para imputar')}</p>
                <h2 id="pct-split-title">{tx('Reparte tu tiempo')}</h2>
              </div>
              <div className="calc-card__tools">
                <button type="button" className="calc-chip" onClick={equalSplit}>
                  {tx('A partes iguales')}
                </button>
                <button type="button" className="calc-chip" onClick={() => void copySplit()}>
                  <Icon name="copy" size={13} /> {tx('Copiar reparto')}
                </button>
              </div>
            </div>
            <div className="pct-flow" aria-hidden="true">
              {shares.map((share, index) => (
                <span
                  key={share.id}
                  style={
                    {
                      flexGrow: Math.max(0, sharePercentages[index] ?? 0),
                      '--hue': hue(index),
                    } as CSSProperties
                  }
                />
              ))}
              {sharedPercent < 100 ? (
                <span className="pct-flow__free" style={{ flexGrow: 100 - sharedPercent }} />
              ) : null}
            </div>
            <ol className="pct-shares">
              {shares.map((share, index) => {
                const minutes = shareMinutes[index] ?? null;
                return (
                  <li
                    key={share.id}
                    className="pct-share"
                    style={{ '--hue': hue(index) } as CSSProperties}
                  >
                    <span className="pct-share__dot" aria-hidden="true" />
                    <label className="pct-share__name">
                      <span className="sr-only">
                        {tx('Nombre de la parte {{0}}', { 0: index + 1 })}
                      </span>
                      <input
                        value={share.name}
                        placeholder={tx('Parte {{0}}', { 0: index + 1 })}
                        onChange={(event) => updateShare(share.id, { name: event.target.value })}
                      />
                    </label>
                    <label className="pct-share__percent">
                      <span className="sr-only">
                        {tx('Porcentaje de la parte {{0}}', { 0: index + 1 })}
                      </span>
                      <input
                        inputMode="decimal"
                        value={share.percentage}
                        aria-invalid={sharePercentages[index] === null}
                        onChange={(event) =>
                          updateShare(share.id, { percentage: event.target.value })
                        }
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            addShare();
                          }
                        }}
                      />
                      <span aria-hidden="true">%</span>
                    </label>
                    <button
                      type="button"
                      className="pct-share__result"
                      disabled={minutes === null}
                      title={tx('Copiar')}
                      onClick={() => void copyDuration(minutes)}
                    >
                      <DurationValue minutes={minutes} size="small" />
                    </button>
                    <IconButton
                      icon="close"
                      label={tx('Quitar la parte {{0}}', { 0: index + 1 })}
                      disabled={shares.length <= 1}
                      onClick={() =>
                        setShares((current) => current.filter((item) => item.id !== share.id))
                      }
                    />
                  </li>
                );
              })}
            </ol>
            <div className="pct-split__foot">
              <button
                type="button"
                className="calc-add"
                disabled={shares.length >= MAX_SHARES}
                onClick={addShare}
              >
                <Icon name="plus" size={14} /> {tx('Añadir parte')}
              </button>
              <span
                className="pct-split__sum mono"
                data-state={
                  Math.abs(sharedPercent - 100) < 0.005
                    ? 'ok'
                    : sharedPercent > 100
                      ? 'over'
                      : 'under'
                }
              >
                {tx('{{0}} % repartido', { 0: percentFormat.format(sharedPercent) })}
                {baseMinutes !== null ? ` · ${formatHuman(sharedMinutes)}` : ''}
              </span>
              <span className="muted pct-split__left">
                {Math.abs(sharedPercent - 100) < 0.005
                  ? tx('Todo repartido.')
                  : sharedPercent > 100
                    ? tx('Te pasas en {{0}} %.', { 0: percentFormat.format(sharedPercent - 100) })
                    : baseMinutes === null
                      ? tx('Quedan {{0}} %.', { 0: percentFormat.format(100 - sharedPercent) })
                      : tx('Quedan {{0}} % ({{1}}).', {
                          0: percentFormat.format(100 - sharedPercent),
                          1: formatHuman(Math.max(0, baseMinutes - sharedMinutes)),
                        })}
              </span>
            </div>
            <p className="calc-footnote">
              <Icon name="info" size={14} />
              {tx(
                'Los minutos se reparten para que la suma cuadre exactamente. Intro en un porcentaje añade otra parte.',
              )}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
