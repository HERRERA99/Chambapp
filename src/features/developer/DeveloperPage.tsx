import { useMemo, useRef, useState } from 'react';
import { PageHeader } from '../../shared/ui/PageHeader';
import { Button, IconButton } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { SegmentedControl } from '../../shared/ui/SegmentedControl';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { CodeEditor } from './CodeEditor';
import {
  compareJson,
  entries,
  kindOf,
  matchingPaths,
  parseJson,
  pointer,
  sortKeys,
  stats,
  summary,
} from './json.model';
import type { Difference, Json, JsonKind } from './json.model';
import './developer.css';
import { tx } from '../../i18n/tx';

const example = JSON.stringify(
  {
    proyecto: 'Chambapp',
    activo: true,
    version: 0.8,
    usuarios: [
      { nombre: 'Ana', horas: 8, roles: ['admin', 'dev'] },
      { nombre: 'Luis', horas: 6.5, roles: ['dev'] },
    ],
    jornada: { inicio: '09:00', fin: '17:30', descanso: { minutos: 30 } },
    notas: null,
  },
  null,
  2,
);

const KIND_LABEL: Record<JsonKind, string> = {
  object: 'obj',
  array: 'arr',
  string: 'str',
  number: 'num',
  boolean: 'bool',
  null: 'null',
};

const DIFF_TONE: Record<Difference['kind'], string> = {
  Añadido: 'added',
  Eliminado: 'removed',
  Modificado: 'changed',
};

function parse(text: string) {
  try {
    return { value: parseJson(text), error: '' };
  } catch (cause) {
    return { value: null, error: (cause as Error).message };
  }
}

function bytes(text: string) {
  const size = new Blob([text]).size;
  return size < 1024 ? `${size} B` : `${(size / 1024).toFixed(1)} KB`;
}

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Valid/invalid line under an editor, with the document's size and shape. */
function StatusBar({ text, result }: { text: string; result: ReturnType<typeof parse> }) {
  if (result.error)
    return (
      <p className="dev-status dev-status--error" role="alert">
        <Icon name="close" size={13} /> {result.error}
      </p>
    );
  const info = stats(result.value);
  return (
    <p className="dev-status" role="status">
      <span className="dev-status__ok">
        <Icon name="check" size={13} /> {tx('JSON válido')}
      </span>
      <span>{bytes(text)}</span>
      <span>{tx('{{0}} nodos', { 0: info.nodes })}</span>
      <span>{tx('{{0}} objetos', { 0: info.objects })}</span>
      <span>{tx('{{0}} listas', { 0: info.arrays })}</span>
      <span>{tx('profundidad {{0}}', { 0: info.depth })}</span>
    </p>
  );
}

