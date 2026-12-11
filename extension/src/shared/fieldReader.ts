// Finds and reads the values the user picked on a task page (see shared/taskSites.ts).
// A pick keeps a CSS selector built from the most stable attributes of the element and,
// as a fallback, the label shown next to it: when the app changes its markup, the label
// usually stays ("Proyecto", "Assignee"…), so the value is still found.
import { htmlToMarkdown } from './htmlToMarkdown.ts';
import type { FieldKey, FieldPick } from './taskSites.ts';

const STABLE_ATTRIBUTES = [
  'name',
  'data-testid',
  'data-test-id',
  'data-test',
  'data-qa',
  'data-field',
  'data-field-name',
  'data-name',
  'data-component-selector',
  'itemprop',
  'aria-label',
];
/** Classes that only tell a state (hover, open…) or are generated: never part of a selector. */
const UNSTABLE_CLASS =
  /(^|[-_])(active|hover|focus|focused|selected|open|show|hidden|visible|disabled|dirty|touched|loading|is|has)([-_]|$)|\d|^css-|^sc-|^jsx-|^_/i;
const MAX_TEXT = 20_000;

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const fold = (text: string) =>
  clean(text)
    .replace(/[:*]+$/, '')
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

function escape(value: string) {
  return typeof CSS !== 'undefined' && CSS.escape
    ? CSS.escape(value)
    : value.replace(/[^\w-]/g, (c) => `\\${c}`);
}

/** Ids made by frameworks change between loads: ":r12:", "ember123", "o_field_input_45". */
export function stableId(id: string) {
  return !!id && !/\d{2,}|:/.test(id) && id.length <= 60;
}

export function stableClasses(element: Element, max = 2) {
  return [...element.classList].filter((name) => !UNSTABLE_CLASS.test(name)).slice(0, max);
}

/** The step of a selector that names this element using only its own attributes. */
function ownStep(element: Element): string | null {
  const tag = element.tagName.toLowerCase();
  if (stableId(element.id)) return `${tag}#${escape(element.id)}`;
  for (const attribute of STABLE_ATTRIBUTES) {
    const value = element.getAttribute(attribute);
    if (value && value.length <= 80 && !/\d{3,}/.test(value))
      return `${tag}[${attribute}="${value.replace(/["\\]/g, '\\$&')}"]`;
  }
  return null;
}

function structuralStep(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const classes = stableClasses(element).map((name) => `.${escape(name)}`);
  let step = tag + classes.join('');
  const parent = element.parentElement;
  if (parent) {
    const alike = [...parent.children].filter((child) => child.matches(step));
    if (alike.length > 1) {
      const sameTag = [...parent.children].filter((child) => child.tagName === element.tagName);
      step = `${tag}${classes.join('')}:nth-of-type(${sameTag.indexOf(element) + 1})`;
    }
  }
  return step;
}

function unique(root: ParentNode, selector: string, element: Element) {
  try {
    const found = root.querySelectorAll(selector);
    return found.length === 1 && found[0] === element;
  } catch {
    return false;
  }
}

/**
 * Shortest selector that finds only this element, preferring stable attributes (id, name,
 * data-testid, aria-label…) over classes and positions.
 */
export function selectorFor(element: Element, root: ParentNode = element.ownerDocument): string {
  const steps: string[] = [];
  let current: Element | null = element;
  while (current && current.tagName !== 'HTML' && steps.length < 12) {
    const own = ownStep(current);
    steps.unshift(own ?? structuralStep(current));
    const selector = steps.join(' > ');
    if (unique(root, selector, element)) return selector;
    // An anchor with a stable attribute: try it as an ancestor (descendant combinator).
    if (own && steps.length > 1) {
      const loose = `${own} ${steps.slice(1).join(' > ')}`;
      if (unique(root, loose, element)) return loose;
    }
    current = current.parentElement;
  }
  return steps.join(' > ');
}

function shortText(element: Element) {
  const text = clean(element.textContent);
  return text.length > 0 && text.length <= 60 ? text : '';
}

