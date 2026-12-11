// Injected into the task tab opened by the worker for an app taught with a recipe
// (shared/imputeRecipe.ts): plays its steps back to log one timesheet line and counts
// the lines for the check after saving. Same port protocol and write boundary as
// content/odoo-timesheet.ts. Apps can be slow: every step waits for its element and
// for the page to stop changing (and for its loading indicators to go) before going on.
// Each element is found by its selector, text or label and, among namesakes, by the
// HTML fingerprint recorded with it (shared/elementFingerprint.ts).
import { ATTEMPT_PORT_PREFIX } from '../shared/automation';
import { findByFingerprint } from '../shared/elementFingerprintDom';
import type { ScriptMessage, WorkerMessage } from '../shared/automation';
import { countOccurrences, recipeValue, sameTyped } from '../shared/imputeRecipe';
import type { ImputeLine, ImputeStep, ImputeTarget } from '../shared/imputeRecipe';
import { taskPageKey } from '../shared/taskSites';
import type { ImputePageApi, RecipeAttemptConfig } from '../shared/imputeAttempt';

class Stop extends Error {}

type Session = { config: RecipeAttemptConfig; port: chrome.runtime.Port; cancelled: boolean };
let active: Session | null = null;

/** Longest wait for one element: some apps take that long to open a dialog. */
const STEP_TIMEOUT_MS = 90_000;
/** Slow apps (Odoo with AI proposals) can take minutes to store a line. */
const SAVE_TIMEOUT_MS = 180_000;
/** Quiet time (no click, app idle) after a save click before clicking again. */
const SAVE_RETRY_MS = 6_000;
const SAVE_MAX_CLICKS = 5;
/** Longest wait for the app to finish what it is doing before saving. */
const IDLE_TIMEOUT_MS = 120_000;
/** Same, between ordinary steps: an indicator that never goes must not stall every step. */
const STEP_IDLE_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const normalize = (value: string | null | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const fold = (value: string | null | undefined) =>
  normalize(value)
    .replace(/[:*?]+$/, '')
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

function visible(element: Element | null | undefined): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  const style = getComputedStyle(element);
  if (style.visibility === 'hidden' || style.display === 'none') return false;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

function enabled(element: HTMLElement) {
  return (
    !(element as HTMLButtonElement).disabled &&
    element.getAttribute('aria-disabled') !== 'true' &&
    !element.classList.contains('disabled') &&
    !element.closest('fieldset:disabled') &&
    getComputedStyle(element).pointerEvents !== 'none'
  );
}

/**
 * The app is talking to its server or has blocked the page: Odoo's loading indicator and
 * UI block, busy regions, common spinners. A click now may be ignored, or a save be in flight.
 */
const BUSY =
  '.o_loading_indicator, .o_blockUI, body.o_ui_blocked, body.loading, [aria-busy="true"], .o_loading, .spinner-border, [role="progressbar"]:not([aria-valuenow])';

function busy() {
  return [...document.querySelectorAll(BUSY)].some(
    (element) => element === document.body || visible(element),
  );
}

/** The app stayed idle (no indicator, no change) for `quietMs`; gives up after `maxMs`. */
async function idle(quietMs = 600, maxMs = IDLE_TIMEOUT_MS) {
  const started = Date.now();
  let idleSince = 0;
  while (Date.now() - started < maxMs) {
    if (active) check();
    if (busy()) idleSince = 0;
    else {
      idleSince ||= Date.now();
      if (Date.now() - idleSince >= quietMs) break;
    }
    await sleep(150);
  }
  await settle(quietMs, Math.max(1_000, maxMs - (Date.now() - started)));
}

function check() {
  if (!active) throw new Stop('El intento ya no está activo.');
  if (active.cancelled) throw new Stop('Envío cancelado.');
  if (Date.now() > active.config.deadline) throw new Stop('Se agotó el tiempo del envío.');
  if (location.origin !== active.config.origin) throw new Stop('La pestaña salió de la app.');
}

async function waitFor<T>(
  label: string,
  find: () => T | null | undefined | false,
  timeout = STEP_TIMEOUT_MS,
  deadline = Infinity,
) {
  const started = Date.now();
  for (;;) {
    if (active) check();
    if (Date.now() > deadline) throw new Stop('Se agotó el tiempo de la comprobación.');
    const found = find();
    if (found) return found;
    if (Date.now() - started > timeout) throw new Error(`No aparece en la página: ${label}.`);
    await sleep(200);
  }
}

/** The page stopped changing for `quietMs` (requests answered, dialogs drawn), or `maxMs` passed. */
async function settle(quietMs = 400, maxMs = 20_000) {
  let last = Date.now();
  const observer = new MutationObserver(() => (last = Date.now()));
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  const started = Date.now();
  try {
    while (Date.now() - last < quietMs && Date.now() - started < maxMs) {
      if (active) check();
      await sleep(100);
      // A loading indicator counts as the page still changing.
      if (busy()) last = Date.now();
    }
  } finally {
    observer.disconnect();
  }
}

const CONTROL = 'input:not([type="hidden"]), textarea, select, [contenteditable="true"]';
const CLICKABLE =
  'button, a, [role="button"], [role="tab"], [role="menuitem"], [role="option"], summary, label, li';

function isControl(element: Element) {
  return element.matches(CONTROL);
}

function controlIn(element: Element): HTMLElement | null {
  if (isControl(element)) return element as HTMLElement;
  return [...element.querySelectorAll<HTMLElement>(CONTROL)].find(visible) ?? null;
}

function byLabel(label: string): HTMLElement | null {
  const wanted = fold(label);
  for (const element of document.querySelectorAll<HTMLElement>('label, th, dt, span, div, p')) {
    if (element.children.length > 2 || fold(element.textContent) !== wanted || !visible(element))
      continue;
    const id = element.getAttribute('for');
    const target = id ? document.getElementById(id) : null;
    if (target && visible(target)) return target;
    // <label>Fecha <input></label>: the control is inside, not the next one along.
    const inside = controlIn(element);
    if (inside && visible(inside)) return inside;
    let current: Element | null = element;
    for (let depth = 0; current && depth < 4; depth += 1) {
      const next = current.nextElementSibling;
      const control = next ? controlIn(next) : null;
      if (control && visible(control)) return control;
      current = current.parentElement;
    }
  }
  return null;
}

/**
 * Finds a step's element: every candidate (selector, text, label, same tag) is scored
 * against what was recorded, so two buttons called «Guardar» are not mixed up; the label
 * search stays as a last resort for inputs.
 */
function find(target: ImputeTarget, wantsControl: boolean): HTMLElement | null {
  const found = findByFingerprint(target, wantsControl, {
    resolve: (element) => (wantsControl ? controlIn(element) : (element as HTMLElement)),
    candidates: wantsControl ? CONTROL : CLICKABLE,
  });
  if (found) return found;
  if (wantsControl && target.label) return byLabel(target.label);
  return null;
}

function click(element: HTMLElement) {
  element.scrollIntoView({ block: 'center', inline: 'center' });
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'])
    element.dispatchEvent(
      new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, {
        bubbles: true,
        cancelable: true,
      }),
    );
  element.click();
}

