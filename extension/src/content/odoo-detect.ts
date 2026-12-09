// Registered only for the configured Odoo origin. Tells the worker when the tab shows a task form.
import { readOdooTask } from '../shared/odooForm';
import type { DetectedTask } from '../shared/odooTask';

/** Task shown in the main form, if any (dialogs are ignored). Missing fields stay empty. */
function detect(): DetectedTask | null {
  return readOdooTask(document, location.href);
}

let last = '';
let alive = true;

function report() {
  if (!alive) return;
  const task = detect();
  const signature = JSON.stringify(task);
  if (signature === last) return;
  last = signature;
  try {
    void chrome.runtime.sendMessage({ channel: 'odoo-detect', task }).catch(() => undefined);
  } catch {
    alive = false;
  }
}

let timer: ReturnType<typeof setTimeout> | undefined;
function schedule() {
  clearTimeout(timer);
  timer = setTimeout(report, 300);
}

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
report();
