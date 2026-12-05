import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import i18next from 'i18next';
import { DEFAULT_REMINDER_SETTINGS, dueReminders } from '../src/domain/reminders.ts';
import { reminderText } from '../src/features/reminders/reminderText.ts';

const catalog = (language: string) =>
  JSON.parse(
    readFileSync(new URL(`../src/i18n/locales/${language}.json`, import.meta.url), 'utf8'),
  ) as Record<string, string>;

// Friday 18:00 in Madrid: every reminder is due (open workday, unlogged time, unsent
// week and a timer running for 5 hours).
const reminders = (unsentWeekEntries: number) =>
  dueReminders(
    {
      now: '2026-12-04T18:00:00+01:00',
      zone: 'Europe/Madrid',
      targetSeconds: 8 * 3600,
      workedSeconds: 9 * 3600 + 15 * 60,
      imputedSeconds: 6 * 3600,
      openAttendanceSince: '2026-12-04T08:45:00+01:00',
      runningTimerSince: '2026-12-04T13:00:00+01:00',
      unsentWeekEntries,
    },
    DEFAULT_REMINDER_SETTINGS,
  );

test('reminders of the shared module are shown in the interface language', async () => {
  await i18next.init({
    lng: 'en',
    fallbackLng: 'es',
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
    resources: { es: { translation: catalog('es') }, en: { translation: catalog('en') } },
  });

  const shown = reminders(3).map(reminderText);
  assert.deepEqual(shown, [
    {
      title: 'Clock out?',
      body: 'You have clocked 9 h 15 min today and the workday is still open.',
    },
    {
      title: 'You have unlogged time',
      body: 'Today 3 h 15 min is still to be recorded in time entries.',
    },
    {
      title: 'The week has not been submitted',
      body: '3 time entries this week not sent to Odoo.',
    },
    { title: 'Is the timer still running?', body: 'It has been running for 5 h.' },
  ]);
  assert.equal(reminderText(reminders(1)[2]!).body, '1 time entry this week not sent to Odoo.');
  // Unknown text: kept as it is.
  assert.deepEqual(reminderText({ title: 'Otro aviso', body: 'Texto nuevo.' }), {
    title: 'Otro aviso',
    body: 'Texto nuevo.',
  });

  await i18next.changeLanguage('es');
  assert.equal(reminderText(reminders(3)[0]!).title, '¿Fichas la salida?');
});