function readControl(element: HTMLElement) {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)
    return element.value;
  if (element instanceof HTMLSelectElement) return element.value;
  return element.innerText;
}

function type(element: HTMLElement, value: string) {
  element.focus();
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (setter) setter.call(element, value);
    else element.value = value;
  } else if (element.isContentEditable) {
    const selection = getSelection();
    const range = document.createRange();
    range.selectNodeContents(element);
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (!document.execCommand('insertText', false, value)) element.textContent = value;
  }
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
  element.dispatchEvent(new FocusEvent('blur'));
  element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  element.blur();
}

function where(step: ImputeStep) {
  return step.target.text || step.target.label || step.target.selector;
}

async function fill(step: Extract<ImputeStep, { kind: 'fill' }>, value: string, line: ImputeLine) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await idle(400, STEP_IDLE_MS);
    const element = await waitFor(`el campo «${where(step)}»`, () => find(step.target, true));
    type(element, value);
    await sleep(150);
    await idle(500, STEP_IDLE_MS);
    // Look it up again: the app may have redrawn the form while it processed the value.
    const current = find(step.target, true);
    if (current && sameTyped(step.value, value, readControl(current), line.minutos)) return;
  }
  throw new Error(`La app no aceptó el valor del campo «${where(step)}».`);
}

async function choose(step: Extract<ImputeStep, { kind: 'choose' }>) {
  const select = await waitFor(`la lista «${where(step)}»`, () => {
    const element = find(step.target, true);
    return element instanceof HTMLSelectElement ? element : null;
  });
  const option = [...select.options].find(
    (item) =>
      item.value === step.option || (step.optionText && fold(item.text) === fold(step.optionText)),
  );
  if (!option) throw new Error(`No aparece la opción «${step.optionText || step.option}».`);
  select.focus();
  select.value = option.value;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
  select.blur();
  await settle();
}

