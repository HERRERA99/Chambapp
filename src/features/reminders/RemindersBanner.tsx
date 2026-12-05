import { Button } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { SNOOZE_MINUTES } from '../../domain/reminders';
import { reminderText } from './reminderText';
import { useReminders } from './useReminders';

import { tx } from '../../i18n/tx';
/** Reminders due now, inside the app ("Hoy"). */
export function RemindersBanner() {
  const { pending, done, snooze } = useReminders();
  if (!pending.length) return null;
  return (
    <section className="reminders" aria-label={tx('Recordatorios')}>
      {pending.map((reminder) => {
        const text = reminderText(reminder);
        return (
          <div key={reminder.id} className="reminders__item" role="status">
            <Icon name="bell" size={18} />
            <div className="reminders__text">
              <strong>{text.title}</strong>
              <span className="muted">{text.body}</span>
            </div>
            <div className="reminders__actions">
              <Button variant="ghost" onClick={() => snooze(reminder)}>
                {tx('Posponer {{0}} min', { 0: SNOOZE_MINUTES })}
              </Button>
              <Button variant="primary" icon="check" onClick={() => done(reminder)}>
                {tx('Hecho')}
              </Button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
