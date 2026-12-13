import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, DragEvent, RefObject } from 'react';
import type { EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { foldAll, unfoldAll } from '@codemirror/language';
import { openSearchPanel } from '@codemirror/search';
import { Icon } from '../../shared/ui/Icon';
import type { IconName } from '../../shared/ui/Icon';
import { IconButton } from '../../shared/ui/Button';
import { SegmentedControl } from '../../shared/ui/SegmentedControl';
import { ToolHeader } from '../../shared/ui/ToolHeader';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { msg, tx } from '../../i18n/tx';
import { CodeEditor } from './CodeEditor';
import type { CursorInfo } from './CodeEditor';
import {
  compareJson,
  entries,
  formatJson,
  kindOf,
  matchingPaths,
  parentPointer,
  pointer,
  pointerKeys,
  stats,
  valueAt,
} from './json.model';
import type { Difference, Indent, Json } from './json.model';
import { rangeAt, scanJson } from './jsonScan';
import type { JsonRange } from './jsonScan';
import { JsonTree } from './JsonTree';
import { JsonTable } from './JsonTable';
import { GraphView } from './JsonGraph';
import type { GraphNode } from './JsonGraph';
import { Splitter } from './Splitter';
import { useFillHeight, useStoredState } from './ideHooks';
import './developer.css';

const example = JSON.stringify(
  {
    proyecto: 'Chambapp',
    activo: true,
    version: 0.8,
    usuarios: [
      { nombre: 'Ana', horas: 8, roles: ['admin', 'dev'], email: 'ana@example.com' },
      { nombre: 'Luis', horas: 6.5, roles: ['dev'], email: 'luis@example.com' },
      { nombre: 'Marta', horas: 7.25, roles: ['qa'], email: null },
    ],
    jornada: { inicio: '09:00', fin: '17:30', descanso: { minutos: 30 } },
    notas: null,
  },
  null,
  2,
);

/** Documents larger than this are edited and validated, but not drawn as a tree. */
const MAX_VIEW_NODES = 20_000;
/** Biggest file that can be opened (CodeMirror handles it; the views have their limit). */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

type Layout = 'editor' | 'split' | 'viewer';
type ViewKind = 'tree' | 'table' | 'graph';
type ExpandMode = 'all' | 'none' | 'auto';

const LAYOUTS: { value: Layout; icon: IconName; label: string }[] = [
  { value: 'editor', icon: 'sidebarOpen', label: msg('Solo el editor') },
  { value: 'split', icon: 'grid', label: msg('Editor y vista') },
  { value: 'viewer', icon: 'sidebarClose', label: msg('Solo la vista') },
];
const VIEWS: { value: ViewKind; label: string }[] = [
  { value: 'tree', label: msg('Árbol') },
  { value: 'table', label: msg('Tabla') },
  { value: 'graph', label: msg('Grafo') },
];
const DIFF_LABEL: Record<Difference['kind'], string> = {
  Añadido: msg('Añadido'),
  Eliminado: msg('Eliminado'),
  Modificado: msg('Modificado'),
};
const DIFF_TONE: Record<Difference['kind'], string> = {
  Añadido: 'added',
  Eliminado: 'removed',
  Modificado: 'changed',
};

function bytes(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Scan (with positions), value and size of a document; deferred while typing. */
function useAnalysis(text: string) {
  const deferred = useDeferredValue(text);
  return useMemo(() => {
    const scan = scanJson(deferred);
    if (!scan.ok)
      return { text: deferred, error: scan.error, ranges: [] as JsonRange[], value: null };
    const value = JSON.parse(deferred) as Json;
    return { text: deferred, error: null, ranges: scan.ranges, value, info: stats(value) };
  }, [deferred]);
}
type Analysis = ReturnType<typeof useAnalysis>;

/** Select a value (or its key and value) in an editor and bring it into view. */
function reveal(
  view: EditorView | null,
  ranges: readonly JsonRange[],
  path: string,
  focus = false,
) {
  const range = ranges.find((item) => item.path === path);
  if (!view || !range || range.to > view.state.doc.length) return;
  view.dispatch({
    selection: EditorSelection.single(range.keyFrom, range.to),
    scrollIntoView: true,
  });
  if (focus) view.focus();
}

function goToOffset(view: EditorView | null, offset: number) {
  if (!view) return;
  const at = Math.min(offset, view.state.doc.length);
  view.dispatch({ selection: EditorSelection.cursor(at), scrollIntoView: true });
  view.focus();
}

export default function DeveloperPage() {
  const notify = useFeedback();
  const [mode, setMode] = useState<'edit' | 'compare'>('edit');
  const [layout, setLayout] = useStoredState<Layout>('chambapp:json-layout', 'split', (value) =>
    LAYOUTS.some((item) => item.value === value),
  );
  const [ratio, setRatio] = useStoredState<number>(
    'chambapp:json-split',
    0.5,
    (value) => typeof value === 'number' && value >= 0.2 && value <= 0.8,
  );
  const [wrap, setWrap] = useStoredState<boolean>(
    'chambapp:json-wrap',
    false,
    (value) => typeof value === 'boolean',
  );
  const [indent, setIndent] = useStoredState<Indent>('chambapp:json-indent', '2', (value) =>
    ['2', '4', 'tab'].includes(value as string),
  );
  const [view, setView] = useState<ViewKind>('tree');
  const [full, setFull] = useState(false);
  const [source, setSource] = useState(example);
  const [other, setOther] = useState('');
  const [cursor, setCursor] = useState<CursorInfo>({ offset: 0, line: 1, column: 1, selected: 0 });
  const [expand, setExpand] = useState<ExpandMode>('auto');
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map());
  const [graphClosed, setGraphClosed] = useState<Set<string>>(new Set());
  const [tablePath, setTablePath] = useState('/');
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(1);
  const [dropping, setDropping] = useState(false);
  const editor = useRef<EditorView | null>(null);
  const otherEditor = useRef<EditorView | null>(null);
  const ide = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const height = useFillHeight(ide, !full);

  const main = useAnalysis(source);
  const second = useAnalysis(other);
  const tooBig = !!main.info && main.info.nodes > MAX_VIEW_NODES;
  const selected = useMemo(() => {
    if (main.error || main.text !== source) return '/';
    return rangeAt(main.ranges, cursor.offset)?.path ?? '/';
  }, [main, source, cursor.offset]);
  const matches = useMemo(
    () => (main.value === null || main.error || tooBig ? null : matchingPaths(main.value, query)),
    [main, query, tooBig],
  );
  const diff = useMemo(
    () =>
      mode === 'compare' && !main.error && !second.error
        ? compareJson(main.value, second.value)
        : [],
    [mode, main, second],
  );
  const big = !!main.info && main.info.nodes > 400;
  const tableRoot =
    main.value !== null && !main.error
      ? (() => {
          const found = valueAt(main.value, tablePath);
          return found !== null && typeof found === 'object' ? tablePath : '/';
        })()
      : '/';

  // Escape leaves full screen (unless a panel inside the editor used it first).
  useEffect(() => {
    if (!full) return;
    document.body.classList.add('has-fullscreen-tool');
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setFull(false);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('has-fullscreen-tool');
      document.removeEventListener('keydown', onKey);
    };
  }, [full]);

  async function copy(text: string, done: string = tx('Copiado.')) {
    try {
      await navigator.clipboard.writeText(text);
      notify(done);
    } catch {
      notify(tx('No se pudo copiar. Selecciona el texto para copiarlo.'));
    }
  }

  function load(text: string) {
    setSource(text);
    setToggled(new Map());
    setGraphClosed(new Set());
    setExpand('auto');
    setTablePath('/');
    setQuery('');
  }

  function format(kind: Indent | '0', sorted = false) {
    if (main.value === null || main.error || main.text !== source) {
      notify(tx('Corrige el JSON antes de darle formato.'));
      return;
    }
    setSource(formatJson(main.value, kind, sorted));
    notify(
      sorted
        ? tx('Claves ordenadas.')
        : kind === '0'
          ? tx('JSON minificado.')
          : tx('JSON formateado.'),
    );
  }

  async function openFile(file: File | undefined, target: 'main' | 'other' = 'main') {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      notify(tx('El archivo supera los 10 MB.'));
      return;
    }
    try {
      const text = await file.text();
      if (target === 'main') load(text);
      else setOther(text);
      notify(tx('«{{0}}» abierto.', { 0: file.name }));
    } catch {
      notify(tx('No se pudo leer el archivo.'));
    }
  }

  // Files dropped on an editor replace its document (CodeMirror would insert them).
  function dropProps(target: 'main' | 'other') {
    return {
      onDragOverCapture: (event: DragEvent) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setDropping(true);
      },
      onDragLeave: () => setDropping(false),
      onDropCapture: (event: DragEvent) => {
        setDropping(false);
        const file = event.dataTransfer.files[0];
        if (!file) return;
        event.preventDefault();
        event.stopPropagation();
        void openFile(file, target);
      },
    };
  }

  function select(path: string) {
    reveal(editor.current, main.ranges, path);
  }
  function openTable(path: string) {
    setTablePath(path);
    select(path);
  }
  function isOpen(path: string, depth: number) {
    // The branch of the selected value is always open, so the cursor is never hidden.
    if (path !== selected && (path === '/' || selected.startsWith(`${path}/`))) return true;
    const own = toggled.get(path);
    if (own !== undefined) return own;
    return expand === 'all' ? true : expand === 'none' ? depth === 0 : !big || depth < 2;
  }

  const graph = useMemo(() => {
    const nodes: GraphNode[] = [];
    if (view !== 'graph' || main.value === null || main.error || tooBig) return nodes;
    function visit(value: Json, keys: string[], label: string, depth: number, parent: number) {
      const index = nodes.length;
      const path = pointer(keys);
      nodes.push({ path, label, value, x: depth * 280 + 20, y: index * 74 + 20, parent });
      if (!graphClosed.has(path))
        entries(value).forEach(([key, child]) =>
          visit(child, [...keys, key], key, depth + 1, index),
        );
    }
    visit(main.value, [], tx('raíz'), 0, -1);
    return nodes;
  }, [view, main, graphClosed, tooBig]);

  const containers = (value: Json, keys: string[] = []): string[] =>
    entries(value).length
      ? [
          pointer(keys),
          ...entries(value).flatMap(([key, child]) => containers(child, [...keys, key])),
        ]
      : [];

  const valid = !main.error && main.text === source;
  const selectedKeys = pointerKeys(selected);

  return (
    <div className={`dev-page ${full ? 'dev-page--full' : ''}`}>
      <ToolHeader
        icon="code"
        title={tx('Editor JSON')}
        description={tx('Valida, formatea, explora y compara. Todo se procesa en tu navegador.')}
        actions={
          <SegmentedControl
            label={tx('Modo del editor JSON')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'edit', label: tx('Editar y explorar') },
              { value: 'compare', label: tx('Comparar dos JSON') },
            ]}
          />
        }
      />

      <div
        ref={ide}
        className={`dev-ide ${full ? 'dev-ide--full' : ''}`}
        style={height ? { height } : undefined}
        role="region"
        aria-label={tx('Editor JSON')}
        onKeyDown={(event) => {
          // Shift+Alt+F formats, like in VS Code.
          if (event.altKey && event.shiftKey && event.code === 'KeyF') {
            event.preventDefault();
            format(indent);
          }
        }}
      >
        <div className="dev-ide__bar" role="toolbar" aria-label={tx('Acciones del documento')}>
          <div className="dev-ide__group">
            <IconButton
              icon="upload"
              label={tx('Abrir un archivo .json')}
              onClick={() => fileInput.current?.click()}
            />
            <input
              ref={fileInput}
              type="file"
              accept=".json,application/json,.txt,text/plain"
              hidden
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                void openFile(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
            <IconButton icon="file" label={tx('Cargar el ejemplo')} onClick={() => load(example)} />
            <IconButton
              icon="trash"
              label={tx('Vaciar el editor')}
              onClick={() => {
                load('');
                setOther('');
              }}
            />
          </div>
          {mode === 'edit' ? (
            <div className="dev-ide__group">
              <button
                type="button"
                className="dev-ide__action dev-ide__action--primary"
                disabled={!valid}
                title={tx('Formatear (Mayús+Alt+F)')}
                onClick={() => format(indent)}
              >
                <Icon name="generate" size={14} /> {tx('Formatear')}
              </button>
              <label className="dev-ide__select">
                <span className="sr-only">{tx('Sangría')}</span>
                <select
                  value={indent}
                  onChange={(event) => setIndent(event.target.value as Indent)}
                >
                  <option value="2">{tx('2 espacios')}</option>
                  <option value="4">{tx('4 espacios')}</option>
                  <option value="tab">{tx('Tabulador')}</option>
                </select>
              </label>
              <button
                type="button"
                className="dev-ide__action"
                disabled={!valid}
                onClick={() => format('0')}
              >
                <Icon name="minimize" size={14} /> {tx('Minificar')}
              </button>
              <button
                type="button"
                className="dev-ide__action"
                disabled={!valid}
                onClick={() => format(indent, true)}
              >
                <Icon name="down" size={14} /> {tx('Ordenar claves')}
              </button>
            </div>
          ) : (
            <div className="dev-ide__group">
              <button
                type="button"
                className="dev-ide__action"
                onClick={() => {
                  const left = source;
                  load(other);
                  setOther(left);
                }}
              >
                <Icon name="refresh" size={14} /> {tx('Intercambiar')}
              </button>
              <button
                type="button"
                className="dev-ide__action"
                disabled={!!main.error || !!second.error}
                onClick={() => {
                  if (main.value === null || second.value === null) return;
                  setSource(formatJson(main.value, indent));
                  setOther(formatJson(second.value, indent));
                }}
              >
                <Icon name="generate" size={14} /> {tx('Formatear los dos')}
              </button>
            </div>
          )}
          <div className="dev-ide__group">
            <IconButton
              icon="search"
              label={tx('Buscar y reemplazar (Ctrl+F)')}
              onClick={() => editor.current && openSearchPanel(editor.current)}
            />
            <IconButton
              icon="minus"
              label={tx('Plegar todo')}
              onClick={() => editor.current && foldAll(editor.current)}
            />
            <IconButton
              icon="plus"
              label={tx('Desplegar todo')}
              onClick={() => editor.current && unfoldAll(editor.current)}
            />
            <button
              type="button"
              className="dev-ide__toggle"
              aria-pressed={wrap}
              onClick={() => setWrap(!wrap)}
            >
              {tx('Ajustar líneas')}
            </button>
          </div>
          <div className="dev-ide__group">
            <IconButton
              icon="copy"
              label={tx('Copiar el JSON')}
              disabled={!source}
              onClick={() => void copy(source, tx('JSON copiado.'))}
            />
            <IconButton
              icon="download"
              label={tx('Descargar .json')}
              disabled={!source}
              onClick={() => download(source, 'chambapp.json')}
            />
          </div>
          <span className="dev-ide__spacer" />
          {mode === 'edit' ? (
            <div
              className="dev-ide__group dev-ide__layouts"
              role="group"
              aria-label={tx('Paneles')}
            >
              {LAYOUTS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className="icon-button"
                  aria-pressed={layout === item.value}
                  aria-label={tx(item.label)}
                  title={tx(item.label)}
                  onClick={() => setLayout(item.value)}
                >
                  <Icon name={item.icon} size={16} />
                </button>
              ))}
            </div>
          ) : null}
          <IconButton
            icon={full ? 'minimize' : 'maximize'}
            label={full ? tx('Salir de pantalla completa (Esc)') : tx('Pantalla completa')}
            onClick={() => setFull(!full)}
          />
        </div>

        {mode === 'edit' ? (
          <div
            className={`dev-ide__panes dev-ide__panes--${layout}`}
            style={{ '--split': `${ratio * 100}%` } as CSSProperties}
          >
            {layout !== 'viewer' ? (
              <section
                className="dev-ide__pane"
                data-dropping={dropping}
                aria-label={tx('Editor')}
                {...dropProps('main')}
              >
                <CodeEditor
                  label={tx('JSON de entrada')}
                  value={source}
                  onChange={setSource}
                  onCursor={setCursor}
                  viewRef={editor}
                  wrap={wrap}
                />
                {dropping ? (
                  <div className="dev-drop" aria-hidden="true">
                    <Icon name="upload" size={26} />
                    {tx('Suelta el archivo para abrirlo')}
                  </div>
                ) : null}
              </section>
            ) : null}
            {layout === 'split' ? (
              <Splitter value={ratio} onChange={setRatio} label={tx('Ancho del editor')} />
            ) : null}
            {layout !== 'editor' ? (
              <section className="dev-ide__pane dev-ide__pane--viewer" aria-label={tx('Vista')}>
                <div className="dev-viewer-bar">
                  <div className="dev-tabs" role="tablist" aria-label={tx('Vista JSON')}>
                    {VIEWS.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        role="tab"
                        aria-selected={view === item.value}
                        onClick={() => {
                          if (item.value === 'table' && main.value !== null && !main.error) {
                            const at = valueAt(main.value, selected);
                            setTablePath(
                              at !== null && typeof at === 'object'
                                ? selected
                                : parentPointer(selected),
                            );
                          }
                          setView(item.value);
                        }}
                      >
                        {tx(item.label)}
                      </button>
                    ))}
                  </div>
                  {view === 'tree' ? (
                    <>
                      <label className="dev-search">
                        <Icon name="search" size={14} />
                        <span className="sr-only">{tx('Filtrar el árbol')}</span>
                        <input
                          type="search"
                          value={query}
                          placeholder={tx('Filtrar por clave o valor…')}
                          onChange={(event) => setQuery(event.target.value)}
                        />
                      </label>
                      <IconButton
                        icon="maximize"
                        label={tx('Desplegar todo el árbol')}
                        onClick={() => {
                          setExpand('all');
                          setToggled(new Map());
                        }}
                      />
                      <IconButton
                        icon="minimize"
                        label={tx('Contraer todo el árbol')}
                        onClick={() => {
                          setExpand('none');
                          setToggled(new Map());
                        }}
                      />
                    </>
                  ) : view === 'graph' ? (
                    <span className="dev-zoom">
                      <IconButton
                        icon="minus"
                        label={tx('Reducir zoom')}
                        onClick={() => setZoom((v) => Math.max(0.4, v - 0.1))}
                      />
                      <button
                        type="button"
                        className="mono"
                        title={tx('Restablecer el zoom')}
                        onClick={() => setZoom(1)}
                      >
                        {Math.round(zoom * 100)} %
                      </button>
                      <IconButton
                        icon="plus"
                        label={tx('Ampliar zoom')}
                        onClick={() => setZoom((v) => Math.min(2, v + 0.1))}
                      />
                      <IconButton
                        icon="minimize"
                        label={tx('Contraer todo el grafo')}
                        disabled={main.value === null}
                        onClick={() =>
                          main.value !== null &&
                          setGraphClosed(new Set(containers(main.value).filter((p) => p !== '/')))
                        }
                      />
                      <IconButton
                        icon="maximize"
                        label={tx('Desplegar todo el grafo')}
                        onClick={() => setGraphClosed(new Set())}
                      />
                    </span>
                  ) : null}
                </div>
                <div className="dev-viewer">
                  {main.error ? (
                    <div className="dev-empty">
                      <Icon name="code" size={28} />
                      <p>
                        {main.text.trim()
                          ? tx('Corrige el JSON para verlo aquí.')
                          : tx('Pega, escribe o suelta un JSON en el editor.')}
                      </p>
                      {main.text.trim() ? (
                        <button
                          type="button"
                          className="dev-link"
                          onClick={() => goToOffset(editor.current, main.error.offset)}
                        >
                          {tx('Ir al error: línea {{0}}, columna {{1}}', {
                            0: main.error.line,
                            1: main.error.column,
                          })}
                        </button>
                      ) : null}
                    </div>
                  ) : tooBig ? (
                    <div className="dev-empty">
                      <Icon name="database" size={28} />
                      <p>
                        {tx(
                          'El JSON es válido, pero tiene más de {{0}} elementos: usa el editor para recorrerlo.',
                          { 0: MAX_VIEW_NODES.toLocaleString() },
                        )}
                      </p>
                    </div>
                  ) : view === 'tree' ? (
                    matches && matches.size === 0 ? (
                      <div className="dev-empty">
                        <Icon name="search" size={28} />
                        <p>{tx('Nada coincide con «{{0}}».', { 0: query })}</p>
                      </div>
                    ) : (
                      <JsonTree
                        value={main.value as Json}
                        selected={selected}
                        matches={matches}
                        query={query}
                        isOpen={isOpen}
                        onToggle={(path, open) => setToggled((old) => new Map(old).set(path, open))}
                        onSelect={select}
                        onCopy={(text, done) => void copy(text, done)}
                      />
                    )
                  ) : view === 'table' ? (
                    <JsonTable
                      root={main.value as Json}
                      path={tableRoot}
                      onOpen={openTable}
                      onSelect={select}
                    />
                  ) : (
                    <GraphView
                      nodes={graph}
                      zoom={zoom}
                      closed={graphClosed}
                      selected={selected}
                      onSelect={select}
                      onToggle={(path) =>
                        setGraphClosed((old) => {
                          const next = new Set(old);
                          if (next.has(path)) next.delete(path);
                          else next.add(path);
                          return next;
                        })
                      }
                    />
                  )}
                </div>
              </section>
            ) : null}
          </div>
        ) : (
          <ComparePanes
            main={main}
            second={second}
            source={source}
            other={other}
            onSource={load}
            onOther={setOther}
            diff={diff}
            ratio={ratio}
            onRatio={setRatio}
            wrap={wrap}
            editor={editor}
            otherEditor={otherEditor}
            dropProps={dropProps}
            onCursor={setCursor}
          />
        )}

        <footer className="dev-statusbar" aria-label={tx('Estado del documento')}>
          {main.error ? (
            main.text.trim() ? (
              <button
                type="button"
                className="dev-statusbar__state dev-statusbar__state--error"
                title={tx('Ir al error')}
                onClick={() => goToOffset(editor.current, main.error.offset)}
              >
                <Icon name="close" size={13} />
                <span>
                  {tx('Línea {{0}}, columna {{1}}: {{2}}', {
                    0: main.error.line,
                    1: main.error.column,
                    2: tx(main.error.message),
                  })}
                </span>
              </button>
            ) : (
              <span className="dev-statusbar__state">{tx('Documento vacío')}</span>
            )
          ) : (
            <span className="dev-statusbar__state dev-statusbar__state--ok">
              <Icon name="check" size={13} /> {tx('JSON válido')}
            </span>
          )}
          {mode === 'edit' && valid ? (
            <nav className="dev-crumbs" aria-label={tx('Ruta del valor bajo el cursor')}>
              <button type="button" onClick={() => select('/')}>
                {tx('raíz')}
              </button>
              {selectedKeys.map((key, index) => (
                <span key={index}>
                  <Icon name="right" size={11} />
                  <button
                    type="button"
                    onClick={() => select(pointer(selectedKeys.slice(0, index + 1)))}
                  >
                    {key}
                  </button>
                </span>
              ))}
              {selected !== '/' ? (
                <IconButton
                  icon="copy"
                  className="dev-crumbs__copy"
                  label={tx('Copiar la ruta {{0}}', { 0: selected })}
                  onClick={() => void copy(selected, tx('Ruta {{0}} copiada.', { 0: selected }))}
                />
              ) : null}
            </nav>
          ) : null}
          <span className="dev-ide__spacer" />
          <span>
            {tx('Lín. {{0}}, col. {{1}}', { 0: cursor.line, 1: cursor.column })}
            {cursor.selected ? ` · ${tx('{{0}} selec.', { 0: cursor.selected })}` : ''}
          </span>
          <span>{bytes(new Blob([source]).size)}</span>
          {main.info && valid ? (
            <>
              <span>{tx('{{0}} nodos', { 0: main.info.nodes.toLocaleString() })}</span>
              <span>{tx('profundidad {{0}}', { 0: main.info.depth })}</span>
              <span className="dev-statusbar__kind">{kindOf(main.value as Json)}</span>
            </>
          ) : null}
        </footer>
      </div>
    </div>
  );
}

