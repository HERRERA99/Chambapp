import { Icon } from '../../shared/ui/Icon';
import { IconButton } from '../../shared/ui/Button';
import { tx } from '../../i18n/tx';
import {
  entries,
  kindOf,
  parentPointer,
  pointer,
  pointerKeys,
  tableColumns,
  valueAt,
} from './json.model';
import type { Json } from './json.model';
import { preview } from './jsonPreview';

/** Rows drawn at most: a table of thousands of rows is not readable anyway. */
const MAX_ROWS = 500;

function Cell({
  value,
  path,
  onOpen,
}: {
  value: Json | undefined;
  path: string;
  onOpen: (path: string) => void;
}) {
  if (value === undefined) return <span className="dev-table__missing">—</span>;
  const kind = kindOf(value);
  const container = kind === 'object' || kind === 'array';
  return container ? (
    <button
      type="button"
      className={`dev-table__drill dev-value dev-value--${kind}`}
      title={tx('Abrir {{0}} como tabla', { 0: path })}
      onClick={() => onOpen(path)}
    >
      {preview(value)}
    </button>
  ) : (
    <code
      className={`dev-value dev-value--${kind}`}
      title={typeof value === 'string' ? value : undefined}
    >
      {typeof value === 'string' ? value : JSON.stringify(value)}
    </code>
  );
}

/**
 * The value at `path` as a table: a list of objects with a column per key, any other
 * list or object as index/key and value. Clicking a row selects it in the editor; a
 * nested list or object opens as a table itself.
 */
export function JsonTable({
  root,
  path,
  onOpen,
  onSelect,
}: {
  root: Json;
  /** Container to show; it must exist in `root`. */
  path: string;
  /** Show another container (and select it in the editor). */
  onOpen: (path: string) => void;
  /** Select a value in the editor. */
  onSelect: (path: string) => void;
}) {
  const keys = pointerKeys(path);
  const value = valueAt(root, path) ?? null;
  const items = entries(value);
  const isList = Array.isArray(value);
  const columns = isList ? tableColumns(value as Json[]) : [];
  const shown = items.slice(0, MAX_ROWS);
  const child = (key: string) => pointer([...keys, key]);

  return (
    <div className="dev-table-view">
      <nav className="dev-table-view__crumbs" aria-label={tx('Ruta de la tabla')}>
        <IconButton
          icon="up"
          label={tx('Subir un nivel')}
          disabled={path === '/'}
          onClick={() => onOpen(parentPointer(path))}
        />
        <button type="button" onClick={() => onOpen('/')}>
          {tx('raíz')}
        </button>
        {keys.map((key, index) => (
          <span key={index}>
            <Icon name="right" size={12} />
            <button type="button" onClick={() => onOpen(pointer(keys.slice(0, index + 1)))}>
              {key}
            </button>
          </span>
        ))}
        <span className="dev-table-view__count mono">
          {isList
            ? tx('{{0}} filas', { 0: items.length })
            : tx('{{0}} claves', { 0: items.length })}
        </span>
      </nav>
      {items.length === 0 ? (
        <div className="dev-empty">
          <Icon name="grid" size={28} />
          <p>{isList ? tx('La lista está vacía.') : tx('El objeto está vacío.')}</p>
        </div>
      ) : (
        <div className="dev-table-scroll">
          <table className="dev-table">
            <thead>
              <tr>
                <th scope="col">{isList ? '#' : tx('Clave')}</th>
                {columns.length ? (
                  columns.map((column) => (
                    <th key={column} scope="col">
                      {column}
                    </th>
                  ))
                ) : (
                  <th scope="col">{tx('Valor')}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map(([key, item]) => (
                <tr key={key}>
                  <th scope="row">
                    <button
                      type="button"
                      title={tx('Ir a {{0}} en el editor', { 0: child(key) })}
                      onClick={() => onSelect(child(key))}
                    >
                      {key}
                    </button>
                  </th>
                  {columns.length ? (
                    columns.map((column) => (
                      <td key={column}>
                        <Cell
                          value={
                            item !== null &&
                            typeof item === 'object' &&
                            !Array.isArray(item) &&
                            Object.hasOwn(item, column)
                              ? item[column]
                              : undefined
                          }
                          path={pointer([...keys, key, column])}
                          onOpen={onOpen}
                        />
                      </td>
                    ))
                  ) : (
                    <td>
                      <Cell value={item} path={child(key)} onOpen={onOpen} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {items.length > MAX_ROWS ? (
            <p className="dev-note muted">
              {tx('Se muestran las primeras {{0}} filas de {{1}}.', {
                0: MAX_ROWS,
                1: items.length,
              })}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}
