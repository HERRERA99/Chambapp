import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_REMINDER_SETTINGS,
  applyAction,
  dueReminders,
  isPending,
  ledgerKey,
  parseLedger,
  pruneLedger,
  readReminderSettings,
} from '../src/domain/reminders.ts';
import type { ReminderInput, ReminderSettings } from '../src/domain/reminders.ts';
import {
  isAppMessage,
  isExtensionMessage,
  REMINDERS_CAPABILITY,
} from '../src/features/extension/protocol.ts';

const zone = 'Europe/Madrid';
// Friday 2026-12-04.
const at = (time: string) => `2026-12-04T${time}:00+01:00`;
const base: ReminderInput = {
  now: at('18:00'),
  zone,
  targetSeconds: 8 * 3600,
  workedSeconds: 6 * 3600,
  imputedSeconds: 6 * 3600,
  openAttendanceSince: null,
  runningTimerSince: null,
  unsentWeekEntries: 0,
};
const settings = DEFAULT_REMINDER_SETTINGS;
const kinds = (input: Partial<ReminderInput>, custom: ReminderSettings = settings) =>
  dueReminders({ ...base, ...input }, custom).map((reminder) => reminder.kind);

test('settings: defaults and invalid values fall back', () => {
  assert.deepEqual(readReminderSettings({}), DEFAULT_REMINDER_SETTINGS);
  const read = readReminderSettings({
    recordatorios: {
      activos: false,
      salida: { horasMaximas: 99, margenMinutos: 15 },
      sinImputar: { hora: '25:00' },
      semana: { dia: 4, hora: '12:30' },
    },
  });
  assert.equal(read.activos, false);
  assert.equal(read.salida.horasMaximas, 9);
  assert.equal(read.salida.margenMinutos, 15);
  assert.equal(read.sinImputar.hora, '17:30');
  assert.deepEqual(read.semana, { activo: true, dia: 4, hora: '12:30' });
});

test('clock-out: open attendance too long or past the target plus margin', () => {
  assert.deepEqual(
    kinds({ now: at('16:00'), openAttendanceSince: at('08:00'), workedSeconds: 7 * 3600 }),
    [],
  );
  assert.deepEqual(
    kinds({ now: at('17:00'), openAttendanceSince: at('08:30'), workedSeconds: 8.5 * 3600 }),
    ['salida'],
  );
  // Ten hours open, even with a long break that keeps worked time low.
  assert.deepEqual(
    kinds({
      now: at('18:30'),
      openAttendanceSince: at('08:30'),
      workedSeconds: 7 * 3600,
      imputedSeconds: 7 * 3600,
    }),
    ['salida'],
  );
  assert.deepEqual(
    kinds({ openAttendanceSince: null, workedSeconds: 12 * 3600, imputedSeconds: 12 * 3600 }),
    [],
  );
});

test('time not logged: only after the configured hour and above the threshold', () => {
  assert.deepEqual(kinds({ imputedSeconds: 5 * 3600 }), ['sin-imputar']);
  assert.deepEqual(kinds({ now: at('17:00'), imputedSeconds: 5 * 3600 }), []);
  assert.deepEqual(kinds({ imputedSeconds: 5.6 * 3600 }), []);
});

test('week not sent: on the configured weekday and hour', () => {
  assert.deepEqual(kinds({ unsentWeekEntries: 3 }), ['semana']);
  assert.deepEqual(kinds({ unsentWeekEntries: 3, now: at('13:00') }), []);
  assert.deepEqual(kinds({ unsentWeekEntries: 3, now: '2026-12-03T18:00:00+01:00' }), []);
});

test('forgotten timer', () => {
  assert.deepEqual(kinds({ runningTimerSince: at('13:00') }), ['cronometro']);
  assert.deepEqual(kinds({ runningTimerSince: at('15:00') }), []);
});

test('no working-day reminders on holidays, vacations or days off', () => {
  assert.deepEqual(
    kinds({
      targetSeconds: 0,
      imputedSeconds: 0,
      unsentWeekEntries: 5,
      runningTimerSince: at('08:00'),
    }),
    [],
  );
  // An attendance record left open is still worth a reminder.
  assert.deepEqual(kinds({ targetSeconds: 0, openAttendanceSince: at('07:00') }), ['salida']);
});

