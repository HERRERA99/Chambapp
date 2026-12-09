// Injected by the worker when the user chooses "Enseñar a Chambapp a leer esta página".
// A guided overlay: for each value of a task (name, project, code, hours, description)
// the user clicks it on the page, sees what Chambapp will read and accepts. Nothing to type
// but, at the end, the app's name. All of it lives in a closed shadow root: the page's
// styles and scripts cannot change it, and its texts are set with textContent only.
import { labelFor, readPick, selectorFor, valueOf } from '../shared/fieldReader';
import { formatFloatTime, parseFloatTime } from '../shared/odooTask';
import { FIELD_KEYS, FIELD_LABELS } from '../shared/taskSites';
import type { FieldKey, FieldPick } from '../shared/taskSites';
import type { PickerConfig, PickerResult } from '../shared/picker';
import type { PopupResponse } from '../shared/messages';

const HINTS: Record<FieldKey, string> = {
  title: 'Suele ser el texto más grande, arriba del todo.',
  project: 'El proyecto o cliente al que pertenece la tarea.',
  code: 'Un número o código como T1234 o ABC-12. Si no hay, sáltalo.',
  hours: 'Las horas previstas o estimadas, por ejemplo 2:30 o 4 h.',
  description: 'El texto que explica la tarea. Haz clic en cualquier parte de él.',
};

/** The field with its article, for sentences: "Haz clic en el proyecto". */
const NAMED: Record<FieldKey, string> = {
  title: 'el nombre de la tarea',
  project: 'el proyecto',
  code: 'el código o ID',
  hours: 'las horas planificadas',
  description: 'la descripción',
};
const QUESTION: Record<FieldKey, string> = {
  title: '¿Es este el nombre de la tarea?',
  project: '¿Es este el proyecto?',
  code: '¿Es este el código?',
  hours: '¿Son estas las horas?',
  description: '¿Es esta la descripción?',
};

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; font-family: 'Geist', system-ui, -apple-system, 'Segoe UI', sans-serif; }
.box { position: fixed; pointer-events: none; z-index: 2147483646; border: 2px solid #ff2e56;
  background: rgba(255, 46, 86, .12); border-radius: 4px; transition: all .08s ease-out; display: none; }