/** Label shown next to a value ("Proyecto"), or '' when there is none. */
export function labelFor(element: Element): string {
  const document = element.ownerDocument;
  const control = element.matches('input, textarea, select')
    ? element
    : element.querySelector('input, textarea, select');
  if (control?.id) {
    const label = document.querySelector(`label[for="${escape(control.id)}"]`);
    if (label && looksLikeLabel(shortText(label))) return shortText(label);
  }
  const labelledBy = (control ?? element).getAttribute('aria-labelledby');
  if (labelledBy) {
    const label = document.getElementById(labelledBy.split(/\s+/)[0] ?? '');
    if (label && looksLikeLabel(shortText(label))) return shortText(label);
  }
  const own = clean(element.textContent);
  // Only close by (the cell or row of the value), so a page header is never taken as one.
  let current: Element | null = element;
  for (let depth = 0; current && depth < 3; depth += 1) {
    const previous: Element | null = current.previousElementSibling;
    if (previous) {
      const text = shortText(previous);
      return text && text !== own && looksLikeLabel(text) ? text : '';
    }
    current = current.parentElement;
  }
  return '';
}

/** "Proyecto", "Assignee:" — short words; values like "WEB-42" or "2:30" are not labels. */
function looksLikeLabel(text: string) {
  return text.length <= 30 && /\p{L}/u.test(text) && !/\d/.test(text);
}

/** What an element shows: its value for form controls, Markdown for a description, or its text. */
export function valueOf(element: Element, field: FieldKey): string {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    if (['checkbox', 'radio', 'hidden', 'password', 'file'].includes(element.type ?? '')) return '';
    return field === 'description' ? element.value.trim() : clean(element.value);
  }
  if (element instanceof HTMLSelectElement)
    return clean(element.selectedOptions[0]?.textContent ?? element.value);
  const control = element.querySelector('input:not([type=hidden]), textarea, select');
  if (control && field !== 'description') {
    const value = valueOf(control, field);
    if (value) return value;
  }
  if (field === 'description') return htmlToMarkdown(element).slice(0, MAX_TEXT);
  const copy = element.cloneNode(true) as Element;
  for (const extra of copy.querySelectorAll('button, svg, script, style, [aria-hidden="true"]'))
    extra.remove();
  return clean(copy.textContent).slice(0, MAX_TEXT);
}

/** Elements whose own text is the label (a <label>, a table header, a <span>…). */
function labelElements(root: ParentNode, label: string): Element[] {
  const wanted = fold(label);
  if (!wanted) return [];
  const found: Element[] = [];
  for (const element of root.querySelectorAll(
    'label, th, dt, span, div, p, strong, b, h3, h4, h5, h6',
  )) {
    if (element.children.length > 2) continue;
    if (fold(element.textContent ?? '') === wanted) found.push(element);
    if (found.length > 10) break;
  }
  return found;
}

/** The value next to a label: its `for` target, or what follows it in the page. */
function valueNextTo(label: Element, field: FieldKey): string {
  const target = label.getAttribute('for');
  if (target) {
    const control = label.ownerDocument.getElementById(target);
    const value = control ? valueOf(control, field) : '';
    if (value) return value;
  }
  let current: Element | null = label;
  for (let depth = 0; current && depth < 4; depth += 1) {
    const next = current.nextElementSibling;
    if (next) {
      const value = valueOf(next, field);
      if (value && fold(value) !== fold(label.textContent ?? '')) return value;
    }
    current = current.parentElement;
  }
  return '';
}

/** Reads a picked value: by its selector first, then next to its label. '' when not found. */
export function readPick(root: ParentNode, pick: FieldPick, field: FieldKey): string {
  try {
    for (const element of root.querySelectorAll(pick.selector)) {
      const value = valueOf(element, field);
      if (value) return value;
    }
  } catch {
    // A selector the page cannot parse: try the label.
  }
  if (pick.label)
    for (const label of labelElements(root, pick.label)) {
      const value = valueNextTo(label, field);
      if (value) return value;
    }
  return '';
}
