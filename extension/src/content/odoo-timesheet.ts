// Injected into the Odoo task tab opened by the worker. Creates one timesheet line by
// driving Odoo's own form (no API), and counts matching lines for the verification.
// Based on the sequence of the reference extension (tools/ext-smoke/reference-extension), with a write boundary acknowledged by the
// worker, explicit error detection and a count across every page of the list.
import { ATTEMPT_PORT_PREFIX, formatOdooDate } from '../shared/automation';
import { parseOdooTaskUrl } from '../shared/odooTask';
import type {
  AttemptConfig,
  DateFormat,
  OdooPageApi,
  ScriptMessage,
  WorkerMessage,
} from '../shared/automation';

class Stop extends Error {}

type Session = {
  config: AttemptConfig;
  port: chrome.runtime.Port;
  cancelled: boolean;
  /** The task form has rendered once; from then on it must stay. */
  formSeen: boolean;
};

let active: Session | null = null;

/** Odoo can take a while to render the task in a freshly opened window. */
const FORM_TIMEOUT_MS = 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const normalize = (value: string | null | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
const lower = (value: string | null | undefined) => normalize(value).toLocaleLowerCase('es');

function visible(element: Element | null | undefined): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (
      node.hidden ||
      node.getAttribute('aria-hidden') === 'true' ||
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      Number(style.opacity) === 0
    )
      return false;
  }
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

/** Throws when the attempt must stop: cancelled, past its deadline or off the configured Odoo. */
function check() {
  if (!active) throw new Stop('El intento ya no está activo.');
  if (active.cancelled) throw new Stop('Envío cancelado.');
  if (Date.now() > active.config.deadline) throw new Stop('Se agotó el tiempo del envío.');
  if (location.origin !== active.config.origin) throw new Stop('La pestaña salió de Odoo.');
  if (!onTaskUrl(active.config.recordId) || (active.formSeen && !taskFormReady()))
    throw new Stop('La pestaña ya no muestra la tarea de Odoo.');
}

/**
 * Polls `find` until it returns something. During an attempt every step also runs
 * `check()`; outside one, `deadline` (epoch ms) bounds the whole operation.
 */
async function waitFor<T>(
  label: string,
  find: () => T | null | undefined | false,
  timeout = 30_000,
  deadline = Infinity,
) {
  const started = Date.now();
  for (;;) {
    if (active) check();
    if (Date.now() > deadline) throw new Stop('Se agotó el tiempo de la comprobación.');
    const found = find();
    if (found) return found;
    if (Date.now() - started > timeout) throw new Error(`No aparece en Odoo: ${label}.`);
    await sleep(200);
  }
}

/** The address is that project.task (the form may still be loading). */
function onTaskUrl(recordId: number) {
  return parseOdooTaskUrl(location.href, { assumeTask: true })?.recordId === recordId;
}

/** The main task form has rendered (some Odoo versions name the field display_project_id). */
function taskFormReady() {
  return [
    ...document.querySelectorAll(
      '.o_form_view [name="project_id"], .o_form_view [name="display_project_id"], .o_form_view #display_project_id',
    ),
  ].some((element) => !element.closest('.modal'));
}

/** The tab shows that project.task (address and the main form). */
function onRecord(recordId: number) {
  return onTaskUrl(recordId) && taskFormReady();
}

function click(element: HTMLElement) {
  const target = element.matches('li')
    ? (element.querySelector<HTMLElement>('a,button') ?? element)
    : element;
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  target.click();
}

function setValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const prototype =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  input.focus();
  if (setter) setter.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function byText(scope: ParentNode, texts: string[], selector = 'a,button,[role="button"]') {
  return [...scope.querySelectorAll<HTMLElement>(selector)].find(
    (element) => texts.includes(lower(element.textContent)) && visible(element),
  );
}

// ---------------------------------------------------------------- Odoo pieces

function timesheetTab() {
  const isTab = (element: Element) =>
    ['partes de horas', 'hojas de horas', 'timesheets'].includes(lower(element.textContent)) &&
    visible(element);
  // Only the form's notebook tab, never the menu entry with the same text.
  return [
    ...document.querySelectorAll<HTMLElement>(
      '.o_notebook_headers [role="tab"], .o_notebook_headers a',
    ),
  ].find(isTab);
}

function timesheetList(): HTMLElement | null {
  const field = document.querySelector<HTMLElement>(
    '.o_form_view:not(.modal .o_form_view) .o_field_widget[name="timesheet_ids"], .o_form_view:not(.modal .o_form_view) div[name="timesheet_ids"]',
  );
  if (visible(field)) return field;
  const pane = document.querySelector<HTMLElement>(
    '.o_notebook .tab-pane.active .o_field_x2many_list',
  );
  return visible(pane) ? pane : null;
}