.box.locked { border-color: #88cbb2; background: rgba(136, 203, 178, .16); }
.tag { position: absolute; left: -2px; top: -24px; background: #ff2e56; color: #fff; font-size: 12px;
  font-weight: 600; padding: 3px 8px; border-radius: 4px 4px 4px 0; white-space: nowrap; }
.box.locked .tag { background: #2f7d62; }
.panel { position: fixed; left: 50%; transform: translateX(-50%); bottom: 20px; z-index: 2147483647;
  width: min(440px, calc(100vw - 24px)); background: #1b1b1e; color: #e4e1e6; border: 1px solid #353038;
  border-radius: 12px; box-shadow: 0 18px 50px rgba(0,0,0,.45); padding: 16px 18px; font-size: 14px; line-height: 1.45; }
.panel.top { bottom: auto; top: 20px; }
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.logo { width: 22px; height: 22px; border-radius: 6px; background: #cc003c; color: #fff; display: grid;
  place-items: center; font-weight: 700; font-size: 13px; }
.brand { font-weight: 600; }
.step { margin-left: auto; color: #a9a4ad; font-size: 12px; }
.move { background: none; border: 0; color: #a9a4ad; cursor: pointer; font-size: 16px; padding: 0 2px; }
.bar { height: 4px; background: #252529; border-radius: 4px; overflow: hidden; margin-bottom: 12px; }
.bar > span { display: block; height: 100%; background: #ff2e56; transition: width .2s; }
h2 { font-size: 17px; margin: 0 0 4px; font-weight: 600; color: #fff; }
h2 em { font-style: normal; color: #ffb3b6; }
p { margin: 0 0 10px; color: #c9c5cc; }
.quote { background: #0e0e11; border: 1px solid #353038; border-radius: 8px; padding: 8px 10px; margin: 0 0 12px;
  max-height: 120px; overflow: auto; white-space: pre-wrap; color: #fff; word-break: break-word; }
.warn { color: #ffcf8a; }
.ok { color: #88cbb2; }
.row { display: flex; flex-wrap: wrap; gap: 8px; }
button.b { border: 1px solid #353038; background: #252529; color: #e4e1e6; border-radius: 8px; padding: 8px 12px;
  font-size: 13px; font-weight: 500; cursor: pointer; }
button.b:hover { border-color: #6b6470; }
button.b:focus-visible { outline: 2px solid #ffb3b6; outline-offset: 2px; }
button.primary { background: #cc003c; border-color: #cc003c; color: #fff; }
button.primary:hover { background: #e0084a; }
button.ghost { background: none; border-color: transparent; color: #a9a4ad; }
ul { list-style: none; padding: 0; margin: 0 0 12px; display: grid; gap: 6px; }
li { display: flex; gap: 8px; align-items: baseline; }
li b { min-width: 130px; font-weight: 500; color: #a9a4ad; }
li span { color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
label { display: block; font-size: 12px; color: #a9a4ad; margin-bottom: 4px; }
input { width: 100%; background: #0e0e11; color: #fff; border: 1px solid #353038; border-radius: 8px; padding: 8px 10px;
  font-size: 14px; margin-bottom: 12px; }
input:focus { outline: 2px solid #ff2e56; border-color: transparent; }
.pulse { display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #ff2e56; margin-right: 6px;
  animation: pulse 1.2s infinite; }
@keyframes pulse { 0%,100% { opacity: 1 } 50% { opacity: .25 } }
`;

type Step =
  | { kind: 'intro' }
  | { kind: 'pick'; index: number; chosen: Element | null; history: Element[] }
  | { kind: 'name' }
  | { kind: 'done'; message: string; failed: boolean };

function open(config: PickerConfig) {
  const host = document.createElement('chambapp-field-picker');
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = CSS;
  const box = document.createElement('div');
  box.className = 'box';
  const tag = document.createElement('div');
  tag.className = 'tag';
  box.append(tag);
  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Chambapp: elegir los datos de la tarea');
  root.append(style, box, panel);
  document.documentElement.append(host);

  const fields: Partial<Record<FieldKey, FieldPick>> = { ...config.fields };
  let name = config.name;
  let step: Step = { kind: 'intro' };
  let hovered: Element | null = null;
  let saving = false;

  const own = (event: Event) => event.composedPath().includes(host);
  const picking = () => step.kind === 'pick' && !step.chosen;

  // ------------------------------------------------------------ small DOM helpers
  function el<K extends keyof HTMLElementTagNameMap>(
    name: K,
    attrs: { className?: string; text?: string } = {},
    ...children: (Node | string)[]
  ) {
    const node = document.createElement(name);
    if (attrs.className) node.className = attrs.className;
    if (attrs.text !== undefined) node.textContent = attrs.text;
    node.append(...children);
    return node;
  }
  function button(text: string, onClick: () => void, variant = '') {
    const node = el('button', { className: `b ${variant}`.trim(), text });
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  function show(element: Element | null, locked: boolean, label: string) {
    if (!element) {
      box.style.display = 'none';
      return;
    }
    const rect = element.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = `${rect.left - 3}px`;
    box.style.top = `${rect.top - 3}px`;
    box.style.width = `${rect.width + 6}px`;
    box.style.height = `${rect.height + 6}px`;
    box.classList.toggle('locked', locked);
    tag.textContent = label;
    tag.style.top = rect.top < 30 ? `${rect.height + 6}px` : '-24px';
  }

  function close() {
    window.removeEventListener('mousemove', onMove, true);
    for (const type of BLOCKED) window.removeEventListener(type, block, true);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', reposition, true);
    window.removeEventListener('resize', reposition);
    host.remove();
    if (globalThis.__chambappPickerClose === close) globalThis.__chambappPickerClose = undefined;
  }

  /** Text Chambapp will keep for a field, shown before the user accepts it. */
  function preview(field: FieldKey, value: string): { text: string; note: string; bad: boolean } {
    if (!value)
      return {
        text: '',
        note: 'Aquí no hay texto. Prueba a hacer clic justo encima del dato.',
        bad: true,
      };
    if (field === 'hours') {
      const minutes = parseFloatTime(value);
      return minutes === null
        ? {
            text: value,
            note: 'No parecen horas (por ejemplo 2:30 o 4 h). Elige otro o sáltalo.',
            bad: true,
          }
        : { text: value, note: `Se guardará como ${formatFloatTime(minutes)} h.`, bad: false };
    }
    const short = value.length > 400 ? `${value.slice(0, 400)}…` : value;
    return { text: short, note: '', bad: false };
  }

  // ------------------------------------------------------------ rendering
  function header(stepText: string, progress: number) {
    const move = button('⇅', () => panel.classList.toggle('top'), 'move');
    move.className = 'move';
    move.title = 'Mover este cuadro arriba o abajo';
    move.setAttribute('aria-label', 'Mover este cuadro arriba o abajo');
    const bar = el('div', { className: 'bar' }, el('span'));
    (bar.firstChild as HTMLElement).style.width = `${Math.round(progress * 100)}%`;
    return [
      el(
        'div',
        { className: 'head' },
        el('span', { className: 'logo', text: 'C' }),
        el('span', { className: 'brand', text: 'Chambapp' }),
        el('span', { className: 'step', text: stepText }),
        move,
      ),
      bar,
    ];
  }

  function render() {
    panel.replaceChildren();
    if (step.kind === 'intro') {
      show(null, false, '');
      panel.append(
        ...header('Configurar', 0),
        el('h2', { text: 'Enséñale a Chambapp a leer esta página' }),
        el('p', {
          text: `Te iremos pidiendo que hagas clic en cada dato de la tarea: el nombre, el proyecto… Tú solo haces clic y aceptas. Tarda menos de un minuto.`,
        }),
        config.odoo
          ? el('p', {
              text: 'Esto es tu Odoo: Chambapp ya lo lee solo. Elige solo los datos que no detecte bien; el resto, sáltalo.',
            })
          : '',
        el(
          'div',
          { className: 'row' },
          button('Empezar', () => goTo(0), 'primary'),
          button('Ahora no', close, 'ghost'),
        ),
      );
      return;
    }
    if (step.kind === 'pick') {
      const current = step;
      const field = FIELD_KEYS[current.index]!;
      const label = FIELD_LABELS[field];
      const optional = field !== 'title' || config.odoo;
      panel.append(
        ...header(
          `Paso ${current.index + 1} de ${FIELD_KEYS.length}`,
          current.index / FIELD_KEYS.length,
        ),
      );
      if (!current.chosen) {
        const saved = fields[field];
        const savedValue = saved ? readPick(document, saved, field) : '';
        const title = el('h2', {}, el('span', { className: 'pulse' }), 'Haz clic en ');
        title.append(el('em', { text: NAMED[field] }));
        panel.append(title, el('p', { text: HINTS[field] }));
        if (savedValue) {
          panel.append(
            el('p', { className: 'ok', text: 'Ahora mismo Chambapp lee:' }),
            el('div', { className: 'quote', text: preview(field, savedValue).text }),
          );
        }
        const actions = el('div', { className: 'row' });
        if (savedValue) actions.append(button('Mantener este', () => next(), 'primary'));
        if (optional)
          actions.append(
            button(config.odoo ? 'Dejar lo automático' : 'No aparece en esta página', () => {
              delete fields[field];
              next();
            }),
          );
        if (current.index > 0)
          actions.append(button('Atrás', () => goTo(current.index - 1), 'ghost'));
        actions.append(button('Cancelar', close, 'ghost'));
        panel.append(actions);
        show(hovered, false, label);
        return;
      }
      const value = valueOf(current.chosen, field);
      const shown = preview(field, value);
      show(current.chosen, true, label);
      panel.append(el('h2', { text: QUESTION[field] }));
      if (shown.text) {
        panel.append(
          el('p', { text: 'Chambapp leerá:' }),
          el('div', { className: 'quote', text: shown.text }),
        );
      }
      if (shown.note)
        panel.append(el('p', { className: shown.bad ? 'warn' : 'ok', text: shown.note }));
      const actions = el('div', { className: 'row' });
      if (value && !shown.bad)
        actions.append(
          button(
            'Sí, es esto',
            () => {
              fields[field] = {
                selector: selectorFor(current.chosen!),
                label: labelFor(current.chosen!),
              };
              next();
            },
            'primary',
          ),
        );
      const parent = current.chosen.parentElement;
      if (parent && parent !== document.body && parent !== document.documentElement)
        actions.append(
          button('Coger más', () => {
            step = { ...current, chosen: parent, history: [...current.history, current.chosen!] };
            render();
          }),
        );
      if (current.history.length)
        actions.append(
          button('Coger menos', () => {
            step = {
              ...current,
              chosen: current.history.at(-1)!,
              history: current.history.slice(0, -1),
            };
            render();
          }),
        );
      actions.append(
        button(
          'Elegir otro',
          () => {
            step = { ...current, chosen: null, history: [] };
            render();
          },
          'ghost',
        ),
      );
      panel.append(actions);
      return;
    }
    if (step.kind === 'name') {
      show(null, false, '');
      panel.append(...header('Último paso', 1), el('h2', { text: '¿Cómo se llama esta app?' }));
      panel.append(
        el('p', { text: 'Es el nombre que verás en Chambapp, por ejemplo «Jira» u «Odoo».' }),
      );
      const input = el('input');
      input.id = 'chambapp-site-name';
      input.value = name;
      input.maxLength = 40;
      input.addEventListener('input', () => (name = input.value));
      const nameLabel = el('label', { text: 'Nombre de la app' });
      nameLabel.htmlFor = input.id;
      panel.append(nameLabel, input);
      const list = el('ul');
      for (const field of FIELD_KEYS) {
        const pick = fields[field];
        const value = pick ? readPick(document, pick, field) : '';
        list.append(
          el(
            'li',
            {},
            el('b', { text: FIELD_LABELS[field] }),
            el('span', {
              text: pick
                ? value.split('\n')[0] || '(sin texto ahora)'
                : config.odoo
                  ? 'Automático'
                  : '—',
            }),
          ),
        );
      }
      panel.append(list);
      const save = button('Guardar', () => void submit(), 'primary');
      panel.append(
        el(
          'div',
          { className: 'row' },
          save,
          button('Atrás', () => goTo(FIELD_KEYS.length - 1), 'ghost'),
          button('Cancelar', close, 'ghost'),
        ),
      );
      setTimeout(() => input.focus(), 0);
      return;
    }
    show(null, false, '');
    panel.append(
      ...header(step.failed ? 'No se ha guardado' : '¡Listo!', 1),
      el('h2', {
        text: step.failed ? 'No se ha podido guardar' : '¡Listo! Chambapp ya sabe leer esta página',
      }),
      el('p', { className: step.failed ? 'warn' : '', text: step.message }),
      el(
        'div',
        { className: 'row' },
        step.failed ? button('Volver', () => ((step = { kind: 'name' }), render()), 'primary') : '',
        button('Cerrar', close, step.failed ? 'ghost' : 'primary'),
      ),
    );
  }

  function goTo(index: number) {
    step = { kind: 'pick', index, chosen: null, history: [] };
    hovered = null;
    render();
  }
  function next() {
    if (step.kind !== 'pick') return;
    if (step.index + 1 < FIELD_KEYS.length) goTo(step.index + 1);
    else {
      step = { kind: 'name' };
      render();
    }
  }

  async function submit() {
    if (saving) return;
    if (!fields.title && !config.odoo) {
      goTo(0);
      return;
    }
    saving = true;
    const result: PickerResult = { name: name.trim(), fields };
    try {
      const response = (await chrome.runtime.sendMessage({ channel: 'picker-save', result })) as
        PopupResponse | undefined;
      if (!response) throw new Error('La extensión no ha respondido. Vuelve a intentarlo.');
      if (!response.ok) throw new Error(response.error);
      step = {
        kind: 'done',
        failed: false,
        message:
          'Cuando abras una tarea en esta web, el icono de Chambapp mostrará «+». Púlsalo para añadirla.',
      };
      setTimeout(close, 6000);
    } catch (cause) {
      step = {
        kind: 'done',
        failed: true,
        message: cause instanceof Error ? cause.message : 'Vuelve a intentarlo.',
      };
    } finally {
      saving = false;
      render();
    }
  }

  // ------------------------------------------------------------ page events
  const BLOCKED = [
    'mousedown',
    'mouseup',
    'pointerdown',
    'pointerup',
    'dblclick',
    'auxclick',
  ] as const;
  function block(event: Event) {
    if (!picking() || own(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function target(event: Event): Element | null {
    const first = event.composedPath()[0];
    return first instanceof Element ? first : null;
  }
  function onMove(event: MouseEvent) {
    if (!picking() || own(event)) return;
    const element = target(event);
    if (!element || element === hovered) return;
    hovered = element;
    const field = step.kind === 'pick' ? FIELD_KEYS[step.index]! : 'title';
    show(hovered, false, FIELD_LABELS[field]);
  }
  function onClick(event: MouseEvent) {
    if (!picking() || own(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const element = target(event);
    if (!element || step.kind !== 'pick') return;
    step = { ...step, chosen: element, history: [] };
    render();
  }
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (step.kind === 'pick' && step.chosen) {
      step = { ...step, chosen: null, history: [] };
      render();
    } else close();
  }
  function reposition() {
    if (step.kind !== 'pick') return;
    const field = FIELD_LABELS[FIELD_KEYS[step.index]!];
    show(step.chosen ?? hovered, !!step.chosen, field);
  }

  window.addEventListener('mousemove', onMove, true);
  for (const type of BLOCKED) window.addEventListener(type, block, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', reposition, true);
  window.addEventListener('resize', reposition);
  render();
  globalThis.__chambappPickerClose = close;
}

// Opening it again (from the popup) replaces the overlay already on the page.
globalThis.__chambappPicker = (config) => {
  globalThis.__chambappPickerClose?.();
  open(config);
};
