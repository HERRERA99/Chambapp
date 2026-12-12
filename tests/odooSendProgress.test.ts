import assert from 'node:assert/strict';
import test from 'node:test';
import type { QueueStatus, QueueSummaryItem } from '../src/features/extension/protocol.ts';
import {
  odooSendItemView,
  odooSendSummary,
  queueItemFor,
  retryTargets,
  SEND_FAILED,
  SENT_UNMARKED,
  UNCERTAIN,
} from '../src/features/timesheet/odooSendProgress.ts';
import type { OdooSendTrack } from '../src/features/timesheet/odooSendProgress.ts';

const none = new Set<string>();

function track(key: string, overrides: Partial<OdooSendTrack> = {}): OdooSendTrack {
  return {
    key,
    entryIds: [`${key}-1`, `${key}-2`],
    requestId: `req-${key}`,
    rejection: null,
    ...overrides,
  };
}

function queued(
  key: string,
  status: QueueStatus,
  overrides: Partial<QueueSummaryItem> = {},
): QueueSummaryItem {
  return {
    requestId: `req-${key}`,
    taskId: 'task',
    entryIds: [`${key}-1`, `${key}-2`],
    status,
    error: '',
    ...overrides,
  };
}

test('odooSendItemView maps each queue status to its live state', () => {
  const expected: Record<QueueStatus, string> = {
    pending: 'pending',
    processing: 'sending',
    success: 'sent',
    'sent-unmarked': 'sent',
    uncertain: 'review',
    error: 'failed',
  };
  for (const [status, state] of Object.entries(expected) as [QueueStatus, string][]) {
    assert.equal(odooSendItemView(track('a'), [queued('a', status)], none).state, state, status);
  }
});

test('odooSendItemView: a line not handed over yet, or not reported yet, is pending', () => {
  assert.deepEqual(odooSendItemView(track('a', { requestId: null }), [], none), {
    key: 'a',
    state: 'pending',
    reason: '',
    retry: null,
  });
  assert.equal(odooSendItemView(track('a'), [], none).state, 'pending');
});

test('odooSendItemView: failures carry their reason and how to retry them', () => {
  const failed = odooSendItemView(
    track('a'),
    [queued('a', 'error', { error: 'Odoo pide el campo «Proyecto».' })],
    none,
  );
  assert.equal(failed.state, 'failed');
  assert.equal(failed.reason, 'Odoo pide el campo «Proyecto».');
  assert.deepEqual(failed.retry, { kind: 'queue', requestId: 'req-a' });

  assert.equal(odooSendItemView(track('a'), [queued('a', 'error')], none).reason, SEND_FAILED);

  const rejected = odooSendItemView(
    track('a', { requestId: null, rejection: 'La tarea no tiene enlace de Odoo.' }),
    [],
    none,
  );
  assert.equal(rejected.state, 'failed');
  assert.equal(rejected.reason, 'La tarea no tiene enlace de Odoo.');
  assert.deepEqual(rejected.retry, { kind: 'resend' });
  assert.equal(odooSendItemView(track('a', { rejection: '' }), [], none).reason, SEND_FAILED);
});

test('odooSendItemView: lines that reached or may have reached Odoo explain why and are not retryable', () => {
  const unmarked = odooSendItemView(track('a'), [queued('a', 'sent-unmarked')], none);
  assert.deepEqual(unmarked, { key: 'a', state: 'sent', reason: SENT_UNMARKED, retry: null });
  const uncertain = odooSendItemView(track('a'), [queued('a', 'uncertain')], none);
  assert.deepEqual(uncertain, { key: 'a', state: 'review', reason: UNCERTAIN, retry: null });
  assert.equal(
    odooSendItemView(track('a'), [queued('a', 'uncertain', { error: 'Odoo tardó.' })], none).reason,
    'Odoo tardó.',
  );
});

test('odooSendItemView: imputed entries count as sent even after a rejection', () => {
  const imputed = new Set(['a-1', 'a-2']);
  const view = odooSendItemView(track('a', { rejection: 'No ha respondido.' }), [], imputed);
  assert.equal(view.state, 'sent');
  assert.equal(view.retry, null);
  // Only some of its entries imputed: not sent yet.
  assert.equal(odooSendItemView(track('a'), [], new Set(['a-1'])).state, 'pending');
});

