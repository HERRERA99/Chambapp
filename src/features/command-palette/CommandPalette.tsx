import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { TaskAliasTag } from '../tasks/components/TaskAliasTag';
import { tx } from '../../i18n/tx';
import { searchPalette } from './paletteSearch';
import type { PaletteGroup, PaletteItem } from './paletteSearch';
import { usePaletteItems } from './usePaletteItems';

const GROUP_LABELS: Record<PaletteGroup, () => string> = {
  acciones: () => tx('Acciones'),
  navegacion: () => tx('Ir a'),
  tareas: () => tx('Tareas'),
  ajustes: () => tx('Ajustes'),
};

/** Ctrl/⌘ + K: search and run any action, page or task. Rendered only while open. */
export function CommandPalette({
  onClose,
  onSignOut,
}: {
  onClose: () => void;
  onSignOut?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const items = usePaletteItems({ onSignOut });
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const results = useMemo(() => searchPalette(items, query), [items, query]);
  const active = results[Math.min(activeIndex, results.length - 1)];

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  useEffect(() => {
    if (!active) return;
    document.getElementById(`${id}-${active.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, id]);

  function run(item: PaletteItem) {
    onClose();
    void item.run();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const last = results.length - 1;
    const current = Math.min(activeIndex, last);
    const move = (next: number) => {
      event.preventDefault();
      setActiveIndex(Math.max(0, Math.min(last, next)));
    };
    if (event.key === 'ArrowDown') move(current >= last ? 0 : current + 1);
    else if (event.key === 'ArrowUp') move(current <= 0 ? last : current - 1);
    else if (event.key === 'PageDown') move(current + 8);
    else if (event.key === 'PageUp') move(current - 8);
    else if (event.key === 'Enter' && active) {
      event.preventDefault();
      run(active);
    }
  }

  return (
    <dialog
      ref={ref}
      className="command-palette"
      aria-label={tx('Paleta de comandos')}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop (outside the panel) closes it.
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="command-palette__search">
        <Icon name="search" size={18} />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={active ? `${id}-${active.id}` : undefined}
          aria-autocomplete="list"
          aria-label={tx('Buscar acciones, páginas y tareas')}
          placeholder={tx('Buscar acciones, páginas y tareas…')}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
        />
        <kbd>{'Esc'}</kbd>
      </div>
      {results.length ? (
        <ul id={`${id}-list`} role="listbox" className="command-palette__list">
          {results.map((item, index) => {
            const heading = results[index - 1]?.group !== item.group;
            const selected = item === active;
            return (
              <li key={item.id} role="presentation">
                {heading && !query.trim() ? (
                  <span className="command-palette__group" aria-hidden="true">
                    {GROUP_LABELS[item.group]()}
                  </span>
                ) : null}
                <div
                  id={`${id}-${item.id}`}
                  role="option"
                  aria-selected={selected}
                  className={`command-palette__item ${selected ? 'command-palette__item--active' : ''}`}
                  onMouseMove={() => {
                    if (!selected) setActiveIndex(index);
                  }}
                  onClick={() => run(item)}
                >
                  <Icon name={item.icon} size={16} />
                  <span className="command-palette__text">
                    <span>
                      <TaskAliasTag alias={item.badge} />
                      {item.title}
                    </span>
                    {item.detail ? <span className="dim">{item.detail}</span> : null}
                  </span>
                  {query.trim() ? (
                    <span className="command-palette__kind dim">{GROUP_LABELS[item.group]()}</span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="command-palette__empty muted" role="status">
          {tx('Nada coincide con «{{0}}».', { 0: query.trim() })}
        </p>
      )}
      <p className="command-palette__hint dim">
        {tx('↑ ↓ para moverte · Enter para ejecutar · Esc para cerrar')}
      </p>
    </dialog>
  );
}