async function openTimesheets(deadline = Infinity) {
  const tab = timesheetTab();
  if (tab && !tab.classList.contains('active')) click(tab);
  return waitFor('la lista «Partes de horas» de la tarea', timesheetList, 20_000, deadline);
}

/** The label Odoo shows next to a field (falls back to its technical name). */
function fieldLabel(field: Element) {
  const scope = field.closest('.modal, .o_form_view') ?? document;
  const control = field.querySelector('input:not([type="hidden"]), select, textarea');
  const id = control?.id || field.getAttribute('name');
  const label = id ? scope.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
  return (
    normalize(label?.textContent).replace(/\?$/, '').trim() || field.getAttribute('name') || ''
  );
}

function errors(): string | null {
  for (const field of document.querySelectorAll('.o_form_view .o_field_invalid'))
    if (visible(field)) return `Odoo marca como no válido el campo «${fieldLabel(field)}».`;
  const selectors = [
    '.o_error_dialog',
    '.modal .o_dialog_warning',
    '.o_notification.border-danger',
    '.o_notification .text-bg-danger',
    '.o_notification_manager .bg-danger',
    '.o_notification.o_notification_danger',
    '.o_form_view .o_invalid',
  ];
  for (const selector of selectors)
    for (const element of document.querySelectorAll(selector))
      if (visible(element))
        return normalize(element.textContent).slice(0, 300) || 'Odoo mostró un error.';
  return null;
}

function mainSaveButton() {
  return [...document.querySelectorAll<HTMLElement>('.o_form_button_save')].find(
    (button) => !button.closest('.modal') && visible(button),
  );
}

function enabled(button: HTMLElement) {
  return (
    !(button as HTMLButtonElement).disabled &&
    button.getAttribute('aria-disabled') !== 'true' &&
    !button.classList.contains('disabled')
  );
}

/** Quiet time after a save click (no click, no Odoo request running) before clicking again. */
const SAVE_RETRY_MS = 6_000;
/** Total save clicks on one button (the first one included). */
const SAVE_MAX_CLICKS = 5;
/** A slow Odoo (AI proposals, busy server) can take minutes to store the line. */
const SAVE_TIMEOUT_MS = 180_000;

/** Odoo is talking to its server or has blocked the page (a save may be in flight). */
function odooBusy() {
  return [...document.querySelectorAll('.o_loading_indicator, .o_blockUI, body.loading')].some(
    (element) => element === document.body || visible(element),
  );
}

/**
 * Clicks a save button and, on `retry()`, again when the previous click seems
 * ignored: after SAVE_RETRY_MS without clicks or Odoo requests, at most
 * SAVE_MAX_CLICKS in total, and only if `ready()` still returns an enabled button.
 */
function retryingClicker(ready: () => HTMLElement | null | undefined) {
  let clicks = 0;
  let last = 0;
  const press = (button: HTMLElement) => {
    clicks += 1;
    last = Date.now();
    click(button);
  };
  return {
    click: press,
    retry() {
      if (clicks >= SAVE_MAX_CLICKS) return;
      if (clicks && odooBusy()) {
        // A save in flight: the quiet time starts again once Odoo is idle.
        last = Date.now();
        return;
      }
      if (Date.now() - last < (clicks ? SAVE_RETRY_MS : 0)) return;
      const button = ready();
      if (button) press(button);
    },
    count: () => clicks,
  };
}

function dialog() {
  return [...document.querySelectorAll<HTMLElement>('.modal')].find(
    (modal) => visible(modal) && modal.querySelector('.o_form_view'),
  );
}

function dialogSaveButton(modal: HTMLElement) {
  return (
    modal.querySelector<HTMLElement>('.modal-footer .o_form_button_save') ??
    byText(modal, ['guardar y cerrar', 'save & close', 'guardar', 'save'], 'button')
  );
}

function input(scope: ParentNode, name: string) {
  return (
    scope.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[name="${name}"] input, [name="${name}"] textarea, #${name}, input[id^="${name}_"], textarea[id^="${name}_"]`,
    ) ?? null
  );
}

// ---------------------------------------------------------------- filling the line

/** Odoo has finished its requests (onchanges can be slow) and stayed idle for a moment. */
async function settle(timeout = 90_000) {
  let idleSince = 0;
  await waitFor(
    'que Odoo termine de procesar la línea',
    () => {
      if (odooBusy()) {
        idleSince = 0;
        return false;
      }
      idleSince ||= Date.now();
      return Date.now() - idleSince >= 400;
    },
    timeout,
  );
}