/** A visible error message, or a field the app marks as invalid. */
function shownError(): string | null {
  for (const element of document.querySelectorAll<HTMLElement>(
    '[role="alert"], [aria-live="assertive"], .o_notification.border-danger, .o_field_invalid',
  ))
    if (visible(element) && normalize(element.textContent))
      return normalize(element.textContent).slice(0, 300);
  const invalid = [...document.querySelectorAll<HTMLElement>('[aria-invalid="true"]')].find(
    visible,
  );
  return invalid
    ? `La app marca un campo como no válido («${normalize(invalid.getAttribute('aria-label')) || invalid.id || invalid.tagName.toLowerCase()}»).`
    : null;
}

function post(message: ScriptMessage) {
  active?.port.postMessage(message);
}

let ackResolver: (() => void) | null = null;

async function writeBoundary() {
  const config = active!.config;
  const acknowledged = await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), 5_000);
    ackResolver = () => {
      clearTimeout(timer);
      resolve(true);
    };
    post({ type: 'about-to-write', attemptId: config.attemptId });
  });
  ackResolver = null;
  if (!acknowledged) throw new Error('La extensión no confirmó el inicio del guardado.');
  check();
}

/**
 * Text of the page, hidden parts included: timesheet lines often sit in a tab that is
 * not the one shown (Jira's "Work log", Odoo's "Partes de horas"). Form values are not
 * text, so what is being typed never counts.
 */
function pageText() {
  if (!document.body) return '';
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TEXTAREA', 'OPTION']);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement && skip.has(node.parentElement.tagName)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.nodeValue ?? '');
  // Inline markup splits words into nodes: joined as they render.
  return parts.join('');
}

/** Odoo's own "save" of the record behind a dialog (the task), outside any dialog. */
function odooMainSave() {
  return [...document.querySelectorAll<HTMLElement>('.o_form_button_save')].find(
    (button) => !button.closest('.modal, .o_dialog') && visible(button),
  );
}

/**
 * Clicks `button` and, while `done()` is false, again when the click seems ignored: the
 * app idle for SAVE_RETRY_MS since the last click (a save in flight keeps it busy) and
 * `ready()` still offering an enabled button, SAVE_MAX_CLICKS at most.
 */
async function clickUntil(
  label: string,
  button: HTMLElement,
  ready: () => HTMLElement | null | undefined,
  done: () => boolean,
) {
  let clicks = 1;
  let last = Date.now();
  click(button);
  await waitFor(
    label,
    () => {
      const error = shownError();
      if (error) throw new Error(error);
      if (done()) return true;
      if (busy()) {
        // A save in flight: the quiet time starts again once the app is idle.
        last = Date.now();
        return false;
      }
      if (clicks < SAVE_MAX_CLICKS && Date.now() - last > SAVE_RETRY_MS) {
        const again = ready();
        if (again && enabled(again)) {
          clicks += 1;
          last = Date.now();
          click(again);
        }
      }
      return false;
    },
    SAVE_TIMEOUT_MS,
  );
  if (clicks > 1) console.info(`[Chambapp] ${label}: ${clicks} clics.`);
}

async function save(step: Extract<ImputeStep, { kind: 'save' }>, filled: HTMLElement[]) {
  // Slow apps keep processing the typed values (Odoo's onchanges, AI proposals): a click
  // now would be ignored. Wait until the app is idle and the button enabled.
  await idle(800);
  const since = Date.now();
  const button = await waitFor(
    `el botón «${where(step)}»`,
    () => {
      // An indicator that never goes away does not block the save forever.
      if (busy() && Date.now() - since < 60_000) return null;
      const element = find(step.target, false);
      return element && enabled(element) ? element : null;
    },
    IDLE_TIMEOUT_MS,
  );
  const dialog = button.closest<HTMLElement>(
    'dialog, [role="dialog"], [aria-modal="true"], .modal, .o_dialog',
  );
  await writeBoundary();
  // Saved when the form closes: its dialog, the save button or the typed fields are gone.
  await clickUntil(
    'el cierre del formulario tras guardar',
    button,
    () => find(step.target, false),
    () => {
      if (dialog && (!dialog.isConnected || !visible(dialog))) return true;
      if (!button.isConnected && !find(step.target, false)) return true;
      const open = filled.some((element) => visible(element));
      // Apps that keep the form on screen empty it once the line is stored.
      const emptied =
        filled.length > 0 && filled.every((element) => !normalize(readControl(element)));
      return !open || emptied || (!dialog && !visible(button) && !find(step.target, false));
    },
  );
  // Odoo: a line added from a dialog is only kept once the task itself is saved.
  if (document.querySelector('.o_web_client')) {
    await idle(800);
    let cleanSince = 0;
    const dirty = () => {
      const pending = odooMainSave();
      return (
        (!!pending && enabled(pending)) ||
        !!document.querySelector('.o_form_status_indicator .o_form_dirty')
      );
    };
    if (dirty()) {
      const pending = await waitFor('el botón «Guardar» de la tarea', () => {
        const element = odooMainSave();
        return element && enabled(element) && !busy() ? element : null;
      });
      await clickUntil('el guardado de la tarea en Odoo', pending, odooMainSave, () => {
        if (dirty() || busy()) {
          cleanSince = 0;
          return false;
        }
        cleanSince ||= Date.now();
        return Date.now() - cleanSince >= 800;
      });
    }
  }
}

