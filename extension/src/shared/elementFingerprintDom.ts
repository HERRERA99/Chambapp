// Reads fingerprints (shared/elementFingerprint.ts) from the page: when recording a step
// and, when playing it back, to find the element among its namesakes.
import {
  FINGERPRINT_ATTRIBUTES,
  MIN_SCORE,
  foldText,
  scoreCandidate,
} from './elementFingerprint.ts';
import type { CandidateFacts, ElementFingerprint } from './elementFingerprint.ts';
import { labelFor, stableClasses, stableId } from './fieldReader.ts';

/** Modals and popups: what sits in front of the page while it is open. */
const DIALOG =
  'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"], .modal, .o_dialog, .popover';
const PANEL = 'form, fieldset, section, [role="region"], [role="tabpanel"], .o_form_view';
const HEADING =
  'legend, h1, h2, h3, h4, h5, .modal-title, [role="heading"], header .title, .o_form_label_title';

const clean = (value: string | null | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

export function isVisible(element: Element | null | undefined): element is HTMLElement {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  const style = getComputedStyle(element);
  if (style.visibility === 'hidden' || style.display === 'none') return false;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

function describe(element: Element) {
  return [element.tagName.toLowerCase(), ...stableClasses(element, 3)].join('.');
}

function attributesOf(element: Element) {
  const attrs: Record<string, string> = {};
  if (stableId(element.id)) attrs.id = element.id;
  for (const name of FINGERPRINT_ATTRIBUTES) {
    const value = element.getAttribute(name);
    // Values with long numbers are generated (record ids, counters): useless next time.
    if (value && value.length <= 120 && !/\d{3,}/.test(value)) attrs[name] = clean(value);
  }
  return attrs;
}

function dialogOf(element: Element): HTMLElement | null {
  const dialog = element.closest<HTMLElement>(DIALOG);
  return dialog && isVisible(dialog) ? dialog : null;
}

/** The dialog in front: the last visible one in page order (later ones are drawn on top). */
export function topDialog(): HTMLElement | null {
  const open = [...document.querySelectorAll<HTMLElement>(DIALOG)].filter(isVisible);
  // Nested matches (.modal > [role=dialog]) are the same dialog: keep the outermost.
  const outer = open.filter(
    (dialog) => !open.some((other) => other !== dialog && other.contains(dialog)),
  );
  return outer.at(-1) ?? null;
}

function titleOf(container: Element): string {
  const named = clean(container.getAttribute('aria-label'));
  if (named) return named.slice(0, 80);
  const labelledBy = container.getAttribute('aria-labelledby');
  const label = labelledBy ? document.getElementById(labelledBy.split(/\s+/)[0] ?? '') : null;
  if (label && clean(label.textContent)) return clean(label.textContent).slice(0, 80);
  for (const heading of container.querySelectorAll(HEADING)) {
    const text = clean(heading.textContent);
    if (text && text.length <= 80) return text;
  }
  return '';
}

/** The dialog it is in (or else its form or section) and that container's title. */
function scopeOf(element: Element): { scope: string; inDialog: boolean } {
  const dialog = dialogOf(element);
  if (dialog) return { scope: titleOf(dialog), inDialog: true };
  const panel = element.parentElement?.closest(PANEL);
  return { scope: panel ? titleOf(panel) : '', inDialog: false };
}

/** Text of a button or tab, or the label of an input, folded for comparisons. */
function textOf(element: HTMLElement, control: boolean) {
  return foldText(control ? labelFor(element) : (element.innerText ?? element.textContent));
}

function pathOf(element: Element) {
  const path: string[] = [];
  for (
    let current = element.parentElement;
    current && current !== document.body && path.length < 6;
    current = current.parentElement
  )
    path.push(describe(current));
  return path;
}

/** Visible elements like this one (same tag, same text or label), in page order. */
function namesakes(element: HTMLElement, control: boolean) {
  const text = textOf(element, control);
  if (!text) return [element];
  return [...document.querySelectorAll<HTMLElement>(element.tagName)].filter(
    (other) => other === element || (isVisible(other) && textOf(other, control) === text),
  );
}

/** What to remember about an element picked while recording. */
export function fingerprintOf(element: Element, control: boolean): ElementFingerprint {
  const html = element as HTMLElement;
  const peers = namesakes(html, control);
  return {
    tag: element.tagName.toLowerCase(),
    attrs: attributesOf(element),
    classes: stableClasses(element, 6),
    path: pathOf(element),
    ...scopeOf(element),
    nth: Math.max(0, peers.indexOf(html)),
    peers: peers.length,
  };
}

/** "Hay 2 «Guardar» en la página…": a note for the recorder when the text is ambiguous. */
export function ambiguityNote(fingerprint: ElementFingerprint, text: string): string {
  if (fingerprint.peers <= 1) return '';
  const where = fingerprint.scope
    ? ` el que está en «${fingerprint.scope}»`
    : fingerprint.inDialog
      ? ' el de la ventana emergente'
      : ` el ${fingerprint.nth + 1}.º`;
  return `Hay ${fingerprint.peers} elementos «${text.slice(0, 40)}» en la página: Chambapp usará${where}, reconociéndolo por su HTML.`;
}

/**
 * The element of a step on the page now: every candidate (the selector's matches, the
 * elements with its text or label and, with a fingerprint, those with its tag) is scored
 * against what was recorded and the best one wins.
 */
export function findByFingerprint(
  target: { selector: string; text: string; label: string; fingerprint?: ElementFingerprint },
  control: boolean,
  options: {
    /** Elements a selector match stands for (a wrapper's input, for instance). */
    resolve: (element: Element) => HTMLElement | null;
    /** Clickable or input elements to look at when the selector fails. */
    candidates: string;
  },
): HTMLElement | null {
  const bySelector = new Set<HTMLElement>();
  try {
    for (const element of document.querySelectorAll(target.selector)) {
      const resolved = options.resolve(element);
      if (resolved && isVisible(resolved)) bySelector.add(resolved);
    }
  } catch {
    // A selector the page cannot parse: the other candidates still count.
  }
  // A recipe taught before fingerprints keeps to its selector while it finds something.
  if (!target.fingerprint && bySelector.size === 1) return [...bySelector][0]!;
  // Its inputs are then looked up by their label (the runner's byLabel), as they always were.
  if (!target.fingerprint && control && !bySelector.size) return null;
  const pool = new Set<HTMLElement>(bySelector);
  const extra = target.fingerprint
    ? `${options.candidates}, ${target.fingerprint.tag}`
    : options.candidates;
  const wanted = foldText(control ? target.label : target.text);
  const onlySelector = !target.fingerprint && bySelector.size > 1;
  for (const element of onlySelector ? [] : document.querySelectorAll<HTMLElement>(extra)) {
    if (!isVisible(element)) continue;
    const resolved = options.resolve(element);
    if (!resolved || pool.has(resolved)) continue;
    // Without a fingerprint only namesakes are worth scoring.
    if (!target.fingerprint && (!wanted || textOf(resolved, control) !== wanted)) continue;
    pool.add(resolved);
    if (pool.size > 1500) break;
  }
  if (!pool.size) return null;
  const pageOrder = (a: Element, b: Element) =>
    a === b ? 0 : a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  const ordered = [...pool].sort(pageOrder);
  const front = topDialog();
  const groups = new Map<string, HTMLElement[]>();
  const texts = new Map<HTMLElement, string>();
  for (const element of ordered) {
    const text = textOf(element, control);
    texts.set(element, text);
    const group = groups.get(text) ?? [];
    group.push(element);
    groups.set(text, group);
  }
  let best: HTMLElement | null = null;
  let bestScore = -Infinity;
  for (const element of ordered) {
    const text = texts.get(element)!;
    const group = groups.get(text) ?? [element];
    const facts: CandidateFacts = {
      tag: element.tagName.toLowerCase(),
      attrs: attributesOf(element),
      classes: stableClasses(element, 6),
      path: pathOf(element),
      ...scopeOf(element),
      inTopDialog: !!front && front.contains(element),
      dialogOpen: !!front,
      text,
      bySelector: bySelector.has(element),
      control,
      nth: group.indexOf(element),
      peers: group.length,
    };
    const score = scoreCandidate(facts, {
      text: control ? target.label : target.text,
      fingerprint: target.fingerprint,
    });
    // Ties go to the later element: the one drawn on top (a dialog over the page).
    if (score >= bestScore) {
      best = element;
      bestScore = score;
    }
  }
  return bestScore >= MIN_SCORE ? best : null;
}