function sameValue(name: string, actual: string, expected: string) {
  if (name === 'unit_amount') return minutes(normalize(actual)) === minutes(normalize(expected));
  return normalize(actual) === normalize(expected);
}

/**
 * Types a value the way a person would and checks Odoo kept it. Odoo re-renders the
 * line while its onchanges run (some, like an AI proposal, take seconds) and can
 * replace the input or put back an older value, so the field is looked up again after
 * Odoo settles and typed again if needed.
 */
async function fill(scope: ParentNode, name: string, value: string) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const field = await waitFor(`el campo ${name} de la línea`, () => input(scope, name), 20_000);
    setValue(field, value);
    // Leaving the field commits it (float_time and dates are parsed on change/blur).
    field.dispatchEvent(new FocusEvent('blur'));
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    field.blur();
    await sleep(150);
    await settle();
    const current = input(scope, name);
    if (current && sameValue(name, current.value, value)) return;
  }
  throw new Error(`Odoo no aceptó el valor del campo ${name}.`);
}

/** The line's own fields that Odoo requires and are still empty (labels). */
function emptyRequired(scope: ParentNode) {
  const skip =
    '.o_readonly_modifier, .o_field_boolean, .o_field_html, .o_field_many2many_tags, .o_field_many2many_binary';
  const missing: string[] = [];
  for (const field of scope.querySelectorAll<HTMLElement>('.o_field_widget.o_required_modifier')) {
    if (field.matches(skip) || !visible(field)) continue;
    const select = field.querySelector('select');
    const control = field.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      'input:not([type="hidden"]):not([type="checkbox"]), textarea',
    );
    const empty = select
      ? !select.value || select.value === 'false'
      : control
        ? !normalize(control.value)
        : false;
    if (empty) missing.push(fieldLabel(field));
  }
  return missing;
}

/**
 * Some Odoo instances add their own required choice to the line, such as which text
 * goes to the client: the AI proposal or the user's own description. Chambapp sends
 * the user's description, so it picks that one when the choice is still empty.
 */
async function chooseOwnText(scope: ParentNode) {
  for (const select of scope.querySelectorAll<HTMLSelectElement>(
    '.o_required_modifier select, select[id^="respuesta_seleccionada"]',
  )) {
    if (!visible(select) || (select.value && select.value !== 'false')) continue;
    const option = [...select.options].find((item) =>
      /usuario|user/i.test(`${item.value} ${item.textContent}`),
    );
    if (!option) continue;
    select.focus();
    select.value = option.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
    select.blur();
    await sleep(150);
    await settle();
  }
}

// ---------------------------------------------------------------- counting

function minutes(text: string): number | null {
  const clock = /^(\d+):([0-5]\d)$/.exec(text.trim());
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const decimal = /^(\d+(?:[.,]\d+)?)$/.exec(text.trim());
  return decimal ? Math.round(Number(decimal[1]!.replace(',', '.')) * 60) : null;
}

/**
 * Exact match of the three cells. Dates are compared in the single format set
 * in the extension (the one typed), so a swapped day and month never counts.
 * Rows without those cells cannot be verified.
 */
function rowMatches(row: HTMLElement, date: string, descripcion: string, horas: string) {
  const cell = (name: string) => row.querySelector(`td[name="${name}"]`);
  const dateCell = cell('date');
  const name = cell('name');
  const amount = cell('unit_amount');
  if (!dateCell || !name || !amount) throw new Error('unverifiable');
  return (
    normalize(dateCell.textContent) === date &&
    normalize(name.textContent) === normalize(descripcion) &&
    minutes(normalize(amount.textContent)) === minutes(horas)
  );
}

function countPage(list: HTMLElement, date: string, descripcion: string, horas: string) {
  return [...list.querySelectorAll<HTMLElement>('.o_data_row')].filter((row) =>
    rowMatches(row, date, descripcion, horas),
  ).length;
}

function pagerState(list: HTMLElement) {
  const pager = list.querySelector<HTMLElement>('.o_pager');
  if (!pager || !visible(pager)) return null;
  const value = normalize(pager.querySelector('.o_pager_value')?.textContent);
  const total = Number(normalize(pager.querySelector('.o_pager_limit')?.textContent));
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(value) ?? /^(\d+)$/.exec(value);
  if (!range || !Number.isSafeInteger(total)) return undefined;
  const start = Number(range[1]);
  const end = Number(range[2] ?? range[1]);
  return { value, start, end, total, next: pager.querySelector<HTMLElement>('.o_pager_next') };
}

