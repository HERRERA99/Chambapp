import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import type { IconName } from '../../shared/ui/Icon';
import { msg, tx } from '../../i18n/tx';
import './tutorial.css';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

// ------------------------------------------------------------------ illustrations
// Small drawings of the app made with its own colours and icons: no screenshots
// (they would get old) and nothing to read in them.

function Welcome() {
  const orbit: IconName[] = ['timer', 'tasks', 'calendar', 'clock', 'zap', 'kanban'];
  return (
    <div className="tutorial-art tutorial-art--welcome">
      <img src="/brand/favicon.svg" alt="" width="72" height="72" className="tutorial-logo" />
      {orbit.map((icon, index) => (
        <span key={icon} className="tutorial-orbit" style={{ ['--i' as string]: index }}>
          <Icon name={icon} size={18} />
        </span>
      ))}
    </div>
  );
}

function TimerArt() {
  return (
    <div className="tutorial-art">
      <div className="tutorial-window">
        <div className="tutorial-bar">
          <span className="tutorial-pill tutorial-pill--live">
            <span className="tutorial-dot" /> 01:24:07
          </span>
          <span className="tutorial-line tutorial-line--short" />
          <span className="tutorial-btn tutorial-btn--accent">
            <Icon name="pause" size={14} />
          </span>
        </div>
        <div className="tutorial-rows">
          {[72, 54, 88].map((width, index) => (
            <div key={width} className="tutorial-row" style={{ ['--d' as string]: index }}>
              <Icon name="clock" size={14} />
              <span className="tutorial-line" style={{ width: `${width}%` }} />
            </div>
          ))}
        </div>
      </div>
      <span className="tutorial-cursor" aria-hidden="true" />
    </div>
  );
}