async function run(session: Session) {
  const { config } = session;
  const heartbeat = setInterval(
    () => post({ type: 'heartbeat', attemptId: config.attemptId }),
    10_000,
  );
  try {
    await waitFor('la página de la tarea', () => document.readyState === 'complete', 60_000);
    await settle(800, 30_000);
    post({ type: 'phase', attemptId: config.attemptId, phase: 'counting' });
    post({
      type: 'counted',
      attemptId: config.attemptId,
      count: countOccurrences(pageText(), config.line.descripcion),
    });
    post({ type: 'phase', attemptId: config.attemptId, phase: 'filling' });
    const filled: HTMLElement[] = [];
    for (const step of config.recipe.steps) {
      check();
      if (step.kind === 'click') {
        await idle(500, STEP_IDLE_MS);
        const element = await waitFor(`«${where(step)}»`, () => {
          const found = find(step.target, false);
          return found && enabled(found) ? found : null;
        });
        click(element);
        await idle(500, STEP_IDLE_MS);
      } else if (step.kind === 'fill') {
        await fill(step, recipeValue(step.value, config.line, config.recipe), config.line);
        const element = find(step.target, true);
        if (element) filled.push(element);
      } else if (step.kind === 'choose') {
        await choose(step);
      } else {
        // Every typed value is checked once more: a late update may have reset one.
        for (const other of config.recipe.steps)
          if (other.kind === 'fill') {
            const value = recipeValue(other.value, config.line, config.recipe);
            const element = find(other.target, true);
            if (
              !element ||
              !sameTyped(other.value, value, readControl(element), config.line.minutos)
            )
              await fill(other, value, config.line);
          }
        const error = shownError();
        if (error) throw new Error(error);
        await save(
          step,
          config.recipe.steps.flatMap((other) =>
            other.kind === 'fill' ? (find(other.target, true) ?? []) : [],
          ),
        );
      }
    }
    post({ type: 'form-saved', attemptId: config.attemptId });
  } catch (cause) {
    post({
      type: 'failed',
      attemptId: config.attemptId,
      error: cause instanceof Error ? cause.message : String(cause),
    });
  } finally {
    clearInterval(heartbeat);
    if (active === session) active = null;
  }
}

const api: ImputePageApi = {
  start(config) {
    if (active) return false;
    if (
      location.origin !== config.origin ||
      taskPageKey(config.page, location.href) !== config.taskKey
    )
      return false;
    const port = chrome.runtime.connect({ name: `${ATTEMPT_PORT_PREFIX}${config.attemptId}` });
    const session: Session = { config, port, cancelled: false };
    active = session;
    port.onMessage.addListener((message: WorkerMessage) => {
      if (message?.attemptId !== config.attemptId) return;
      if (message.type === 'write-ack' && active === session) ackResolver?.();
      if (message.type === 'cancel') session.cancelled = true;
    });
    port.onDisconnect.addListener(() => {
      session.cancelled = true;
    });
    void run(session);
    return true;
  },
  cancel() {
    if (active) active.cancelled = true;
  },
  async count(taskKey, page, description, deadline) {
    try {
      await waitFor(
        'la página de la tarea',
        () => document.readyState === 'complete' && taskPageKey(page, location.href) === taskKey,
        60_000,
        deadline,
      );
      // Apps draw their lists after loading: wait until the page stays still.
      await settle(1_000, Math.max(0, Math.min(30_000, deadline - Date.now())));
      if (Date.now() > deadline) return null;
      return countOccurrences(pageText(), description);
    } catch {
      return null;
    }
  },
};

globalThis.__chambappImpute ??= api;
