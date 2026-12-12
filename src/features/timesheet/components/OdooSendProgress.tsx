import { useEffect, useId, useRef } from 'react';
import { DateTime } from 'luxon';
import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import type { IconName } from '../../../shared/ui/Icon';
import { msg, tx } from '../../../i18n/tx';
import { currentLocale } from '../../../i18n';
import type { WeekOdooSendRow } from '../timesheet.model';
import type { OdooSendItemView, OdooSendState, OdooSendSummary } from '../odooSendProgress';

export type OdooSendProgressItem = {
  row: WeekOdooSendRow;
  view: OdooSendItemView;
  /** A retry of this line is being handed to the extension. */
  retrying: boolean;
};

const stateLook: Record<OdooSendState, { label: string; icon: IconName }> = {
  pending: { label: msg('Pendiente'), icon: 'clock' },
  sending: { label: msg('Enviándose…'), icon: 'refresh' },
  sent: { label: msg('Enviado'), icon: 'check' },
  failed: { label: msg('Fallido'), icon: 'close' },
  review: { label: msg('Revisar en Odoo'), icon: 'info' },
};

function shortDay(date: string) {
  return DateTime.fromISO(date, { zone: 'UTC' }).setLocale(currentLocale()).toFormat('ccc d');
}

/**
 * Live progress of a bulk send to Odoo: one line per group with its state, a summary
 * when nothing is left in flight, and retries limited to plain failures.
 */
