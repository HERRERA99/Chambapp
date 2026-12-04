// Reminders as system notifications (Plan 15, PR 3). The extension is the only emitter when
// it announces the "recordatorios" capability to the app and may show notifications:
//  - while a Chambapp tab of the account is open, that tab computes the reminders from its
//    complete data and sends them here ("reminders-due");
//  - otherwise the extension computes them itself every minute from the database, with the
//    same rules (src/domain/reminders.ts). When the entries live in the browser (storage
//    mode "local" of the cloud), only the clock-out reminder is computed: the others would
//    fire on incomplete data.
// "Done" and "snooze" are kept per backend + account + data generation + reminder + day.
import { DateTime } from 'luxon';
import type { WorkspaceData } from '../../../src/domain/models';
import {
  applyAction,
  dueReminders,
  isPending,
  ledgerKey,
  parseLedger,
  pruneLedger,
  readReminderSettings,
} from '../../../src/domain/reminders';
import type {
  LedgerState,
  Reminder,
  ReminderLedger,
  ReminderScope,
} from '../../../src/domain/reminders';
import { reminderInputFromWorkspace } from '../../../src/features/reminders/reminderInput';
import { appOrigins, appTabs } from './appTabs';
import { currentSession } from './supabase';

const STORE = 'reminders';
/** The app sends its reminders every minute; after this, the extension computes them. */
const APP_FRESH_MS = 3 * 60_000;
const DATA_TTL_MS = 5 * 60_000;

type Store = {
  ledger: ReminderLedger;
  /** When each reminder (ledger key) was last notified. */
  notified: Record<string, string>;
  /** Last time an app tab sent the reminders of an account (scope key). */
  appAt: Record<string, number>;
};

async function readStore(): Promise<Store> {
  const raw = (await chrome.storage.local.get(STORE))[STORE] as Partial<Store> | undefined;
  return {
    ledger: parseLedger(raw?.ledger),
    notified: raw?.notified && typeof raw.notified === 'object' ? raw.notified : {},
    appAt: raw?.appAt && typeof raw.appAt === 'object' ? raw.appAt : {},
  };
}

async function writeStore(store: Store) {
  const today = new Date().toISOString().slice(0, 10);
  await chrome.storage.local.set({
    [STORE]: {
      ledger: pruneLedger(store.ledger, today),
      notified: pruneLedger(store.notified as unknown as ReminderLedger, today),
      appAt: store.appAt,
    },
  });
}

const scopeKey = (scope: ReminderScope) => ledgerKey(scope, '');
const notificationId = (key: string) => `chambapp-reminder|${key}`;

/** Whether this browser lets the extension show notifications. */
export async function notificationsAllowed(): Promise<boolean> {
  if (!chrome.notifications) return false;
  if (!chrome.notifications.getPermissionLevel) return true; // Firefox
  return new Promise((resolve) =>
    chrome.notifications.getPermissionLevel((level) => resolve(level === 'granted')),
  );
}

/** Scope of the session the extension is signed in to. */
async function sessionScope() {
  const session = await currentSession();
  if (!session) return null;
  const scope: ReminderScope = {
    backend: session.backend,
    account: session.user.id,
    generation: session.backend === 'local' ? session.generation : null,
  };
  return { session, scope };
}

const sameScope = (a: ReminderScope, b: ReminderScope) =>
  a.backend === b.backend && a.account === b.account && a.generation === b.generation;

async function show(scope: ReminderScope, reminders: Reminder[], store: Store, now: string) {
  if (!(await notificationsAllowed())) return;
  const buttons = navigator.userAgent.includes('Firefox')
    ? undefined
    : [{ title: 'Hecho' }, { title: 'Posponer 30 min' }];
  for (const reminder of reminders) {
    const key = ledgerKey(scope, reminder.id);
    if (!isPending(store.ledger, key, now)) continue;
    const snoozedUntil = store.ledger[key]?.snoozedUntil;
    const last = store.notified[key];
    if (last && (!snoozedUntil || last >= snoozedUntil)) continue;
    await chrome.notifications.create(notificationId(key), {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
      title: reminder.title,
      message: reminder.body,
      ...(buttons ? { buttons, requireInteraction: true } : {}),
    });
    store.notified[key] = now;
  }
}

/** Reminders computed by a Chambapp tab: notify them and return their states. */
export async function remindersFromApp(
  scope: ReminderScope,
  reminders: Reminder[],
): Promise<Record<string, LedgerState> | null> {
  const current = await sessionScope();
  if (!current || !sameScope(current.scope, scope)) return null;
  const store = await readStore();
  const now = new Date().toISOString();
  store.appAt[scopeKey(scope)] = Date.now();
  await show(scope, reminders, store, now);
  await writeStore(store);
  const states: Record<string, LedgerState> = {};
  for (const reminder of reminders) {
    const state = store.ledger[ledgerKey(scope, reminder.id)];
    if (state) states[reminder.id] = state;
  }
  return states;
}

