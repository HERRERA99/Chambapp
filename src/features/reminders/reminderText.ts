import type { Reminder } from '../../domain/reminders.ts';
import { msg, tx } from '../../i18n/tx.ts';

// src/domain/reminders.ts is shared with the extension and writes its texts in Spanish; the
// app shows them in the current language. The titles are catalog keys as they are; the
// bodies carry a duration or a count, matched here to keys with placeholders.
msg('¿Fichas la salida?');
msg('Tienes tiempo sin imputar');
msg('La semana está sin enviar');
msg('¿Sigue en marcha el cronómetro?');

const BODIES: [RegExp, (value: string) => string][] = [
  [
    /^Llevas (.+) fichadas hoy y la jornada sigue abierta\.$/,
    (value) => tx('Llevas {{0}} fichadas hoy y la jornada sigue abierta.', { 0: value }),
  ],
  [
    /^Hoy faltan (.+) por registrar en partes\.$/,
    (value) => tx('Hoy faltan {{0}} por registrar en partes.', { 0: value }),
  ],
  [
    /^(1) parte de esta semana sin enviar a Odoo\.$/,
    () => tx('1 parte de esta semana sin enviar a Odoo.'),
  ],
  [
    /^(\d+) partes de esta semana sin enviar a Odoo\.$/,
    (value) => tx('{{0}} partes de esta semana sin enviar a Odoo.', { 0: value }),
  ],
  [/^Lleva (.+) contando\.$/, (value) => tx('Lleva {{0}} contando.', { 0: value })],
];

/** Title and body of a reminder in the current language (Spanish when not recognised). */
export function reminderText(reminder: Pick<Reminder, 'title' | 'body'>) {
  let body = reminder.body;
  for (const [pattern, translate] of BODIES) {
    const match = pattern.exec(reminder.body);
    if (match) {
      body = translate(match[1]!);
      break;
    }
  }
  return { title: tx(reminder.title), body };
}