export function OdooSendProgress({
  items,
  summary,
  handingOver,
  onRetry,
  onRetryAll,
  onClose,
}: {
  items: readonly OdooSendProgressItem[];
  summary: OdooSendSummary;
  /** The lines are still being handed to the extension (closing is not allowed yet). */
  handingOver: boolean;
  onRetry: (key: string) => void;
  onRetryAll: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const headRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const finished = summary.finished && !handingOver;
  const done = summary.sent + summary.failed + summary.review;
  const anyRetrying = items.some((item) => item.retrying);
  const percent = summary.total ? Math.round((done / summary.total) * 100) : 0;

  // The review table is gone: move the focus to the progress, then to the summary.
  useEffect(() => {
    headRef.current?.focus();
  }, []);
  useEffect(() => {
    if (finished) summaryRef.current?.focus();
  }, [finished]);

  const counts = tx('Enviados: {{0}} · Fallidos: {{1}} · Pendientes: {{2}}', {
    0: summary.sent,
    1: summary.failed,
    2: summary.pending + summary.sending,
  });
  const status = finished
    ? summary.review > 0
      ? tx('Envío terminado. Enviados: {{0}} · Fallidos: {{1}} · Por revisar: {{2}}', {
          0: summary.sent,
          1: summary.failed,
          2: summary.review,
        })
      : tx('Envío terminado. Enviados: {{0}} · Fallidos: {{1}}', {
          0: summary.sent,
          1: summary.failed,
        })
    : summary.review > 0
      ? `${counts} · ${tx('Por revisar: {{0}}', { 0: summary.review })}`
      : counts;

  return (
    <section className="odoo-send-progress" aria-labelledby={`${id}-title`}>
      <div className="odoo-send-progress__head" ref={headRef} tabIndex={-1}>
        <div className="odoo-send-progress__head-row">
          <h3 id={`${id}-title`} className="odoo-send-progress__title">
            {finished ? tx('Resultado del envío') : tx('Progreso del envío')}
          </h3>
          <span className="odoo-send-progress__count mono">
            {tx('{{0}} de {{1}}', { 0: done, 1: summary.total })}
          </span>
        </div>
        <div
          className="odoo-send-progress__meter"
          role="progressbar"
          aria-labelledby={`${id}-title`}
          aria-valuemin={0}
          aria-valuemax={summary.total}
          aria-valuenow={done}
          aria-valuetext={tx('{{0}} de {{1}} terminados', { 0: done, 1: summary.total })}
        >
          <span
            className={`odoo-send-progress__meter-fill ${summary.failed > 0 ? 'odoo-send-progress__meter-fill--failed' : ''}`}
            style={{ width: `${percent}%` }}
          />
        </div>
        <p
          className="odoo-send-progress__status"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {status}
        </p>
      </div>

      {finished ? (
        <div
          className="odoo-send-progress__summary"
          ref={summaryRef}
          tabIndex={-1}
          aria-label={tx('Resumen del envío')}
        >
          <div className="odoo-send-progress__tile odoo-send-progress__tile--sent">
            <span className="odoo-send-progress__tile-value mono">{summary.sent}</span>
            <span className="odoo-send-progress__tile-label">{tx('Enviados')}</span>
          </div>
          <div className="odoo-send-progress__tile odoo-send-progress__tile--failed">
            <span className="odoo-send-progress__tile-value mono">{summary.failed}</span>
            <span className="odoo-send-progress__tile-label">{tx('Fallidos')}</span>
          </div>
          {summary.review > 0 ? (
            <div className="odoo-send-progress__tile odoo-send-progress__tile--review">
              <span className="odoo-send-progress__tile-value mono">{summary.review}</span>
              <span className="odoo-send-progress__tile-label">{tx('Por revisar')}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      <ol className="odoo-send-progress__list" aria-label={tx('Líneas enviadas a Odoo')}>
        {items.map(({ row, view, retrying }) => {
          const look = stateLook[view.state];
          const reasonId = `${id}-${row.group.key}-reason`;
          const day = shortDay(row.group.date);
          return (
            <li
              key={row.group.key}
              className={`odoo-send-progress__item odoo-send-progress__item--${view.state}`}
            >
              <span className="odoo-send-progress__icon">
                <Icon name={look.icon} size={14} />
              </span>
              <div className="odoo-send-progress__body">
                <span className="odoo-send-progress__task">
                  <span>{tx(row.group.title)}</span>
                  {row.group.odooId ? (
                    <span className="timesheet__odoo-id mono" title={row.group.odooId}>
                      {row.group.odooId}
                    </span>
                  ) : null}
                </span>
                <span className="odoo-send-progress__meta">
                  <span className="odoo-send-progress__day">{day}</span>
                  {row.request ? <span className="mono">{row.request.horasFormato}</span> : null}
                </span>
                {view.reason ? (
                  <p className="odoo-send-progress__reason" id={reasonId}>
                    {tx(view.reason)}
                  </p>
                ) : null}
              </div>
              <div className="odoo-send-progress__side">
                <span className="odoo-send-progress__state">
                  <span className="sr-only">{tx('Estado:')} </span>
                  {retrying ? tx('Reintentando…') : tx(look.label)}
                </span>
                {view.retry ? (
                  <Button
                    className="odoo-send-progress__retry"
                    icon="refresh"
                    disabled={handingOver || retrying}
                    aria-label={tx('Reintentar {{0}} ({{1}})', { 0: tx(row.group.title), 1: day })}
                    aria-describedby={view.reason ? reasonId : undefined}
                    onClick={() => onRetry(row.group.key)}
                  >
                    {tx('Reintentar')}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      {finished && summary.review > 0 ? (
        <p className="odoo-send-progress__note" role="note">
          <Icon name="info" size={14} />
          <span>
            {tx(
              'Chambapp no reenvía las líneas por revisar por si ya entraron en Odoo. Compruébalas en Odoo y resuélvelas desde la semana.',
            )}
          </span>
        </p>
      ) : null}
      {!finished ? (
        <p className="odoo-send-progress__notice dim">
          {handingOver
            ? tx('Entregando las líneas a la extensión…')
            : tx(
                'La extensión envía las líneas de una en una. Puedes cerrar esta ventana: el envío sigue en segundo plano.',
              )}
        </p>
      ) : null}

      <div className="form-actions">
        {finished && summary.failed > 0 ? (
          <Button variant="secondary" icon="refresh" disabled={anyRetrying} onClick={onRetryAll}>
            {tx('Reintentar fallidos ({{0}})', { 0: summary.failed })}
          </Button>
        ) : null}
        <Button variant={finished ? 'primary' : 'ghost'} disabled={handingOver} onClick={onClose}>
          {finished ? tx('Cerrar') : tx('Seguir en segundo plano')}
        </Button>
      </div>
    </section>
  );
}
