// What a recipe remembers about an element besides its CSS selector: its own HTML
// (tag, stable attributes and classes), the chain of its ancestors, the dialog or panel
// it sits in and its place among the elements with the same text. Two "Guardar" buttons
// (the task's and the dialog's in Odoo) have the same text but not the same HTML around
// them: the runner scores every candidate against this fingerprint and takes the best.
// Pure functions only; reading the page is in elementFingerprintDom.ts.

export type ElementFingerprint = {
  /** Lower-case tag name ("button"). */
  tag: string;
  /** Stable attributes: name, type, role, aria-label, title, data-*… (ids only when stable). */
  attrs: Record<string, string>;
  /** Stable classes of the element itself. */
  classes: string[];
  /** Ancestors, nearest first: "div.modal-footer", "div.modal-content"… */
  path: string[];
  /** Title of the dialog or panel it is in ("Registrar horas"), '' when none. */
  scope: string;
  /** Inside a dialog (modal, popup) when recorded. */
  inDialog: boolean;
  /** Its position (0-based, page order) among the visible elements with the same text or label. */
  nth: number;
  /** How many there were: more than one means the text alone is ambiguous. */
  peers: number;
};

/** What the runner reads of a candidate element to compare it with a fingerprint. */
export type CandidateFacts = {
  tag: string;
  attrs: Record<string, string>;
  classes: string[];
  path: string[];
  scope: string;
  inDialog: boolean;
  /** Inside the dialog in front, when one is open (the rest of the page is blocked). */
  inTopDialog: boolean;
  /** A dialog is open in front of the page. */
  dialogOpen: boolean;
  /** Its text (buttons, tabs) or its label (inputs), folded. */
  text: string;
  /** Matches the recorded CSS selector. */
  bySelector: boolean;
  /** An input, compared by its label (guessed from the page, so it weighs less). */
  control?: boolean;
  /** Position among the visible candidates with the same text, and how many there are. */
  nth: number;
  peers: number;
};

export const FINGERPRINT_ATTRIBUTES = [
  'name',
  'type',
  'role',
  'aria-label',
  'title',
  'placeholder',
  'data-testid',
  'data-test-id',
  'data-qa',
  'data-name',
  'data-field',
  'data-hotkey',
  'data-tooltip',
  'data-action',
  'data-type',
  'value',
] as const;

const MAX_ATTR = 120;
const MAX_PATH = 6;
const MAX_CLASSES = 6;
const MAX_TEXT = 80;

export const foldText = (value: string | null | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[:*?]+$/, '')
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

const short = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/** A stored fingerprint, checked field by field; undefined when absent or unusable. */
export function parseFingerprint(value: unknown): ElementFingerprint | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const tag = short(raw.tag, 40).toLowerCase();
  if (!/^[a-z][a-z0-9-]*$/.test(tag)) return undefined;
  const attrs: Record<string, string> = {};
  if (raw.attrs && typeof raw.attrs === 'object')
    for (const name of [...FINGERPRINT_ATTRIBUTES, 'id']) {
      const attr = short((raw.attrs as Record<string, unknown>)[name], MAX_ATTR);
      if (attr) attrs[name] = attr;
    }
  const list = (items: unknown, max: number) =>
    Array.isArray(items)
      ? items
          .map((item) => short(item, 120))
          .filter(Boolean)
          .slice(0, max)
      : [];
  const count = (number: unknown) =>
    typeof number === 'number' && Number.isInteger(number) && number >= 0 && number < 1000
      ? number
      : 0;
  return {
    tag,
    attrs,
    classes: list(raw.classes, MAX_CLASSES),
    path: list(raw.path, MAX_PATH),
    scope: short(raw.scope, MAX_TEXT),
    inDialog: raw.inDialog === true,
    nth: count(raw.nth),
    peers: count(raw.peers),
  };
}

/**
 * How well a candidate matches what was recorded; higher is better. Without a fingerprint
 * (recipes taught before 0.14) only the selector, the text and the dialog in front count.
 */
export function scoreCandidate(
  facts: CandidateFacts,
  recorded: { text: string; fingerprint?: ElementFingerprint },
): number {
  const fingerprint = recorded.fingerprint;
  const wantedText = foldText(recorded.text);
  let score = 0;
  if (facts.bySelector) score += 4;
  if (wantedText)
    score += facts.control
      ? facts.text === wantedText
        ? 2
        : -1
      : facts.text === wantedText
        ? 3
        : facts.text
          ? -3
          : -1;
  // A dialog in front blocks the rest of the page: what is clicked there is in it.
  if (facts.dialogOpen && (!fingerprint || fingerprint.inDialog))
    score += facts.inTopDialog ? 1 : -6;
  if (!fingerprint) return score;
  if (facts.tag === fingerprint.tag) score += 1;
  else score -= 2;
  for (const [name, value] of Object.entries(fingerprint.attrs)) {
    const actual = facts.attrs[name];
    if (actual === value) score += name === 'id' ? 3 : 2;
    else if (actual !== undefined) score -= name === 'id' ? 1 : 2;
  }
  const classes = new Set(facts.classes);
  score += Math.min(4, fingerprint.classes.filter((name) => classes.has(name)).length);
  // Ancestors compared level by level: the dialog footer is not the form's status bar.
  let same = 0;
  for (let index = 0; index < fingerprint.path.length; index += 1)
    if (facts.path[index] === fingerprint.path[index]) same += 1;
  score += same * 0.75;
  if (fingerprint.scope && facts.scope)
    score += foldText(fingerprint.scope) === foldText(facts.scope) ? 4 : -2;
  if (fingerprint.inDialog !== facts.inDialog) score -= 1;
  // Same place among its namesakes, when the page shows as many as when it was recorded.
  if (fingerprint.peers > 1 && facts.peers === fingerprint.peers && facts.nth === fingerprint.nth)
    score += 1.5;
  return score;
}

/** Below this, a candidate is not the recorded element (nothing but the tag matches). */
export const MIN_SCORE = 3;
