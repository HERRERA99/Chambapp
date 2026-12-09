import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton } from '../../shared/ui/Button';
import { tx } from '../../i18n/tx';
import './tutorial.css';

/** One idea per slide: a drawing, a title and one or two sentences (msg() texts). */
export type TourSlide = { art: () => ReactNode; title: string; text: string };

/**
 * A visual tour in a modal: arrows, dots and the keyboard to move, skip at any time.
 * Used by the app tutorial and by the Copilot (MCP) one.
 */
export function SlideTour({
  slides,
  vars = {},
  eyebrow,
  finishLabel,
  onFinish,
  onClose,
}: {
  slides: TourSlide[];
  /** Values for {{n}} in titles and texts. */
  vars?: Record<string, string | number>;
  /** msg() text with {{0}} (current slide) and {{1}} (total). */
  eyebrow: string;
  /** msg() text of the last slide's button. */
  finishLabel: string;
  /** What the last button does (defaults to closing). */
  onFinish?: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<'next' | 'back'>('next');
  const last = index === slides.length - 1;
  const slide = slides[index]!;
  const Art = slide.art;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  function go(next: number) {
    if (next < 0 || next >= slides.length) return;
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
        <span className="eyebrow">{tx(eyebrow, { 0: index + 1, 1: slides.length })}</span>
        <IconButton icon="close" label={tx('Saltar tutorial')} onClick={onClose} />
      </div>
      <div key={index} className={`tutorial__slide tutorial__slide--${direction}`}>
        <Art />
        <h2 id={`${id}-title`}>{tx(slide.title, vars)}</h2>
        <p id={`${id}-text`} className="muted">
          {tx(slide.text, vars)}
        </p>
      </div>
      <div className="tutorial__nav">
        <div className="tutorial__dots" role="tablist" aria-label={tx('Pasos del tutorial')}>
          {slides.map((item, position) => (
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
            onClick={() => (last ? (onFinish ?? onClose)() : go(index + 1))}
            autoFocus
          >
            {last ? tx(finishLabel) : tx('Siguiente')}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