function TasksArt() {
  const columns = [
    { color: '#ff2e56', cards: [70, 50] },
    { color: '#88cbb2', cards: [60, 80, 40] },
    { color: '#a9a4f5', cards: [55] },
  ];
  return (
    <div className="tutorial-art">
      <div className="tutorial-board">
        {columns.map((column, index) => (
          <div key={column.color} className="tutorial-column">
            <span className="tutorial-chip" style={{ background: column.color }} />
            {column.cards.map((width, card) => (
              <div
                key={card}
                className="tutorial-card"
                style={{ ['--d' as string]: index + card, borderLeftColor: column.color }}
              >
                <span className="tutorial-line" style={{ width: `${width}%` }} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function WeekArt() {
  const days = [
    { day: msg('Lun'), value: 92 },
    { day: msg('Mar'), value: 100 },
    { day: msg('Mié'), value: 74 },
    { day: msg('Jue'), value: 100 },
    { day: msg('Vie'), value: 58 },
  ];
  return (
    <div className="tutorial-art">
      <div className="tutorial-chart">
        <span className="tutorial-goal" />
        {days.map(({ day, value }, index) => (
          <div key={index} className="tutorial-col">
            <span
              className={`tutorial-bar-fill ${value >= 100 ? 'tutorial-bar-fill--done' : ''}`}
              style={{ ['--h' as string]: `${value}%`, ['--d' as string]: index }}
            />
            <span className="tutorial-day">{tx(day)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function AttendanceArt() {
  return (
    <div className="tutorial-art">
      <div className="tutorial-clock">
        <div className="tutorial-punch tutorial-punch--in">
          <Icon name="play" size={16} />
          <strong>08:58</strong>
        </div>
        <div className="tutorial-track">
          <span className="tutorial-track-fill" />
        </div>
        <div className="tutorial-punch tutorial-punch--out">
          <Icon name="stop" size={16} />
          <strong>17:32</strong>
        </div>
      </div>
    </div>
  );
}

function ExtensionArt() {
  return (
    <div className="tutorial-art">
      <div className="tutorial-window tutorial-browser">
        <div className="tutorial-bar">
          <span className="tutorial-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="tutorial-url" />
          <span className="tutorial-ext">
            <img src="/brand/favicon.svg" alt="" width="18" height="18" />
            <b>+</b>
          </span>
        </div>
        <div className="tutorial-page">
          <span className="tutorial-line tutorial-line--title" />
          <span className="tutorial-line" style={{ width: '80%' }} />
          <span className="tutorial-line" style={{ width: '64%' }} />
          <span className="tutorial-pick">
            <span className="tutorial-line" style={{ width: '100%' }} />
          </span>
        </div>
      </div>
    </div>
  );
}

function PaletteArt() {
  return (
    <div className="tutorial-art">
      <div className="tutorial-keys" aria-hidden="true">
        <kbd>{isMac ? '⌘' : 'Ctrl'}</kbd>
        <span>+</span>
        <kbd>{'K'}</kbd>
      </div>
      <div className="tutorial-window tutorial-palette">
        <div className="tutorial-bar">
          <Icon name="search" size={14} />
          <span className="tutorial-typing" />
        </div>
        {(['plus', 'timer', 'settings'] as IconName[]).map((icon, index) => (
          <div key={icon} className="tutorial-row" style={{ ['--d' as string]: index }}>
            <Icon name={icon} size={14} />
            <span className="tutorial-line" style={{ width: `${70 - index * 12}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

type Slide = { art: () => ReactNode; title: string; text: string };

const SLIDES: Slide[] = [
  {
    art: Welcome,
    title: msg('¡Bienvenido a Chambapp!'),
    text: msg('Te enseñamos lo básico en menos de un minuto. Puedes saltarlo cuando quieras.'),
  },
  {
    art: TimerArt,
    title: msg('Cronometra lo que haces'),
    text: msg(
      'Pulsa «Iniciar cronómetro» arriba y elige la tarea. Al pararlo, el tiempo queda guardado como parte de horas.',
    ),
  },
  {
    art: TasksArt,
    title: msg('Proyectos y tareas'),
    text: msg('Agrupa tu trabajo por proyectos y crea tareas para saber a qué dedicas cada hora.'),
  },
  {
    art: WeekArt,
    title: msg('Tu semana de un vistazo'),
    text: msg('Mira cuánto llevas cada día frente a tu jornada y qué te falta por imputar.'),
  },
  {
    art: AttendanceArt,
    title: msg('Ficha la entrada y la salida'),
    text: msg('Un clic al empezar y otro al terminar. Chambapp te avisa si se te olvida.'),
  },
  {
    art: ExtensionArt,
    title: msg('La extensión del navegador'),
    text: msg(
      'Añade tareas de Odoo, Jira o cualquier web con un clic y envía tus partes a Odoo sin copiar nada.',
    ),
  },
  {
    art: PaletteArt,
    title: msg('Todo a mano con {{0}}'),
    text: msg(
      'Busca tareas, páginas y acciones. Y si quieres volver a ver este tutorial, está en Ajustes.',
    ),
  },
];

/** The visual tour of the app: one idea per slide, arrows and dots to move. */
export function Tutorial({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<'next' | 'back'>('next');
  const last = index === SLIDES.length - 1;
  const slide = SLIDES[index]!;
  const Art = slide.art;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function go(next: number) {
    if (next < 0 || next >= SLIDES.length) return;
    setDirection(next > index ? 'next' : 'back');
    setIndex(next);
  }

  return (
    <dialog
      ref={ref}
      className="modal tutorial"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') go(index + 1);
        if (event.key === 'ArrowLeft') go(index - 1);
      }}
    >
      <div className="tutorial__top">
        <span className="eyebrow">
          {tx('Tutorial · {{0}} de {{1}}', { 0: index + 1, 1: SLIDES.length })}
        </span>
        <IconButton icon="close" label={tx('Saltar tutorial')} onClick={onClose} />
      </div>
      <div key={index} className={`tutorial__slide tutorial__slide--${direction}`}>
        <Art />
        <h2 id={`${id}-title`}>{tx(slide.title, { 0: isMac ? '⌘ K' : 'Ctrl K' })}</h2>
        <p id={`${id}-text`} className="muted">
          {tx(slide.text)}
        </p>
      </div>
      <div className="tutorial__nav">
        <div className="tutorial__dots" role="tablist" aria-label={tx('Pasos del tutorial')}>
          {SLIDES.map((item, position) => (
            <button
              key={item.title}
              type="button"
              role="tab"
              aria-selected={position === index}
              aria-label={tx('Paso {{0}}', { 0: position + 1 })}
              className="tutorial__dot"
              onClick={() => go(position)}
            />
          ))}
        </div>
        <div className="tutorial__actions">
          {index > 0 ? (
            <Button variant="ghost" onClick={() => go(index - 1)}>
              {tx('Atrás')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              {tx('Saltar tutorial')}
            </Button>
          )}
          <Button
            variant="primary"
            icon={last ? 'check' : 'right'}
            onClick={() => (last ? onClose() : go(index + 1))}
            autoFocus
          >
            {last ? tx('¡A trabajar!') : tx('Siguiente')}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
