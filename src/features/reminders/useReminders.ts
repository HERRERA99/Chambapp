import { createContext, useContext } from 'react';
import type { Reminder } from '../../domain/reminders';

export type RemindersState = {
  /** Reminders due now and not done or snoozed. */
  pending: Reminder[];
  done: (reminder: Reminder) => void;
  snooze: (reminder: Reminder) => void;
  /** Who shows the system notifications: the extension, this tab, another tab or nobody. */
  emitter: 'extension' | 'tab' | 'other-tab' | 'none';
};

export const RemindersContext = createContext<RemindersState>({
  pending: [],
  done: () => {},
  snooze: () => {},
  emitter: 'none',
});

export function useReminders() {
  return useContext(RemindersContext);
}
