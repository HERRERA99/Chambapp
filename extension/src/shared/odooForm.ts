// Reads the task shown in an Odoo form view. Odoo renders each field as a container with
// `name="<field>"` (class o_field_widget) and the editable control inside, often with an
// id like `planned_hours` or `planned_hours_0`. The same names repeat in one2many lists
// (timesheets), dialogs and the chatter, so fields are looked up only in the main form
// and outside those areas, from an explicit list per value.
import {
  cleanProjectName,
  normalizeOdooCode,
  parseFloatTime,
  parseOdooTaskUrl,
  splitTaskTitle,
} from './odooTask.ts';
import type { DetectedTask } from './odooTask.ts';
import { htmlToMarkdown } from './htmlToMarkdown.ts';
import { readPick } from './fieldReader.ts';
import { limitDescription, readPickedValues } from './siteTask.ts';
import type { FieldKey, TaskSite } from './taskSites.ts';

/** Areas of a form whose fields are not the task's own. */
const FOREIGN =
  '.modal, .o_dialog, .o_field_x2many, .o_field_one2many, .o_field_many2many, .o_list_renderer, .o_kanban_renderer, .o-mail-Chatter, .o_FormRenderer_chatterContainer, .oe_chatter, .o-mail-Form-chatter';

const TITLE_FIELDS = ['name'];
const PROJECT_FIELDS = ['display_project_id', 'project_id'];
const CODE_FIELDS = ['code', 'x_code', 'x_studio_code', 'task_code', 'x_codigo'];
// planned_hours up to Odoo 16, allocated_hours from 17.
const HOURS_FIELDS = ['planned_hours', 'allocated_hours'];
/** Fields only a task form has: one is enough when the URL does not name the model. */
const TASK_MARKERS = [
  ...PROJECT_FIELDS,
  ...HOURS_FIELDS,
  'timesheet_ids',
  'stage_id',
  'user_ids',
  'parent_id',
  'child_ids',
  'date_deadline',
];

const DESCRIPTION_FIELDS = ['description'];
// user_ids (several, Odoo 16+) or user_id (one, older versions).
const ASSIGNEE_FIELDS = ['user_ids', 'user_id'];
/** Texts some Odoo versions use for avatars: not a person's name. */
const GENERIC_NAMES = /^(user|usuario|avatar|utilisateur|usuari|me|yo)$/i;
/** Content of Odoo's html widget: the editor while editing, the rendered HTML otherwise. */
const HTML_CONTENT = '.odoo-editor-editable, .note-editable, .o_field_html_content, .o_readonly';