test('queueItemFor: own request first, then another active request holding its entries', () => {
  const own = queued('a', 'processing');
  const other = queued('b', 'pending', { entryIds: ['a-2'] });
  assert.equal(queueItemFor(track('a'), [other, own]), own);
  // "Esos partes ya se están enviando": the extension kept the other request.
  assert.equal(queueItemFor(track('a'), [other]), other);
  // A plain error of another request is not this send's result.
  assert.equal(queueItemFor(track('a'), [queued('b', 'error', { entryIds: ['a-1'] })]), null);
  // Nor an old success (entries imputed then undone): the imputed entries tell a live one.
  assert.equal(queueItemFor(track('a'), [queued('b', 'success', { entryIds: ['a-1'] })]), null);
  assert.equal(
    queueItemFor(track('a'), [queued('b', 'uncertain', { entryIds: ['a-1'] })])?.status,
    'uncertain',
  );
});

test('odooSendItemView: an extension that timed out but did queue the line shows the real state', () => {
  const view = odooSendItemView(
    track('a', { rejection: 'La extensión no ha respondido. Recarga la página.' }),
    [queued('a', 'success')],
    none,
  );
  assert.equal(view.state, 'sent');
  assert.equal(view.retry, null);
});

test('odooSendSummary counts every state and finishes when nothing is in flight', () => {
  const views = [
    odooSendItemView(track('a'), [queued('a', 'success')], none),
    odooSendItemView(track('b'), [queued('b', 'error')], none),
    odooSendItemView(track('c'), [queued('c', 'uncertain')], none),
    odooSendItemView(track('d'), [queued('d', 'processing')], none),
  ];
  const summary = odooSendSummary(views);
  assert.deepEqual(summary, {
    pending: 0,
    sending: 1,
    sent: 1,
    failed: 1,
    review: 1,
    total: 4,
    finished: false,
  });
  assert.equal(odooSendSummary(views.slice(0, 3)).finished, true);
  assert.equal(odooSendSummary([]).finished, true);
});

test('retryTargets never hands over again a line that entered Odoo, is in flight or needs review', () => {
  const tracks = [
    track('sent'),
    track('unmarked'),
    track('uncertain'),
    track('pending'),
    track('processing'),
    track('imputed', { rejection: 'No ha respondido.' }),
    track('failed'),
    track('rejected', { requestId: null, rejection: 'Sin enlace.' }),
  ];
  const queue = [
    queued('sent', 'success'),
    queued('unmarked', 'sent-unmarked'),
    queued('uncertain', 'uncertain'),
    queued('pending', 'pending'),
    queued('processing', 'processing'),
    queued('failed', 'error', { error: 'Odoo no cargó.' }),
  ];
  const imputed = new Set(['imputed-1', 'imputed-2']);
  assert.deepEqual(retryTargets(tracks, queue, imputed), [
    { key: 'failed', retry: { kind: 'queue', requestId: 'req-failed' } },
    { key: 'rejected', retry: { kind: 'resend' } },
  ]);
  // Asking explicitly for lines that are already in Odoo returns nothing.
  assert.deepEqual(
    retryTargets(tracks, queue, imputed, ['sent', 'unmarked', 'uncertain', 'imputed', 'pending']),
    [],
  );
  assert.deepEqual(retryTargets(tracks, queue, imputed, ['failed', 'failed', 'unknown']), [
    { key: 'failed', retry: { kind: 'queue', requestId: 'req-failed' } },
  ]);
});

test('retryTargets: a rejected line whose entries got queued or sent meanwhile is not resent', () => {
  const rejected = track('a', { requestId: null, rejection: 'No ha respondido.' });
  for (const status of ['pending', 'processing', 'uncertain', 'sent-unmarked'] as const) {
    assert.deepEqual(
      retryTargets([rejected], [queued('other', status, { entryIds: ['a-1'] })], none),
      [],
      status,
    );
  }
  // Sent meanwhile by another request: its entries are imputed now.
  assert.deepEqual(retryTargets([rejected], [], new Set(['a-1', 'a-2'])), []);
});
