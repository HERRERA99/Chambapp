// Registered only for the configured Odoo and the task apps the user set up. Tells the
// worker when the tab shows a task: Odoo's form (with the fields the user picked, if any,
// winning over the built-in ones) or a page of another app read with its picked fields.
import { readOdooTask } from '../shared/odooForm';
import { readSiteTask } from '../shared/siteTask';
import type { DetectedTask } from '../shared/odooTask';
import { TASK_SITES_KEY, parseTaskSites } from '../shared/taskSites';
import type { TaskSite } from '../shared/taskSites';

declare global {
  var __chambappDetect: (() => void) | undefined;
}

const SETTINGS_KEY = 'chambapp_settings_v1';

if (globalThis.__chambappDetect) globalThis.__chambappDetect();
else start();

function start() {
  let odooOrigin: string | null = null;
  let site: TaskSite | null = null;
  let last = '';
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function load() {
    const stored = await chrome.storage.local.get([SETTINGS_KEY, TASK_SITES_KEY]);
    const settings = stored[SETTINGS_KEY] as { odooOrigin?: unknown } | undefined;
    odooOrigin = typeof settings?.odooOrigin === 'string' ? settings.odooOrigin : null;
    site =
      parseTaskSites(stored[TASK_SITES_KEY]).find((item) => item.origin === location.origin) ??
      null;
  }

  /** Task shown in the page, if any (dialogs are ignored). Missing fields stay empty. */
  function detect(): DetectedTask | null {
    if (location.origin === odooOrigin) return readOdooTask(document, location.href, site);
    return site ? readSiteTask(document, location.href, site) : null;
  }

  function report(force = false) {
    if (!alive) return;
    const task = detect();
    const signature = JSON.stringify(task);
    if (signature === last && !force) return;
    last = signature;
    try {
      void chrome.runtime.sendMessage({ channel: 'task-detect', task }).catch(() => undefined);
    } catch {
      alive = false;
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(report, 300);
  }

  // Injected again after the user picks the fields: reload them and report at once.
  globalThis.__chambappDetect = () => void load().then(() => report(true));

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[SETTINGS_KEY] || changes[TASK_SITES_KEY]))
      void load().then(() => report(true));
  });
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  window.addEventListener('popstate', schedule);
  window.addEventListener('hashchange', schedule);
  let href = location.href;
  setInterval(() => {
    if (location.href !== href) {
      href = location.href;
      schedule();
    }
  }, 1000);
  void load().then(() => report());
}