export default function DeveloperPage() {
  const notify = useFeedback();
  const [tab, setTab] = useState<'view' | 'format' | 'compare'>('view');
  const [view, setView] = useState<'tree' | 'graph'>('tree');
  const [source, setSource] = useState(example);
  const [other, setOther] = useState('');
  const [indent, setIndent] = useState<'2' | '4' | 'tab' | '0'>('2');
  const [sorted, setSorted] = useState(false);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [zoom, setZoom] = useState(1);
  const parsed = useMemo(() => parse(source), [source]);
  const parsedOther = useMemo(() => parse(other), [other]);
  const matches = useMemo(
    () => (parsed.error ? null : matchingPaths(parsed.value, query)),
    [parsed, query],
  );
  const diff = useMemo(
    () =>
      tab === 'compare' && !parsed.error && !parsedOther.error
        ? compareJson(parsed.value, parsedOther.value)
        : [],
    [tab, parsed, parsedOther],
  );
  const output = parsed.error
    ? ''
    : JSON.stringify(
        sorted ? sortKeys(parsed.value) : parsed.value,
        null,
        indent === 'tab' ? '\t' : Number(indent),
      );

  async function copy(text: string, done = 'Copiado.') {
    try {
      await navigator.clipboard.writeText(text);
      notify(done);
    } catch {
      notify(tx('No se pudo copiar. Selecciona el texto para copiarlo.'));
    }
  }
  function toggle(path: string) {
    setClosed((old) => {
      const next = new Set(old);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }
  function containers(value: Json, keys: string[] = []): string[] {
    return entries(value).length
      ? [pointer(keys), ...entries(value).flatMap(([key, v]) => containers(v, [...keys, key]))]
      : [];
  }
  function reset(text: string) {
    setSource(text);
    setClosed(new Set());
    setQuery('');
  }

  function tree(value: Json, keys: string[], label: string, isIndex: boolean) {
    const path = pointer(keys);
    if (matches && !matches.has(path)) return null;
    const children = entries(value);
    const kind = kindOf(value);
    // While searching, matches are always shown in context.
    const open = matches ? true : !closed.has(path);
    const hit =
      !!query.trim() &&
      (label.toLowerCase().includes(query.trim().toLowerCase()) ||
        (!children.length && String(value).toLowerCase().includes(query.trim().toLowerCase())));
    return (
      <li key={path}>
        <div className={`dev-tree-row ${hit ? 'dev-tree-row--hit' : ''}`}>
          {children.length ? (
            <button
              type="button"
              className="dev-tree-row__toggle"
              aria-expanded={open}
              onClick={() => toggle(path)}
              aria-label={`${open ? 'Colapsar' : 'Expandir'} ${label}`}
            >
              <Icon name={open ? 'chevron' : 'right'} size={13} />
            </button>
          ) : (
            <span className="dev-tree-row__toggle" aria-hidden="true" />
          )}
          <span className={`dev-tree-row__key ${isIndex ? 'dev-tree-row__key--index' : ''}`}>
            {isIndex ? `[${label}]` : label}
          </span>
          <span className={`dev-type dev-type--${kind}`}>{KIND_LABEL[kind]}</span>
          <code className={`dev-value dev-value--${kind}`}>
            {kind === 'object'
              ? `{ ${children.length} ${children.length === 1 ? 'clave' : 'claves'} }`
              : kind === 'array'
                ? `[ ${children.length} ${children.length === 1 ? 'elemento' : 'elementos'} ]`
                : JSON.stringify(value)}
          </code>
          <IconButton
            icon="copy"
            className="dev-tree-row__copy"
            label={tx('Copiar la ruta {{0}}', { 0: path })}
            onClick={() => void copy(path, `Ruta ${path} copiada.`)}
          />
        </div>
        {children.length && open ? (
          <ul>
            {children.map(([key, child]) => tree(child, [...keys, key], key, Array.isArray(value)))}
          </ul>
        ) : null}
      </li>
    );
  }

  const graph = useMemo(() => {
    const nodes: {
      path: string;
      label: string;
      value: Json;
      x: number;
      y: number;
      parent: number;
    }[] = [];
    function visit(value: Json, keys: string[], label: string, depth: number, parent: number) {
      const index = nodes.length;
      const path = pointer(keys);
      nodes.push({ path, label, value, x: depth * 280 + 20, y: index * 74 + 20, parent });
      if (!closed.has(path))
        entries(value).forEach(([key, v]) => visit(v, [...keys, key], key, depth + 1, index));
    }
    if (!parsed.error) visit(parsed.value, [], 'raíz', 0, -1);
    return nodes;
  }, [parsed, closed]);

  return (
    <div className="page-stack dev-page">
      <PageHeader
        eyebrow={tx('Herramientas / Desarrollo')}
        title={tx('Tu JSON, más claro.')}
        description={tx(
          'Explora estructuras, da formato y encuentra diferencias. Todo se procesa en tu navegador.',
        )}
        actions={
          <>
            <Button icon="file" onClick={() => reset(example)}>
              {tx('Cargar ejemplo')}
            </Button>
            <Button
              icon="trash"
              variant="ghost"
              onClick={() => {
                reset('');
                setOther('');
              }}
            >
              {tx('Limpiar')}
            </Button>
          </>
        }
      />
      <SegmentedControl
        label={tx('Utilidad JSON')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'view', label: tx('Visualizar') },
          { value: 'format', label: tx('Formatear') },
          { value: 'compare', label: tx('Comparar') },
        ]}
      />

      {tab === 'compare' ? (
        <div className="dev-workspace">
          <section className="panel dev-pane">
            <CodeEditor label={tx('JSON original')} value={source} onChange={reset} />
            <StatusBar text={source} result={parsed} />
          </section>
          <section className="panel dev-pane">
            <CodeEditor label={tx('JSON nuevo')} value={other} onChange={setOther} />
            <StatusBar text={other} result={parsedOther} />
          </section>
        </div>
      ) : (
        <div className="dev-workspace">
          <section className="panel dev-pane">
            <CodeEditor label={tx('JSON de entrada')} value={source} onChange={reset} />
            <StatusBar text={source} result={parsed} />
          </section>

          {tab === 'view' ? (
            <section className="panel dev-pane dev-pane--viewer">
              <div className="dev-toolbar">
                <SegmentedControl
                  label={tx('Vista JSON')}
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'tree', label: tx('Árbol') },
                    { value: 'graph', label: tx('Grafo') },
                  ]}
                />
                {view === 'tree' ? (
                  <label className="dev-search">
                    <Icon name="search" size={14} />
                    <span className="sr-only">{tx('Buscar claves o valores')}</span>
                    <input
                      type="search"
                      value={query}
                      placeholder={tx('Buscar clave o valor…')}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </label>
                ) : (
                  <span className="dev-zoom">
                    <IconButton
                      icon="minus"
                      label={tx('Reducir zoom')}
                      onClick={() => setZoom((v) => Math.max(0.4, v - 0.1))}
                    />
                    <span className="mono">{Math.round(zoom * 100)} %</span>
                    <IconButton
                      icon="plus"
                      label={tx('Ampliar zoom')}
                      onClick={() => setZoom((v) => Math.min(2, v + 0.1))}
                    />
                  </span>
                )}
                <span className="dev-toolbar__spacer" />
                <IconButton
                  icon="maximize"
                  label={tx('Expandir todo')}
                  onClick={() => setClosed(new Set())}
                />
                <IconButton
                  icon="minimize"
                  label={tx('Colapsar todo')}
                  disabled={!!parsed.error}
                  onClick={() =>
                    parsed.error ? undefined : setClosed(new Set(containers(parsed.value)))
                  }
                />
              </div>
              {parsed.error ? (
                <div className="dev-empty">
                  <Icon name="code" size={28} />
                  <p>{tx('Corrige el JSON de la izquierda para verlo aquí.')}</p>
                </div>
              ) : view === 'tree' ? (
                matches && matches.size === 0 ? (
                  <div className="dev-empty">
                    <Icon name="search" size={28} />
                    <p>{tx('Nada coincide con «{{0}}».', { 0: query })}</p>
                  </div>
                ) : (
                  <ul className="dev-tree">{tree(parsed.value, [], 'raíz', false)}</ul>
                )
              ) : (
                <GraphView nodes={graph} zoom={zoom} closed={closed} onToggle={toggle} />
              )}
            </section>
          ) : (
            <section className="panel dev-pane dev-pane--viewer">
              <div className="dev-toolbar">
                <SegmentedControl
                  label={tx('Sangría')}
                  value={indent}
                  onChange={setIndent}
                  options={[
                    { value: '2', label: '2 esp.' },
                    { value: '4', label: '4 esp.' },
                    { value: 'tab', label: tx('Tab') },
                    { value: '0', label: tx('Compacto') },
                  ]}
                />
                <label className="checkbox-label dev-sort">
                  <input
                    type="checkbox"
                    checked={sorted}
                    onChange={(event) => setSorted(event.target.checked)}
                  />
                  {tx('Ordenar claves')}
                </label>
                <span className="dev-toolbar__spacer" />
                <IconButton
                  icon="copy"
                  label={tx('Copiar resultado')}
                  disabled={!output}
                  onClick={() => void copy(output)}
                />
                <IconButton
                  icon="download"
                  label={tx('Descargar .json')}
                  disabled={!output}
                  onClick={() => download(output, 'chambapp.json')}
                />
              </div>
              <CodeEditor
                label={tx('Resultado')}
                value={output}
                readOnly
                placeholder={tx('El resultado aparecerá aquí.')}
              />
            </section>
          )}
        </div>
      )}

      {tab === 'compare' ? (
        <section className="panel dev-pane">
          <div className="dev-toolbar">
            <h2>{tx('Diferencias')}</h2>
            <span className="dev-toolbar__spacer" />
            {(['Añadido', 'Eliminado', 'Modificado'] as const).map((kind) => (
              <span key={kind} className={`dev-chip dev-chip--${DIFF_TONE[kind]}`}>
                {diff.filter((item) => item.kind === kind).length}{' '}
                {tx('{{0}}s', { 0: kind.toLowerCase() })}
              </span>
            ))}
          </div>
          <p className="muted dev-note">
            {tx(
              'Ignora el orden de las claves. Las listas se comparan por posición y las rutas usan JSON Pointer.',
            )}
          </p>
          {parsed.error || parsedOther.error ? (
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
              {diff.map((item) => (
                <li key={item.path} className={`dev-diff dev-diff--${DIFF_TONE[item.kind]}`}>
                  <div className="dev-diff__head">
                    <span className={`dev-chip dev-chip--${DIFF_TONE[item.kind]}`}>
                      {item.kind}
                    </span>
                    <code>{item.path}</code>
                  </div>
                  <div className="dev-diff__values">
                    <pre>
                      <span className="eyebrow">{tx('Antes')}</span>
                      {item.before === undefined
                        ? tx('No existe')
                        : JSON.stringify(item.before, null, 2)}
                    </pre>
                    <pre>
                      <span className="eyebrow">{tx('Después')}</span>
                      {item.after === undefined
                        ? tx('No existe')
                        : JSON.stringify(item.after, null, 2)}
                    </pre>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

const NODE_W = 240;
const NODE_H = 54;

/** Nodes laid out by depth, linked with curves; drag to pan. */
function GraphView({
  nodes,
  zoom,
  closed,
  onToggle,
}: {
  nodes: { path: string; label: string; value: Json; x: number; y: number; parent: number }[];
  zoom: number;
  closed: ReadonlySet<string>;
  onToggle: (path: string) => void;
}) {
  const pan = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);
  const suppressClick = useRef(false);
  return (
    <div
      className={`dev-graph ${dragging ? 'dev-graph--dragging' : ''}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        suppressClick.current = false;
        pan.current = {
          x: e.clientX,
          y: e.clientY,
          left: e.currentTarget.scrollLeft,
          top: e.currentTarget.scrollTop,
          moved: false,
        };
      }}
      onPointerMove={(e) => {
        const start = pan.current;
        if (!start) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 4) return;
        start.moved = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        e.currentTarget.scrollLeft = start.left - dx;
        e.currentTarget.scrollTop = start.top - dy;
      }}
      onPointerUp={(e) => {
        suppressClick.current = !!pan.current?.moved;
        pan.current = null;
        setDragging(false);
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={() => {
        pan.current = null;
        setDragging(false);
      }}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          e.preventDefault();
          e.stopPropagation();
        }
        suppressClick.current = false;
      }}
      tabIndex={0}
      role="region"
      aria-label={tx('Grafo JSON; arrastra para desplazarte o usa las flechas del teclado')}
    >
      <svg
        width={(Math.max(0, ...nodes.map((n) => n.x)) + NODE_W + 40) * zoom}
        height={(Math.max(0, ...nodes.map((n) => n.y)) + NODE_H + 40) * zoom}
        role="group"
        aria-label={tx('Conexiones entre los elementos JSON')}
      >
        <g transform={`scale(${zoom})`}>
          {nodes
            .filter((n) => n.parent >= 0)
            .map((n) => {
              const p = nodes[n.parent]!;
              const from = { x: p.x + NODE_W, y: p.y + NODE_H / 2 };
              const to = { x: n.x, y: n.y + NODE_H / 2 };
              return (
                <path
                  key={n.path}
                  className="dev-graph__link"
                  d={`M${from.x},${from.y} C${from.x + 24},${from.y} ${to.x - 24},${to.y} ${to.x},${to.y}`}
                />
              );
            })}
          {nodes.map((n) => {
            const kind = kindOf(n.value);
            const container = entries(n.value).length > 0;
            return (
              <foreignObject key={n.path} x={n.x} y={n.y} width={NODE_W} height={NODE_H}>
                <button
                  type="button"
                  className={`dev-node dev-node--${kind}`}
                  title={`${n.path}: ${summary(n.value)}`}
                  onClick={() => (container ? onToggle(n.path) : undefined)}
                  aria-expanded={container ? !closed.has(n.path) : undefined}
                >
                  <span className="dev-node__head">
                    {container ? (
                      <Icon name={closed.has(n.path) ? 'right' : 'chevron'} size={12} />
                    ) : null}
                    <strong>{tx(n.label)}</strong>
                    <span className={`dev-type dev-type--${kind}`}>{KIND_LABEL[kind]}</span>
                  </span>
                  <span className={`dev-value dev-value--${kind}`}>{summary(n.value)}</span>
                </button>
              </foreignObject>
            );
          })}
        </g>
      </svg>
    </div>
  );
}