/** Two editors and the list of differences between them. */
function ComparePanes({
  main,
  second,
  source,
  other,
  onSource,
  onOther,
  diff,
  ratio,
  onRatio,
  wrap,
  editor,
  otherEditor,
  dropProps,
  onCursor,
}: {
  main: Analysis;
  second: Analysis;
  source: string;
  other: string;
  onSource: (text: string) => void;
  onOther: (text: string) => void;
  diff: Difference[];
  ratio: number;
  onRatio: (value: number) => void;
  wrap: boolean;
  editor: RefObject<EditorView | null>;
  otherEditor: RefObject<EditorView | null>;
  dropProps: (target: 'main' | 'other') => object;
  onCursor: (cursor: CursorInfo) => void;
}) {
  const [filter, setFilter] = useState<Difference['kind'] | 'all'>('all');
  const shown = filter === 'all' ? diff : diff.filter((item) => item.kind === filter);
  const ready = !main.error && !second.error;
  return (
    <div className="dev-compare" style={{ '--split': `${ratio * 100}%` } as CSSProperties}>
      <div className="dev-compare__editors">
        <section className="dev-ide__pane" aria-label={tx('JSON original')} {...dropProps('main')}>
          <p className="dev-pane-title">
            <span className="dev-pane-title__dot dev-pane-title__dot--before" />
            {tx('Original')}
            <StateDot analysis={main} />
          </p>
          <CodeEditor
            label={tx('JSON original')}
            value={source}
            onChange={onSource}
            onCursor={onCursor}
            viewRef={editor}
            wrap={wrap}
          />
        </section>
        <Splitter value={ratio} onChange={onRatio} label={tx('Ancho del JSON original')} />
        <section className="dev-ide__pane" aria-label={tx('JSON nuevo')} {...dropProps('other')}>
          <p className="dev-pane-title">
            <span className="dev-pane-title__dot dev-pane-title__dot--after" />
            {tx('Nuevo')}
            <StateDot analysis={second} />
          </p>
          <CodeEditor
            label={tx('JSON nuevo')}
            value={other}
            onChange={onOther}
            viewRef={otherEditor}
            wrap={wrap}
            placeholder={tx('Pega aquí el JSON con el que comparar…')}
          />
        </section>
      </div>
      <aside className="dev-compare__diff" aria-label={tx('Diferencias')}>
        <div className="dev-compare__head">
          <h2>{tx('Diferencias')}</h2>
          <span className="dev-compare__total mono">{ready ? diff.length : '—'}</span>
        </div>
        <div className="dev-compare__filters" role="group" aria-label={tx('Filtrar diferencias')}>
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            {tx('Todas')}
          </button>
          {(['Añadido', 'Eliminado', 'Modificado'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              className={`dev-chip dev-chip--${DIFF_TONE[kind]}`}
              aria-pressed={filter === kind}
              onClick={() => setFilter(filter === kind ? 'all' : kind)}
            >
              {tx(DIFF_LABEL[kind])} · {diff.filter((item) => item.kind === kind).length}
            </button>
          ))}
        </div>
        {!ready ? (
          <div className="dev-empty">
            <Icon name="code" size={28} />
            <p>{tx('Pega dos JSON válidos para compararlos.')}</p>
          </div>
        ) : diff.length === 0 ? (
          <div className="dev-empty dev-empty--ok">
            <Icon name="verified" size={28} />
            <p>{tx('Los JSON son equivalentes.')}</p>
          </div>
        ) : (
          <ul className="dev-diff-list">
            {shown.map((item) => (
              <li key={item.path}>
                <button
                  type="button"
                  className={`dev-diff dev-diff--${DIFF_TONE[item.kind]}`}
                  title={tx('Señalar en los dos editores')}
                  onClick={() => {
                    // Removed values exist only on the left; added ones only on the right.
                    reveal(editor.current, main.ranges, item.path);
                    reveal(otherEditor.current, second.ranges, item.path);
                  }}
                >
                  <span className="dev-diff__head">
                    <span className={`dev-chip dev-chip--${DIFF_TONE[item.kind]}`}>
                      {tx(DIFF_LABEL[item.kind])}
                    </span>
                    <code>{item.path}</code>
                  </span>
                  <span className="dev-diff__values">
                    {item.before !== undefined ? (
                      <code className="dev-diff__before">{JSON.stringify(item.before)}</code>
                    ) : null}
                    {item.after !== undefined ? (
                      <code className="dev-diff__after">{JSON.stringify(item.after)}</code>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="dev-note muted">
          {tx(
            'Ignora el orden de las claves. Las listas se comparan por posición y las rutas usan JSON Pointer.',
          )}
        </p>
      </aside>
    </div>
  );
}

function StateDot({ analysis }: { analysis: Analysis }) {
  if (!analysis.text.trim()) return <span className="dev-pane-title__state">{tx('vacío')}</span>;
  return analysis.error ? (
    <span className="dev-pane-title__state dev-pane-title__state--error">
      {tx('Línea {{0}}: {{1}}', { 0: analysis.error.line, 1: tx(analysis.error.message) })}
    </span>
  ) : (
    <span className="dev-pane-title__state dev-pane-title__state--ok">{tx('válido')}</span>
  );
}
