// "Teach Chambapp to read this page": opens the field picker in a tab and saves what the
// user picked. The popup asks for the site's permission first (it needs the click).
import { FIELD_KEYS, patternFromUrl, siteNameFromOrigin } from '../shared/taskSites';
import type { FieldKey, FieldPick, TaskSite } from '../shared/taskSites';
import type { PickerConfig } from '../shared/picker';
import { getSettings, hasOdooPermission, saveTaskSite, taskSiteFor } from './settings';

function httpOrigin(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

const PENDING_KEY = 'chambapp_picker_pending_v1';
const PENDING_MS = 120_000;

/** Remembers the tab whose picker waits for the site's permission (see onPermissionAdded). */
export async function pickerPending(tabId: number) {
  const tab = await chrome.tabs.get(tabId);
  const origin = httpOrigin(tab.url);
  if (!origin) return;
  await chrome.storage.session.set({ [PENDING_KEY]: { tabId, origin, at: Date.now() } });
}

/** A permission just granted from the popup: open the picker it was asked for. */
export async function onPermissionAdded() {
  const pending = (await chrome.storage.session.get(PENDING_KEY))[PENDING_KEY] as
    { tabId: number; origin: string; at: number } | undefined;
  if (!pending || Date.now() - pending.at > PENDING_MS) return;
  if (!(await hasOdooPermission(pending.origin))) return;
  const tab = await chrome.tabs.get(pending.tabId).catch(() => null);
  if (!tab || httpOrigin(tab.url) !== pending.origin) return;
  await startPicker(pending.tabId);
}

/** Opens the picker over the page of a tab. */
export async function startPicker(tabId: number) {
  await chrome.storage.session.remove(PENDING_KEY);
  const tab = await chrome.tabs.get(tabId);
  const origin = httpOrigin(tab.url);
  if (!origin) throw new Error('Abre la página de una tarea (una web con http:// o https://).');
  if (!(await hasOdooPermission(origin)))
    throw new Error('Concede el permiso para leer esta web y vuelve a intentarlo.');
  const { odooOrigin } = await getSettings();
  const existing = await taskSiteFor(origin);
  const config: PickerConfig = {
    odoo: origin === odooOrigin,
    name: existing?.name ?? (origin === odooOrigin ? 'Odoo' : siteNameFromOrigin(origin)),
    fields: existing?.fields ?? {},
  };
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    files: ['/content/field-picker.js'],
  });
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: (value: PickerConfig) => globalThis.__chambappPicker?.(value),
    args: [config],
  });
}

/** What the picker sends: a name and a pick per field, checked here. */
function pickedFields(value: unknown): Partial<Record<FieldKey, FieldPick>> {
  const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const fields: Partial<Record<FieldKey, FieldPick>> = {};
  for (const key of FIELD_KEYS) {
    const pick = raw[key] as Record<string, unknown> | undefined;
    if (pick && typeof pick.selector === 'string')
      fields[key] = {
        selector: pick.selector,
        label: typeof pick.label === 'string' ? pick.label : '',
      };
  }
  return fields;
}

/**
 * Saves the picks of a tab's page. The site and the shape of its task pages come from the
 * tab's own address (never from the page), then the detector reads the page again.
 */
export async function savePicked(
  tabId: number,
  senderUrl: string | undefined,
  value: { name?: unknown; fields?: unknown },
): Promise<TaskSite> {
  const origin = httpOrigin(senderUrl);
  if (!origin || !senderUrl) throw new Error('Esta página no se puede configurar.');
  const site = await saveTaskSite({
    origin,
    name: typeof value.name === 'string' ? value.name : '',
    page: patternFromUrl(senderUrl),
    fields: pickedFields(value.fields),
    updatedAt: Date.now(),
  });
  await chrome.scripting
    .executeScript({ target: { tabId, frameIds: [0] }, files: ['/content/task-detect.js'] })
    .catch(() => undefined);
  return site;
}
