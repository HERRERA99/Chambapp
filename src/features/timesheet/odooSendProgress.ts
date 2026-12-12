import { activeStatuses } from '../extension/protocol.ts';
import type { QueueStatus, QueueSummaryItem } from '../extension/protocol.ts';
import { msg } from '../../i18n/tx.ts';

/**
 * Live state of each line of a bulk send to Odoo, derived from what the app handed
 * to the browser extension and the queue the extension reports.
 */
export type OdooSendState = 'pending' | 'sending' | 'sent' | 'failed' | 'review';

/** What the app knows of one line of a bulk send. */
export type OdooSendTrack = {
  /** Key of the timesheet group (task and day). */
  key: string;
  /** Entries the line imputes. */
  entryIds: readonly string[];
  /** Request handed to the extension; null while it has not been handed over yet. */
  requestId: string | null;
  /** Why the app or the extension refused it before queueing; null otherwise. */
  rejection: string | null;
};

/** How a failed line may be retried. */
export type OdooSendRetry =
  /** The extension still holds the failed request: ask it to retry it as is. */
  | { kind: 'queue'; requestId: string }
  /** It never reached the queue: build the request again and hand it over. */
  | { kind: 'resend' };

export type OdooSendItemView = {
  key: string;
  state: OdooSendState;
  /** Why it failed or needs a look (Spanish, shown through tx); '' when nothing to say. */
  reason: string;
  /** Null for every line that is not a plain failure: those are never sent again. */
  retry: OdooSendRetry | null;
};

const stateByStatus: Record<QueueStatus, OdooSendState> = {
  pending: 'pending',
  processing: 'sending',
  success: 'sent',
  'sent-unmarked': 'sent',
  uncertain: 'review',
  error: 'failed',
};

export const SENT_UNMARKED = msg(
  'Está en Odoo, pero no se pudo marcar aquí: revísalo en la semana.',
);
export const UNCERTAIN = msg(
  'No se pudo comprobar si se creó en Odoo: revísalo en la semana antes de reenviarlo.',
);
export const SEND_FAILED = msg('No se pudo enviar a Odoo.');

/**
 * Queue item that tells this line's fate: its own request first; otherwise another
 * active request holding its entries (the extension keeps that one instead: "Esos
 * partes ya se están enviando"). Old errors or successes of other requests are not
 * this send's result; a success that still applies shows as imputed entries.
 */
export function queueItemFor(
  track: OdooSendTrack,
  queue: readonly QueueSummaryItem[],
): QueueSummaryItem | null {
  if (track.requestId) {
    const own = queue.find((item) => item.requestId === track.requestId);
    if (own) return own;
  }
  const entries = new Set(track.entryIds);
  const holding = queue.filter(
    (item) => activeStatuses.includes(item.status) && item.entryIds.some((id) => entries.has(id)),
  );
  return holding.at(-1) ?? null;
}

/** Live view of one line. Entries already imputed always count as sent. */
export function odooSendItemView(
  track: OdooSendTrack,
  queue: readonly QueueSummaryItem[],
  imputed: ReadonlySet<string>,
): OdooSendItemView {
  const base = { key: track.key, reason: '', retry: null };
  if (track.entryIds.length > 0 && track.entryIds.every((id) => imputed.has(id)))
    return { ...base, state: 'sent' };
  const item = queueItemFor(track, queue);
  if (item) {
    const state = stateByStatus[item.status];
    if (state === 'failed')
      return {
        ...base,
        state,
        reason: item.error || SEND_FAILED,
        retry: { kind: 'queue', requestId: item.requestId },
      };
    if (item.status === 'sent-unmarked')
      return { ...base, state, reason: item.error || SENT_UNMARKED };
    if (state === 'review') return { ...base, state, reason: item.error || UNCERTAIN };
    return { ...base, state };
  }
  if (track.rejection !== null)
    return {
      ...base,
      state: 'failed',
      reason: track.rejection || SEND_FAILED,
      retry: { kind: 'resend' },
    };
  return { ...base, state: 'pending' };
}

export type OdooSendSummary = Record<OdooSendState, number> & {
  total: number;
  /** Nothing is waiting or being sent any more. */
  finished: boolean;
};

export function odooSendSummary(views: readonly OdooSendItemView[]): OdooSendSummary {
  const summary = { pending: 0, sending: 0, sent: 0, failed: 0, review: 0 };
  for (const view of views) summary[view.state] += 1;
  return {
    ...summary,
    total: views.length,
    finished: summary.pending === 0 && summary.sending === 0,
  };
}

/**
 * Lines of `keys` (all of them when omitted) that may be retried right now, with how.
 * Only plain failures qualify: a line that is waiting, being sent, already in Odoo or
 * that may have reached it (review) is never handed over again, whatever the caller asks.
 */
export function retryTargets(
  tracks: readonly OdooSendTrack[],
  queue: readonly QueueSummaryItem[],
  imputed: ReadonlySet<string>,
  keys?: readonly string[],
): { key: string; retry: OdooSendRetry }[] {
  const wanted = keys ? new Set(keys) : null;
  const seen = new Set<string>();
  const targets: { key: string; retry: OdooSendRetry }[] = [];
  for (const track of tracks) {
    if (seen.has(track.key) || (wanted && !wanted.has(track.key))) continue;
    seen.add(track.key);
    const view = odooSendItemView(track, queue, imputed);
    if (view.state === 'failed' && view.retry) targets.push({ key: track.key, retry: view.retry });
  }
  return targets;
}