/**
 * Matching lines across every page of the list. Odoo's pager wraps around, so
 * the number of pages comes from its total, not from a disabled button.
 * Returns null when the pages cannot all be read.
 */
async function countAll(
  list: HTMLElement,
  date: string,
  descripcion: string,
  horas: string,
  deadline = Infinity,
) {
  let state = pagerState(list);
  if (state === undefined) return null;
  if (state === null) {
    try {
      return countPage(list, date, descripcion, horas);
    } catch {
      return null;
    }
  }
  const size = state.end - state.start + 1;
  if (size <= 0) return null;
  const pages = Math.ceil(state.total / size);
  if (pages > 200) return null;
  if (pages <= 1 && state.start === 1) return countPage(list, date, descripcion, horas);
  const turn = async () => {
    const before = state!.value;
    if (!state!.next) throw new Error('pager');
    click(state!.next);
    await waitFor(
      'la página siguiente de partes',
      () => {
        const next = pagerState(list);
        return next && next.value !== before ? next : null;
      },
      15_000,
      deadline,
    );
    await sleep(150);
    state = pagerState(list);
    if (!state) throw new Error('pager');
  };
  try {
    for (let guard = 0; state.start !== 1 && guard <= pages; guard += 1) await turn();
    if (state.start !== 1) return null;
    let total = 0;
    for (let page = 0; page < pages; page += 1) {
      if (Date.now() > deadline) return null;
      total += countPage(list, date, descripcion, horas);
      await turn();
    }
    return state.start === 1 ? total : null;
  } catch (cause) {
    if (cause instanceof Stop) throw cause;
    return null;
  }
}

// ---------------------------------------------------------------- attempt

function post(message: ScriptMessage) {
  active?.port.postMessage(message);
}

let ackResolver: (() => void) | null = null;

/** Waits until the worker has persisted "may have written". No ack, no click. */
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

