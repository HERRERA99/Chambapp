import { Button } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { SNOOZE_MINUTES } from '../../domain/reminders';
import { useReminders } from './useReminders';

/** Reminders due now, inside the app ("Hoy"). */
export function RemindersBanner() {
  const { pending, done, snooze } = useReminders();
  if (!pending.length) return null;
  return (
    <section className="reminders" aria-label="Recordatorios">
      {pending.map((reminder) => (
        <div key={reminder.id} className="reminders__item" role="status">
          <Icon name="bell" size={18} />
          <div className="reminders__text">
            <strong>{reminder.title}</strong>
            <span className="muted">{reminder.body}</span>
          </div>
          <div className="reminders__actions">
            <Button variant="ghost" onClick={() => snooze(reminder)}>
              Posponer {SNOOZE_MINUTES} min
            </Button>
            <Button variant="primary" icon="check" onClick={() => done(reminder)}>
              Hecho
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}
