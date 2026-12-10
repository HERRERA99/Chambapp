// "Teach Chambapp to read this page": opens the field picker in a tab and saves what the
// user picked. The popup asks for the site's permission first (it needs the click).
import { FIELD_KEYS, matchesPage, patternFromUrl, siteNameFromOrigin } from '../shared/taskSites';
import { parseImputeRecipe, recipeProblem } from '../shared/imputeRecipe';
import type { RecorderConfig } from '../content/impute-recorder';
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
/** Which overlay waits for the permission: reading a task, or logging time on it. */
type PendingMode = 'picker' | 'recorder';
const PENDING_MS = 120_000;

/** Remembers the tab whose picker waits for the site's permission (see onPermissionAdded). */
export async function pickerPending(tabId: number, mode: PendingMode = 'picker') {
  const tab = await chrome.tabs.get(tabId);
  const origin = httpOrigin(tab.url);
  if (!origin) return;
  await chrome.storage.session.set({ [PENDING_KEY]: { tabId, origin, mode, at: Date.now() } });
}

/** A permission just granted from the popup: open the picker it was asked for. */
export async function onPermissionAdded() {
  const pending = (await chrome.storage.session.get(PENDING_KEY))[PENDING_KEY] as
    { tabId: number; origin: string; mode?: PendingMode; at: number } | undefined;
  if (!pending || Date.now() - pending.at > PENDING_MS) return;
  if (!(await hasOdooPermission(pending.origin))) return;
  const tab = await chrome.tabs.get(pending.tabId).catch(() => null);
  if (!tab || httpOrigin(tab.url) !== pending.origin) return;
  if (pending.mode === 'recorder') await startRecorder(pending.tabId);
  else await startPicker(pending.tabId);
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

// ---------------------------------------------------------------- logging time

/** Opens the imputation recorder over the task page of a tab. */
export async function startRecorder(tabId: number) {
  await chrome.storage.session.remove(PENDING_KEY);
  const tab = await chrome.tabs.get(tabId);
  const origin = httpOrigin(tab.url);
  if (!origin) throw new Error('Abre la página de una tarea (una web con http:// o https://).');
  if (!(await hasOdooPermission(origin)))
    throw new Error('Concede el permiso para esta web y vuelve a intentarlo.');
  const { odooOrigin, odooDateFormat } = await getSettings();
  const existing = await taskSiteFor(origin);
  if (!existing && origin !== odooOrigin)
    throw new Error('Primero enséñale a Chambapp a leer las tareas de esta web.');
  const config: RecorderConfig = {
    name: existing?.name ?? 'Odoo',
    dateFormat: existing?.imputation?.dateFormat ?? odooDateFormat,
    previous: existing?.imputation?.steps.length ?? 0,
  };
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    files: ['/content/impute-recorder.js'],
  });
  await chrome.scripting.executeScript({
    target: { tabId, frameIds: [0] },
    func: (value: RecorderConfig) => globalThis.__chambappRecorder?.(value),
    args: [config],
  });
}

/**
 * Saves the recipe recorded on a tab's task page. The site comes from the tab's own
 * address; in Odoo, a site without picked fields is created to hold it.
 */
export async function saveRecipe(senderUrl: string | undefined, value: unknown): Promise<TaskSite> {
  const origin = httpOrigin(senderUrl);
  if (!origin || !senderUrl) throw new Error('Esta página no se puede configurar.');
  const raw = (value && typeof value === 'object' ? value : {}) as { steps?: unknown };
  const recipe = parseImputeRecipe({ ...raw, updatedAt: Date.now() });
  if (!recipe)
    throw new Error(
      (Array.isArray(raw.steps) && recipeProblem(raw.steps as never)) ||
        'Los pasos grabados no son válidos.',
    );
  const { odooOrigin } = await getSettings();
  const existing = await taskSiteFor(origin);
  if (!existing && origin !== odooOrigin)
    throw new Error('Primero enséñale a Chambapp a leer las tareas de esta web.');
  const page = existing?.page ?? patternFromUrl(senderUrl);
  if (!matchesPage(page, senderUrl))
    throw new Error(
      `Esta página no parece una tarea de ${existing?.name ?? 'Odoo'}: graba los pasos en una tarea.`,
    );
  return saveTaskSite({
    origin,
    name: existing?.name ?? 'Odoo',
    page,
    fields: existing?.fields ?? {},
    imputation: recipe,
    updatedAt: Date.now(),
  });
}

/** Forgets how to log time on a site (its fields stay). */
export async function removeRecipe(origin: string) {
  const existing = await taskSiteFor(origin);
  if (!existing?.imputation) return;
  const { imputation: _removed, ...rest } = existing;
  void _removed;
  await saveTaskSite(rest);
}