async function run(session: Session) {
  const config = session.config;
  const heartbeat = setInterval(
    () => post({ type: 'heartbeat', attemptId: config.attemptId }),
    10_000,
  );
  try {
    // The window may still be loading Odoo: wait for the task form before anything else.
    try {
      await waitFor('el formulario de la tarea', taskFormReady, FORM_TIMEOUT_MS);
    } catch (cause) {
      if (cause instanceof Stop) throw cause;
      throw new Error(
        'Odoo no mostró la tarea en 60 s. Comprueba que has iniciado sesión en Odoo y vuelve a intentarlo.',
        { cause },
      );
    }
    session.formSeen = true;
    post({ type: 'phase', attemptId: config.attemptId, phase: 'counting' });
    const list = await openTimesheets();
    const date = formatOdooDate(config.fecha, config.dateFormat);
    const before = await countAll(list, date, config.descripcion, config.horasFormato);
    if (before === null)
      throw new Error('No se pudieron leer todas las páginas de partes de la tarea.');
    post({ type: 'counted', attemptId: config.attemptId, count: before });

    post({ type: 'phase', attemptId: config.attemptId, phase: 'filling' });
    const add = await waitFor('«Añadir una línea» en Partes de horas', () => {
      const current = timesheetList();
      if (!current) return null;
      return (
        current.querySelector<HTMLElement>('.o_field_x2many_list_row_add a') ??
        byText(current, ['añadir una línea', 'add a line'])
      );
    });
    click(add);
    const form = await waitFor('el formulario de la nueva línea', () => {
      const modal = dialog();
      if (modal && input(modal, 'unit_amount')) return { scope: modal as ParentNode, modal };
      const row = document.querySelector<HTMLElement>('.o_selected_row');
      if (row && visible(row) && input(row, 'unit_amount'))
        return { scope: row as ParentNode, modal: null };
      return null;
    });
    // The description first: its onchange is the slow one in some Odoo instances (it
    // builds an AI proposal) and may redraw the rest of the line when it finishes.
    const values: [string, string][] = [
      ['name', config.descripcion],
      ['date', date],
      ['unit_amount', config.horasFormato],
    ];
    await settle();
    for (const [name, value] of values) await fill(form.scope, name, value);
    // A late onchange may have put an older value back: check them all once more.
    await settle();
    for (const [name, value] of values) {
      const current = input(form.scope, name);
      if (!current || !sameValue(name, current.value, value)) await fill(form.scope, name, value);
    }
    await chooseOwnText(form.scope);
    // Nothing left focused in the line, so Odoo has committed every value before saving.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await settle();
    const problem = errors();
    if (problem) throw new Error(problem);
    const missing = emptyRequired(form.scope);
    if (missing.length)
      throw new Error(
        `Odoo pide rellenar ${missing.map((label) => `«${label}»`).join(', ')} en la línea y Chambapp no sabe qué poner. Imputa esta línea a mano en Odoo.`,
      );

    // ---- write boundary: from here on Odoo may have stored the line.
    if (form.modal) {
      // A click while Odoo is still busy is ignored: wait for it to be idle first.
      await settle();
      const save = await waitFor(
        'el botón «Guardar y cerrar»',
        () => {
          const button = dialogSaveButton(form.modal!);
          return button && enabled(button) && !odooBusy() ? button : null;
        },
        120_000,
      );
      await writeBoundary();
      // Odoo sometimes ignores a click that lands while it is still processing the
      // fields. Click again only while the dialog is still open, shows no error and
      // its button is enabled (Odoo disables it while a save is in flight), so a
      // save in progress is never doubled. The final count still has to find
      // exactly one new line.
      const dialogClicks = retryingClicker(() => {
        const button = dialogSaveButton(form.modal!);
        return button && enabled(button) ? button : null;
      });
      dialogClicks.click(save);
      await waitFor(
        'el cierre del formulario de la línea',
        () => {
          const shown = errors();
          if (shown) throw new Error(shown);
          if (!visible(form.modal) || !form.modal!.isConnected) return true;
          dialogClicks.retry();
          return false;
        },
        SAVE_TIMEOUT_MS,
      );
      await settle();
    } else {
      await writeBoundary();
    }
    // The main "save" may not be ready yet right after the line closes: instead of
    // clicking once (and waiting in vain if it was ignored), keep clicking it while
    // the form is dirty and the button is enabled, a few times at most.
    const formClicks = retryingClicker(() => {
      const button = mainSaveButton();
      return button && enabled(button) ? button : null;
    });
    // Saved when no error shows and the form stops offering "save" for a moment.
    let cleanSince = 0;
    await waitFor(
      'la confirmación del guardado de la tarea',
      () => {
        const shown = errors();
        if (shown) throw new Error(shown);
        const pending = mainSaveButton();
        const dirty = !!pending && enabled(pending);
        const indicatorDirty = !!document.querySelector('.o_form_status_indicator .o_form_dirty');
        if (dirty || indicatorDirty) {
          cleanSince = 0;
          formClicks.retry();
          return false;
        }
        if (odooBusy()) {
          cleanSince = 0;
          return false;
        }
        cleanSince ||= Date.now();
        return Date.now() - cleanSince >= 800;
      },
      SAVE_TIMEOUT_MS,
    );
    if (formClicks.count() > 1)
      console.info(`[Chambapp] Guardar la tarea en Odoo necesitó ${formClicks.count()} clics.`);
    post({ type: 'form-saved', attemptId: config.attemptId });
  } catch (cause) {
    post({
      type: 'failed',
      attemptId: config.attemptId,
      error: cause instanceof Error ? cause.message : String(cause),
    });
  } finally {
    clearInterval(heartbeat);
    // Free the page for the next attempt. The worker closes the port once it has settled.
    if (active === session) active = null;
  }
}

const api: OdooPageApi = {
  start(config) {
    if (active) return false;
    // Only the address: the form may still be rendering, run() waits for it.
    if (location.origin !== config.origin || !onTaskUrl(config.recordId)) return false;
    const port = chrome.runtime.connect({ name: `${ATTEMPT_PORT_PREFIX}${config.attemptId}` });
    const session: Session = { config, port, cancelled: false, formSeen: false };
    active = session;
    // Bound to this attempt: an older port can never touch a newer attempt.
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
  async ready(recordId, timeoutMs) {
    try {
      const timeout = Math.min(Math.max(0, timeoutMs), FORM_TIMEOUT_MS);
      await waitFor('la ficha de la tarea', () => onRecord(recordId), timeout);
      return true;
    } catch {
      return false;
    }
  },
  async count(recordId, fecha, format: DateFormat, descripcion, horas, deadline) {
    try {
      // Counting another task's lines would prove nothing about this one.
      await waitFor('la ficha de la tarea', () => onRecord(recordId), FORM_TIMEOUT_MS, deadline);
      const list = await openTimesheets(deadline);
      if (!onRecord(recordId)) return null;
      // Let the reloaded list settle before reading it.
      await sleep(500);
      if (Date.now() > deadline) return null;
      return await countAll(list, formatOdooDate(fecha, format), descripcion, horas, deadline);
    } catch {
      return null;
    }
  },
};

globalThis.__chambappOdoo ??= api;