/** Odoo's description (html field) as Markdown, cut to what a task can keep. */
export function readDescription(form: Element): string {
  for (const name of DESCRIPTION_FIELDS) {
    for (const widget of ownElements(
      form,
      `.o_field_widget[name="${name}"], [name="${name}"]:not(button)`,
    )) {
      const content = widget.querySelector(HTML_CONTENT) ?? widget;
      const markdown = htmlToMarkdown(content);
      if (markdown) return limitDescription(markdown);
    }
  }
  return '';
}

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The form of the current action (not a dialog's). */
export function mainForm(root: ParentNode): Element | null {
  const forms = [...root.querySelectorAll('.o_action_manager .o_form_view, .o_form_view')];
  return forms.find((form) => !form.parentElement?.closest('.modal, .o_dialog')) ?? null;
}

function ownElements(form: Element, selector: string): Element[] {
  return [...form.querySelectorAll(selector)].filter((element) => {
    const foreign = element.closest(FOREIGN);
    return !foreign || !form.contains(foreign) || foreign === form;
  });
}

/** Text of a field widget: its input's value, or what it shows when read-only. */
function widgetText(element: Element): string {
  const tag = element.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA')
    return clean((element as HTMLInputElement | HTMLTextAreaElement).value);
  if (tag === 'SELECT') {
    const select = element as HTMLSelectElement;
    return clean(select.selectedOptions[0]?.textContent ?? select.value);
  }
  if (tag === 'BUTTON') return '';
  for (const control of element.querySelectorAll('input, textarea')) {
    const type = control.getAttribute('type');
    if (type && ['checkbox', 'radio', 'hidden', 'file', 'button'].includes(type)) continue;
    const value = clean((control as HTMLInputElement | HTMLTextAreaElement).value);
    if (value) return value;
  }
  const link = element.querySelector('a.o_form_uri, .o_form_uri, a span, a');
  const shown = clean(link?.textContent);
  if (shown) return shown;
  // Read-only widgets: their text, without the buttons Odoo puts next to it.
  const copy = element.cloneNode(true) as Element;
  for (const extra of copy.querySelectorAll('button, .o_field_translate, .o_dropdown_button'))
    extra.remove();
  return clean(copy.textContent);
}

/** First non-empty value among the fields, tried in order. */
export function readFormField(form: Element, names: readonly string[]): string {
  for (const name of names) {
    const candidates = [
      ...ownElements(form, `.o_field_widget[name="${name}"]`),
      ...ownElements(form, `[name="${name}"]:not(button)`),
      ...ownElements(form, `#${name}, [id="${name}_0"]`),
    ];
    for (const element of candidates) {
      const text = widgetText(element);
      if (text) return text;
    }
  }
  return '';
}

function hasField(form: Element, names: readonly string[]) {
  return names.some(
    (name) =>
      ownElements(form, `[name="${name}"]:not(button), #${name}, [id="${name}_0"]`).length > 0,
  );
}

function personName(text: string | null | undefined): string {
  const name = clean(text);
  return name && name.length <= 120 && !GENERIC_NAMES.test(name) ? name : '';
}

/** Name shown by one tag of a many2many widget (text, tooltip or avatar). */
function tagName(tag: Element): string {
  const text = tag.querySelector('.o_tag_badge_text, .o_badge_text');
  if (text) return personName(text.textContent);
  const copy = tag.cloneNode(true) as Element;
  for (const extra of copy.querySelectorAll('button, a.o_delete, .o_delete, .fa')) extra.remove();
  return (
    personName(copy.textContent) ||
    personName(tag.getAttribute('title')) ||
    personName(tag.getAttribute('data-tooltip')) ||
    personName(tag.querySelector('img')?.getAttribute('alt'))
  );
}

/**
 * Who the task is assigned to («Asignado a»): every user tag, in Odoo's order, or the
 * single user of older versions. [] when the form does not show the field.
 */
export function readAssignees(form: Element): string[] {
  for (const field of ASSIGNEE_FIELDS) {
    for (const widget of ownElements(form, `.o_field_widget[name="${field}"]`)) {
      const tags = [...widget.querySelectorAll('.o_tag, .badge, .o_m2m_avatar')];
      const names = tags.length
        ? tags.map(tagName)
        : field === 'user_id'
          ? [personName(widgetText(widget))]
          : [...widget.querySelectorAll('img[alt], [data-tooltip], [title]')].map(
              (element) =>
                personName(element.getAttribute('data-tooltip')) ||
                personName(element.getAttribute('title')) ||
                personName(element.getAttribute('alt')),
            );
      const unique = [...new Set(names.filter(Boolean))].slice(0, 20);
      if (unique.length) return unique;
    }
  }
  return [];
}

/** The signed-in Odoo user, from the user menu of the top bar (null when hidden). */
export function readCurrentUser(root: ParentNode): string | null {
  const menu = root.querySelector('.o_user_menu, .o_user_menu_systray');
  if (!menu) return null;
  const text = menu.querySelector('.oe_topbar_name, .o_user_name');
  return (
    personName(text?.textContent) ||
    personName(menu.querySelector('[data-tooltip]')?.getAttribute('data-tooltip')) ||
    personName(menu.querySelector('img[alt]')?.getAttribute('alt')) ||
    personName(menu.getAttribute('title')) ||
    null
  );
}

/** Name of the record in the breadcrumb (the title when the name field cannot be read). */
function breadcrumbTitle(root: ParentNode): string {
  const element = root.querySelector(
    '.o_breadcrumb .o_last_breadcrumb_item, .o_breadcrumb .active, .breadcrumb-item.active',
  );
  return clean(element?.textContent);
}

/**
 * Task of the main form, or null when the page is not a task form. Missing values come
 * back empty (title, project) or null (code, hours): the popup asks for them.
 */
export function readOdooTask(
  root: ParentNode,
  href: string,
  /** Fields the user picked on this Odoo: they win over the built-in ones when found. */
  site?: TaskSite | null,
): DetectedTask | null {
  const form = mainForm(root);
  const explicit = parseOdooTaskUrl(href);
  if (!form) {
    // Odoo changed its markup: on a task address the picked fields still read the task.
    if (!explicit || !site?.fields.title) return null;
    const values = readPickedValues(root, site);
    return values.title
      ? { origin: explicit.origin, recordId: explicit.recordId, url: href, ...values }
      : null;
  }
  const parsed = explicit ?? parseOdooTaskUrl(href, { assumeTask: true });
  if (!parsed) return null;
  // A route that does not name tasks must show a task form.
  if (!explicit && !hasField(form, TASK_MARKERS)) return null;
  const picked = (field: FieldKey) => {
    const pick = site?.fields[field];
    return pick ? readPick(root, pick, field) : '';
  };
  const rawTitle = picked('title') || readFormField(form, TITLE_FIELDS) || breadcrumbTitle(root);
  const fromTitle = splitTaskTitle(rawTitle);
  const hours = picked('hours') || readFormField(form, HOURS_FIELDS);
  const description = picked('description');
  return {
    origin: parsed.origin,
    recordId: parsed.recordId,
    url: href,
    title: fromTitle.title,
    projectName: cleanProjectName(picked('project') || readFormField(form, PROJECT_FIELDS)),
    code:
      normalizeOdooCode(picked('code')) ??
      normalizeOdooCode(readFormField(form, CODE_FIELDS)) ??
      fromTitle.code,
    plannedMinutes: parseFloatTime(hours),
    description: description ? limitDescription(description) : readDescription(form),
    assignees: readAssignees(form),
    currentUser: readCurrentUser(root),
  };
}
