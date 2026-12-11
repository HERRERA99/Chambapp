import { useEffect, useRef } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { IconButton } from '../../shared/ui/Button';
import { tx } from '../../i18n/tx';
import { entries, kindOf, pointer } from './json.model';
import type { Json } from './json.model';
import { KIND_LABEL, preview } from './jsonPreview';

/**
 * Navigable tree of a JSON document. The row of `selected` (the value under the
 * editor's cursor) is highlighted and kept in view; clicking a row selects it in the
 * editor. `isOpen` decides which containers are expanded.
 */
export function JsonTree({
  value,
  selected,
  matches,
  query,
  isOpen,
  onToggle,
  onSelect,
  onCopy,
}: {
  value: Json;
  selected: string;
  matches: Set<string> | null;
  query: string;
  isOpen: (path: string, depth: number) => boolean;
  onToggle: (path: string, open: boolean) => void;
  onSelect: (path: string) => void;
  onCopy: (text: string, done: string) => void;
}) {
  const host = useRef<HTMLUListElement>(null);
  const needle = query.trim().toLowerCase();

  // Follow the editor's cursor.
  useEffect(() => {
    const row = host.current?.querySelector<HTMLElement>(
      `[data-path="${CSS.escape(selected)}"] > .dev-tree-row`,
    );
    row?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  function node(item: Json, keys: string[], label: string, isIndex: boolean, depth: number) {
    const path = pointer(keys);
    if (matches && !matches.has(path)) return null;
    const children = entries(item);
    const kind = kindOf(item);
    // While searching, matches are always shown in context.
    const open = matches ? true : isOpen(path, depth);
    const hit =
      !!needle &&
      ((depth > 0 && label.toLowerCase().includes(needle)) ||
        (!children.length && String(item).toLowerCase().includes(needle)));
    const shownLabel = depth === 0 ? tx('raíz') : isIndex ? `[${label}]` : label;
    return (
      <li key={path} data-path={path} role="none">
        <div
          className="dev-tree-row"
          data-hit={hit}
          data-selected={selected === path}
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={selected === path}
          aria-expanded={children.length ? open : undefined}
        >
          {children.length ? (
            <button
              type="button"
              className="dev-tree-row__toggle"
              aria-expanded={open}
              onClick={() => onToggle(path, !open)}
              aria-label={
                open
                  ? tx('Contraer {{0}}', { 0: shownLabel })
                  : tx('Desplegar {{0}}', { 0: shownLabel })
              }
            >
              <Icon name={open ? 'chevron' : 'right'} size={13} />
            </button>
          ) : (
            <span className="dev-tree-row__toggle" aria-hidden="true" />
          )}
          <button
            type="button"
            className="dev-tree-row__main"
            title={tx('Ir a {{0}} en el editor', { 0: path })}
            onClick={() => onSelect(path)}
          >
            <span
              className={`dev-tree-row__key ${isIndex || depth === 0 ? 'dev-tree-row__key--index' : ''}`}
            >
              {shownLabel}
            </span>
            <span className={`dev-type dev-type--${kind}`}>{KIND_LABEL[kind]}</span>
            <code className={`dev-value dev-value--${kind}`}>{preview(item)}</code>
          </button>
          <span className="dev-tree-row__tools">
            <IconButton
              icon="copy"
              label={tx('Copiar el valor')}
              onClick={() =>
                onCopy(
                  typeof item === 'string' ? item : JSON.stringify(item, null, 2),
                  tx('Valor copiado.'),
                )
              }
            />
            <IconButton
              icon="code"
              label={tx('Copiar la ruta {{0}}', { 0: path })}
              onClick={() => onCopy(path, tx('Ruta {{0}} copiada.', { 0: path }))}
            />
          </span>
        </div>
        {children.length && open ? (
          <ul role="group">
            {children.map(([key, child]) =>
              node(child, [...keys, key], key, Array.isArray(item), depth + 1),
            )}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <ul className="dev-tree" ref={host} role="tree" aria-label={tx('Árbol del JSON')}>
      {node(value, [], '', false, 0)}
    </ul>
  );
}
