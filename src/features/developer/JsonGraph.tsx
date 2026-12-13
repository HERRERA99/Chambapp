import { useRef, useState } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { tx } from '../../i18n/tx';
import { entries, kindOf, summary } from './json.model';
import type { Json } from './json.model';
import { KIND_LABEL } from './jsonPreview';

export type GraphNode = {
  path: string;
  label: string;
  value: Json;
  x: number;
  y: number;
  parent: number;
};

const NODE_W = 240;
const NODE_H = 54;

/** Nodes laid out by depth, linked with curves; drag to pan. */
export function GraphView({
  nodes,
  zoom,
  closed,
  selected,
  onToggle,
  onSelect,
}: {
  nodes: GraphNode[];
  zoom: number;
  closed: ReadonlySet<string>;
  selected: string;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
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
                  data-selected={selected === n.path}
                  onClick={() => {
                    onSelect(n.path);
                    if (container) onToggle(n.path);
                  }}
                  aria-expanded={container ? !closed.has(n.path) : undefined}
                >
                  <span className="dev-node__head">
                    {container ? (
                      <Icon name={closed.has(n.path) ? 'right' : 'chevron'} size={12} />
                    ) : null}
                    <strong>{n.label}</strong>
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