test('entries kept in a browser the extension cannot read are not judged', () => {
  assert.deepEqual(
    kinds({
      imputedSeconds: null,
      unsentWeekEntries: null,
      runningTimerSince: null,
      openAttendanceSince: at('07:00'),
    }),
    ['salida'],
  );
});

test('the master switch turns everything off', () => {
  assert.deepEqual(
    kinds({ openAttendanceSince: at('07:00'), imputedSeconds: 0 }, { ...settings, activos: false }),
    [],
  );
});

test('time zones: the day and the hour are the user’s', () => {
  // 17:00 UTC is 18:00 in Madrid (after 17:30) but 12:00 in New York.
  const input = { now: '2026-12-04T17:00:00Z', imputedSeconds: 0 };
  assert.deepEqual(kinds({ ...input, zone }), ['sin-imputar']);
  assert.deepEqual(kinds({ ...input, zone: 'America/New_York' }), []);
  const [reminder] = dueReminders({ ...base, ...input }, settings);
  assert.equal(reminder?.id, 'sin-imputar:2026-12-04');
});

test('ledger: keys change with account, backend and data generation', () => {
  const cloud = { backend: 'nube', account: 'a', generation: null };
  const other = { backend: 'nube', account: 'b', generation: null };
  const restored = { backend: 'local', account: 'a', generation: 'g2' };
  const id = 'salida:2026-12-04';
  const ledger = applyAction({}, ledgerKey(cloud, id), 'done', at('18:00'));
  assert.equal(isPending(ledger, ledgerKey(cloud, id), at('18:05')), false);
  assert.equal(isPending(ledger, ledgerKey(other, id), at('18:05')), true);
  assert.equal(isPending(ledger, ledgerKey(restored, id), at('18:05')), true);
});

test('ledger: snooze lasts 30 minutes; old days are pruned', () => {
  const key = ledgerKey({ backend: 'nube', account: 'a', generation: null }, 'semana:2026-12-04');
  const ledger = applyAction({}, key, 'snooze', '2026-12-04T17:00:00Z');
  assert.equal(isPending(ledger, key, '2026-12-04T17:29:00Z'), false);
  assert.equal(isPending(ledger, key, '2026-12-04T17:30:00Z'), true);
  const old = {
    'nube|a|-|salida:2026-11-20': { done: true as const },
    [key]: { done: true as const },
  };
  assert.deepEqual(Object.keys(pruneLedger(old, '2026-12-04')), [key]);
  assert.deepEqual(parseLedger({ x: { done: 'yes' }, y: { snoozedUntil: 'z' } }), {
    y: { snoozedUntil: 'z' },
  });
});

test('protocol: reminders between the app and the extension are validated', () => {
  const scope = { backend: 'nube', account: 'user', generation: null };
  const reminder = {
    id: 'salida:2026-12-04',
    kind: 'salida',
    date: '2026-12-04',
    title: '¿Fichas la salida?',
    body: 'Llevas 9 h fichadas hoy.',
  };
  assert.ok(
    isAppMessage({ source: 'chambapp-app', type: 'reminders-due', scope, reminders: [reminder] }),
  );
  assert.ok(
    !isAppMessage({
      source: 'chambapp-app',
      type: 'reminders-due',
      scope,
      reminders: [{ ...reminder, id: 'salida:2026-12-05' }],
    }),
  );
  assert.ok(
    isAppMessage({
      source: 'chambapp-app',
      type: 'reminder-action',
      scope,
      reminderId: reminder.id,
      action: 'snooze',
    }),
  );
  // An extension 0.8.0 says hello without capabilities: still valid, without reminders.
  const hello = {
    source: 'chambapp-extension',
    type: 'hello',
    version: '0.8.0',
    userId: null,
    odooOrigin: null,
  };
  assert.ok(isExtensionMessage(hello));
  assert.ok(
    isExtensionMessage({
      ...hello,
      version: '0.9.0',
      capabilities: [REMINDERS_CAPABILITY],
      notifications: true,
    }),
  );
  assert.ok(
    isExtensionMessage({
      source: 'chambapp-extension',
      type: 'reminders-state',
      states: { [reminder.id]: { done: true } },
    }),
  );
  assert.ok(
    !isExtensionMessage({
      source: 'chambapp-extension',
      type: 'reminders-state',
      states: { 'otra:2026-12-04': { done: true } },
    }),
  );
});
