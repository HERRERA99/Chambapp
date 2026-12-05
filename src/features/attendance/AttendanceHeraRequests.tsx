import type { HeraChangeRequest, HeraRequestClock } from '../extension/heraRequests';
import { msg, tx } from '../../i18n/tx';

const statusLabel = {
  concedida: msg('Solicitud concedida'),
  pendiente: msg('Solicitud pendiente'),
  denegada: msg('Solicitud denegada'),
  desconocido: msg('Estado desconocido'),
} as const;

const statusTone = {
  concedida: 'success',
  pendiente: 'warning',
  denegada: 'danger',
  desconocido: 'neutral',
} as const;

const statusOrder = ['pendiente', 'denegada', 'desconocido', 'concedida'] as const;

function clock({ kind, time }: HeraRequestClock) {
  return `${kind === 'entrada' ? 'E' : 'S'} ${time}`;
}

function requestedChange({ original, operation, change }: HeraChangeRequest) {
  return `${operation}${change ? ` ${clock(change)}` : ''} · ${original ? `antes ${clock(original)}` : tx('sin fichaje original')}`;
}

function summary(item: HeraChangeRequest) {
  return [requestedChange(item), item.reason].filter(Boolean).join(' · ');
}

function statusClass(status: HeraChangeRequest['status']) {
  return `badge badge--${statusTone[status]}`;
}

export function HeraDayBadge({ items }: { items: HeraChangeRequest[] }) {
  const status = statusOrder.find((status) => items.some((item) => item.status === status));
  if (!status) return null;
  return (
    <span className={statusClass(status)} title={items.map(summary).join('\n')}>
      {tx(statusLabel[status])}
    </span>
  );
}

export function HeraDayDetails({
  items,
  workedSeconds,
}: {
  items: HeraChangeRequest[];
  workedSeconds: number;
}) {
  if (!items.length) return null;
  const minutes = Math.floor(workedSeconds / 60);
  return (
    <section className="attendance-hera">
      <h3>{tx('Solicitudes en Hera')}</h3>
      <ul className="attendance-hera__list">
        {items.map((item, index) => (
          <li key={index}>
            <span className={statusClass(item.status)}>{tx(statusLabel[item.status])}</span>{' '}
            {item.status === 'desconocido' ? <span>{item.statusText}</span> : null}
            <p>{requestedChange(item)}</p>
            {item.reason ? <p className="muted">{item.reason}</p> : null}
          </li>
        ))}
      </ul>
      {items.some((item) => item.status !== 'concedida') ? (
        <p className="attendance-hera__warning">
          {tx('Mientras no la acepten cuentan {{0}} h', { 0: Math.floor(minutes / 60) })}{' '}
          {minutes % 60} {tx('min este día.')}
        </p>
      ) : null}
    </section>
  );
}