export async function reminderActionFromApp(
  scope: ReminderScope,
  reminderId: string,
  action: 'done' | 'snooze',
) {
  const current = await sessionScope();
  if (!current || !sameScope(current.scope, scope)) return;
  await act(ledgerKey(scope, reminderId), action);
}

async function act(key: string, action: 'done' | 'snooze') {
  const store = await readStore();
  store.ledger = applyAction(store.ledger, key, action, new Date().toISOString());
  await writeStore(store);
  await chrome.notifications?.clear(notificationId(key));
}

// ------------------------------------------------------- the extension's own computation

let cache: { account: string; at: number; data: WorkspaceData; entriesKnown: boolean } | null =
  null;

export function forgetReminderData() {
  cache = null;
}

async function loadData(
  session: NonNullable<Awaited<ReturnType<typeof currentSession>>>,
): Promise<{ data: WorkspaceData; entriesKnown: boolean } | null> {
  if (cache && cache.account === session.account && Date.now() - cache.at < DATA_TTL_MS)
    return cache;
  const db = session.client;
  const since = DateTime.now().minus({ days: 14 }).toISODate()!;
  const signal = AbortSignal.timeout(20_000);
  const [profile, tasks, entries, configurations, days, jornadas, fichajes, absences, breaks] =
    await Promise.all([
      db.from('perfiles').select('*').eq('id', session.user.id).abortSignal(signal).single(),
      db.from('tareas').select('*').is('eliminado_en', null).abortSignal(signal),
      db.from('partes_detalle').select('*').gte('fecha', since).abortSignal(signal),
      db.from('configuraciones_semanales').select('*').abortSignal(signal),
      db.from('dias_configuracion_semanal').select('*').abortSignal(signal),
      db.from('jornadas').select('*').gte('fecha', since).abortSignal(signal),
      db.from('fichajes_detalle').select('*').gte('fecha', since).abortSignal(signal),
      db.from('ausencias').select('*').abortSignal(signal),
      db.from('descansos').select('*').abortSignal(signal),
    ]);
  const failed = [profile, tasks, entries, configurations, days, jornadas, fichajes, absences].find(
    (result) => result.error,
  );
  if (failed || !profile.data) return null;
  const preferences = (profile.data as { preferencias?: Record<string, unknown> }).preferencias;
  const data = {
    profile: profile.data,
    projects: [],
    tasks: tasks.data ?? [],
    notes: [],
    entries: entries.data ?? [],
    configurations: configurations.data ?? [],
    days: days.data ?? [],
    jornadas: jornadas.data ?? [],
    fichajes: fichajes.data ?? [],
    absences: absences.data ?? [],
    breaks: breaks.error ? [] : (breaks.data ?? []),
    serverTime: new Date().toISOString(),
    receivedAt: Date.now(),
    dataGeneration: session.backend === 'local' ? (session.generation ?? undefined) : undefined,
  } as unknown as WorkspaceData;
  // Entries kept in the browser are not in the database: do not judge them from here.
  const entriesKnown = session.backend === 'local' || preferences?.almacenamiento !== 'local';
  cache = { account: session.account, at: Date.now(), data, entriesKnown };
  return cache;
}

/** Every minute: compute and notify when no Chambapp tab is doing it. */
export async function remindersTick() {
  const current = await sessionScope().catch(() => null);
  if (!current) return;
  const { session, scope } = current;
  const store = await readStore();
  const appAt = store.appAt[scopeKey(scope)] ?? 0;
  if (Date.now() - appAt < APP_FRESH_MS && (await appTabs()).length) return;
  const loaded = await loadData(session).catch(() => null);
  if (!loaded) return;
  const now = new Date().toISOString();
  const reminders = dueReminders(
    reminderInputFromWorkspace(loaded.data, now, loaded.entriesKnown),
    readReminderSettings(loaded.data.profile.preferencias),
  );
  await show(scope, reminders, store, now);
  await writeStore(store);
}

async function openChambapp() {
  const [tab] = await appTabs();
  if (tab?.id !== undefined) {
    await chrome.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined) await chrome.windows.update(tab.windowId, { focused: true });
    return;
  }
  const session = await currentSession();
  const origin = session?.backend === 'local' ? appOrigins().at(-1) : appOrigins()[0];
  await chrome.tabs.create({ url: `${origin}/resumen` });
}

export function listenToNotifications() {
  if (!chrome.notifications) return;
  chrome.notifications.onClicked.addListener((id) => {
    if (!id.startsWith('chambapp-reminder|')) return;
    void chrome.notifications.clear(id);
    void openChambapp();
  });
  chrome.notifications.onButtonClicked?.addListener((id, button) => {
    if (!id.startsWith('chambapp-reminder|')) return;
    void act(id.slice('chambapp-reminder|'.length), button === 0 ? 'done' : 'snooze');
  });
}
