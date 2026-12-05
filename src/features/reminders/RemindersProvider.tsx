import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  applyAction,
  dueReminders,
  isPending,
  ledgerKey,
  parseLedger,
  pruneLedger,
  readReminderSettings,
} from '../../domain/reminders';
import type { Reminder, ReminderLedger, ReminderScope } from '../../domain/reminders';
import { isLocalEdition } from '../../lib/edition';
import { useAuth } from '../auth/useAuth';
import { useExtension } from '../extension/useExtension';
import { useWorkspace } from '../workspace/useWorkspace';
import { reminderInputFromWorkspace } from './reminderInput';
import { reminderText } from './reminderText';
import { RemindersContext } from './useReminders';
import type { RemindersState } from './useReminders';

const LEDGER_STORAGE = 'chambapp.recordatorios.v1';
const NOTIFIED_STORAGE = 'chambapp.recordatorios.avisados.v1';
const LOCK_NAME = 'chambapp-recordatorios';

function readStorage(key: string): ReminderLedger {
  try {
    return parseLedger(JSON.parse(localStorage.getItem(key) ?? '{}'));
  } catch {
    return {};
  }
}

function readNotified(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(NOTIFIED_STORAGE) ?? '{}') as unknown;
    return value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).filter(([, at]) => typeof at === 'string') as [string, string][],
        )
      : {};
  } catch {
    return {};
  }
}

/**
 * Computes the reminders of the signed-in account every minute, shows them inside the app
 * (banner on "Hoy") and makes sure only one place shows them as system notifications:
 * the extension when it can, otherwise a single tab (Web Locks).
 */
export function RemindersProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { data } = useWorkspace();
  const extension = useExtension();
  const [now, setNow] = useState(() => new Date().toISOString());
  const [ledger, setLedger] = useState<ReminderLedger>(() => readStorage(LEDGER_STORAGE));
  // Without Web Locks (old browsers) every tab may notify.
  const [holdsLock, setHoldsLock] = useState(() => !('locks' in navigator));

  // One tick per minute.
  useEffect(() => {
    const tick = () => setNow(new Date().toISOString());
    const timer = setInterval(tick, 60_000);
    const onStorage = (event: StorageEvent) => {
      if (event.key === LEDGER_STORAGE) setLedger(readStorage(LEDGER_STORAGE));
    };
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  // Only one tab of this browser may show system notifications.
  useEffect(() => {
    if (!('locks' in navigator)) return;
    const release = new AbortController();
    navigator.locks
      .request(LOCK_NAME, { signal: release.signal }, () => {
        setHoldsLock(true);
        return new Promise<void>((resolve) =>
          release.signal.addEventListener('abort', () => resolve()),
        );
      })
      .catch(() => undefined);
    // Until granted, another tab is the emitter.
    return () => release.abort();
  }, []);

  const scope = useMemo<ReminderScope | null>(
    () =>
      user && data
        ? {
            backend: isLocalEdition ? 'local' : 'nube',
            account: user.id,
            generation: data.dataGeneration ?? null,
          }
        : null,
    [data, user],
  );

  const due = useMemo(() => {
    if (!data) return [];
    return dueReminders(
      reminderInputFromWorkspace(data, now),
      readReminderSettings(data.profile.preferencias),
    );
  }, [data, now]);

  const pending = useMemo(() => {
    if (!scope) return [];
    return due.filter(
      (reminder) =>
        isPending(ledger, ledgerKey(scope, reminder.id), now) &&
        isPending(extension.reminderStates, reminder.id, now),
    );
  }, [due, extension.reminderStates, ledger, now, scope]);

  const emitter: RemindersState['emitter'] = extension.reminders
    ? 'extension'
    : typeof Notification === 'undefined'
      ? 'none'
      : holdsLock
        ? 'tab'
        : 'other-tab';

  // The extension shows the notifications: give it the reminders the app computed
  // (complete data, also when the entries live in this browser). Sent every minute (`due`
  // is recomputed on each tick): that tells the extension a tab is taking care of it.
  const postReminders = useRef(extension.postReminders);
  useEffect(() => {
    postReminders.current = extension.postReminders;
  });
  const remindersByExtension = extension.reminders;
  useEffect(() => {
    if (remindersByExtension && scope) postReminders.current(scope, due);
  }, [due, remindersByExtension, scope]);

  // Without the extension, this tab notifies (once per reminder and snooze).
  useEffect(() => {
    if (emitter !== 'tab' || !scope || Notification.permission !== 'granted') return;
    const notified = readNotified();
    let changed = false;
    for (const reminder of pending) {
      const key = ledgerKey(scope, reminder.id);
      const snoozedUntil = ledger[key]?.snoozedUntil;
      if (notified[key] && (!snoozedUntil || notified[key] >= snoozedUntil)) continue;
      const text = reminderText(reminder);
      const notification = new Notification(text.title, {
        body: text.body,
        tag: key,
        icon: '/brand/favicon.svg',
      });
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
      notified[key] = now;
      changed = true;
    }
    if (changed) {
      const today = now.slice(0, 10);
      localStorage.setItem(
        NOTIFIED_STORAGE,
        JSON.stringify(pruneLedger(notified as unknown as ReminderLedger, today)),
      );
    }
  }, [emitter, ledger, now, pending, scope]);

  const act = useCallback(
    (reminder: Reminder, action: 'done' | 'snooze') => {
      if (!scope) return;
      const at = new Date().toISOString();
      setLedger((current) => {
        const next = pruneLedger(
          applyAction(current, ledgerKey(scope, reminder.id), action, at),
          reminder.date,
        );
        localStorage.setItem(LEDGER_STORAGE, JSON.stringify(next));
        return next;
      });
      if (extension.connected) extension.reminderAction(scope, reminder.id, action);
    },
    [extension, scope],
  );

  const value = useMemo<RemindersState>(
    () => ({
      pending,
      emitter,
      done: (reminder) => act(reminder, 'done'),
      snooze: (reminder) => act(reminder, 'snooze'),
    }),
    [act, emitter, pending],
  );

  return <RemindersContext.Provider value={value}>{children}</RemindersContext.Provider>;
}
