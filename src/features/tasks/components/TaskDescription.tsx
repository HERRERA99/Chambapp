import { useLayoutEffect, useRef, useState } from 'react';
import { MarkdownPreview } from '../../../shared/ui/MarkdownPreview';
import { Button } from '../../../shared/ui/Button';
import { tx } from '../../../i18n/tx';

/** Description of a task, rendered as Markdown; long ones start folded. */
export function TaskDescription({ content }: { content: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [content]);

  const folded = !open && overflows;
  return (
    <section className="task-description" aria-label={tx('Descripción')}>
      <div
        ref={box}
        className={`task-description__body ${open ? 'task-description__body--open' : ''} ${folded ? 'task-description__body--folded' : ''}`}
      >
        <MarkdownPreview content={content} />
      </div>
      {overflows || open ? (
        <Button
          variant="ghost"
          icon={open ? 'minimize' : 'maximize'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? tx('Mostrar menos') : tx('Mostrar toda la descripción')}
        </Button>
      ) : null}
    </section>
  );
}
