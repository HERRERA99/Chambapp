// Task apps the user taught the extension to read (Odoo, Jira or any other web app).
// The user clicks each value on a task page (content/field-picker.ts); what is kept per
// site is where each value is on the page and what the address of a task page looks like.
// Pure functions only: the worker, the detector and the tests share them.
import { parseImputeRecipe } from './imputeRecipe.ts';
import type { ImputeRecipe } from './imputeRecipe.ts';

/** Values the extension can read from a task page, in the order the picker asks for them. */
export const FIELD_KEYS = ['title', 'project', 'code', 'hours', 'description'] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

/** Names shown to the user (the picker, the options page). */
export const FIELD_LABELS: Record<FieldKey, string> = {
  title: 'Nombre de la tarea',
  project: 'Proyecto',
  code: 'Código o ID',
  hours: 'Horas planificadas',
  description: 'Descripción',
};

/** Where one value is: a CSS selector and, as a fallback, the label shown next to it. */
export type FieldPick = {
  selector: string;
  /** Text of the label next to the value ("Proyecto"), when there is one. */
  label: string;
};

/** Shape of the address of a task page: `*` stands for the part that changes per task. */
export type PagePattern = {
  path: string[];
  /** Route in the hash (#/tasks/12), for apps that route there; [] otherwise. */
  hash: string[];
  /** Query parameters that identify the task (?selectedIssue=ABC-1). */
  query: string[];
};

export type TaskSite = {
  origin: string;
  /** Name shown in the popup ("Jira", "Odoo"). */
  name: string;
  page: PagePattern;
  fields: Partial<Record<FieldKey, FieldPick>>;
  /** How to log a timesheet line on a task page, when the user taught it. */
  imputation?: ImputeRecipe;
  updatedAt: number;
};

export const TASK_SITES_KEY = 'chambapp_task_sites_v1';
export const MAX_TASK_SITES = 20;

const MAX_SELECTOR = 600;
const MAX_LABEL = 80;
const MAX_SEGMENTS = 30;

/** A part of an address that names one record: it has digits, or looks like a key or a uuid. */
function variable(segment: string): boolean {
  return /\d/.test(segment) || /^[0-9a-f-]{16,}$/i.test(segment);
}

function segments(path: string): string[] {
  return path
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

/** Hash route of an address ("#/tasks/12" → ["tasks", "12"]); [] when the hash is not a route. */
function hashRoute(hash: string): string[] {
  const match = /^#!?(\/[^?]*)/.exec(hash);
  return match ? segments(match[1]!) : [];
}

/** Address of a task page → its pattern: the parts that change per task become `*`. */
export function patternFromUrl(value: string): PagePattern {
  const url = new URL(value);
  const generalize = (parts: string[]) =>
    parts.slice(0, MAX_SEGMENTS).map((part) => (variable(part) ? '*' : part));
  return {
    path: generalize(segments(url.pathname)),
    hash: generalize(hashRoute(url.hash)),
    query: [...url.searchParams.entries()]
      .filter(([, item]) => variable(item))
      .map(([key]) => key)
      .sort()
      .slice(0, 5),
  };
}

function matchParts(pattern: string[], parts: string[]) {
  return (
    pattern.length === parts.length &&
    pattern.every((part, index) => (part === '*' ? !!parts[index] : part === parts[index]))
  );
}

/** Whether an address has the shape of the site's task pages. */
export function matchesPage(page: PagePattern, value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    matchParts(page.path, segments(url.pathname)) &&
    matchParts(page.hash, hashRoute(url.hash)) &&
    page.query.every((key) => !!url.searchParams.get(key))
  );
}

/**
 * Key of the task a page shows: origin, path, hash route and the query parameters that
 * identify it. Two addresses of the same task give the same key, whatever else they carry.
 */
export function taskPageKey(page: PagePattern, value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!matchesPage(page, value)) return null;
  const path = segments(url.pathname).join('/');
  const hash = hashRoute(url.hash).join('/');
  const query = page.query.map((key) => `${key}=${url.searchParams.get(key)}`).join('&');
  return `${url.origin}/${path}${hash ? `#/${hash}` : ''}${query ? `?${query}` : ''}`;
}

/** Site name from its address: "empresa.atlassian.net" → "Empresa". */
export function siteNameFromOrigin(origin: string): string {
  const host = new URL(origin).hostname.replace(/^www\./, '');
  const first = host.split('.')[0] ?? host;
  return first ? first[0]!.toUpperCase() + first.slice(1) : host;
}

const isString = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max;

const isParts = (value: unknown): value is string[] =>
  Array.isArray(value) &&
  value.length <= MAX_SEGMENTS &&
  value.every((part) => isString(part, 200) && part.length > 0);

function validPick(value: unknown): FieldPick | null {
  if (!value || typeof value !== 'object') return null;
  const pick = value as Record<string, unknown>;
  if (!isString(pick.selector, MAX_SELECTOR) || !pick.selector.trim()) return null;
  return {
    selector: pick.selector,
    label: isString(pick.label, MAX_LABEL) ? pick.label : '',
  };
}

function validOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url.origin === value ? value : null;
  } catch {
    return null;
  }
}

/** A stored or received site, checked field by field; null when it cannot be used. */
export function parseTaskSite(value: unknown): TaskSite | null {
  if (!value || typeof value !== 'object') return null;
  const site = value as Record<string, unknown>;
  const origin = validOrigin(site.origin);
  const page = site.page as Record<string, unknown> | undefined;
  if (!origin || !page || !isParts(page.path) || !isParts(page.hash) || !isParts(page.query))
    return null;
  const fields: TaskSite['fields'] = {};
  const rawFields = (site.fields ?? {}) as Record<string, unknown>;
  for (const key of FIELD_KEYS) {
    const pick = validPick(rawFields[key]);
    if (pick) fields[key] = pick;
  }
  const name =
    typeof site.name === 'string' && site.name.trim()
      ? Array.from(site.name.replace(/\s+/g, ' ').trim()).slice(0, 40).join('')
      : siteNameFromOrigin(origin);
  const imputation = parseImputeRecipe(site.imputation);
  return {
    origin,
    name,
    page: { path: page.path, hash: page.hash, query: page.query },
    fields,
    ...(imputation ? { imputation } : {}),
    updatedAt: typeof site.updatedAt === 'number' ? site.updatedAt : 0,
  };
}

export function parseTaskSites(value: unknown): TaskSite[] {
  if (!Array.isArray(value)) return [];
  const sites: TaskSite[] = [];
  for (const item of value) {
    const site = parseTaskSite(item);
    if (site && !sites.some((other) => other.origin === site.origin)) sites.push(site);
  }
  return sites.slice(0, MAX_TASK_SITES);
}

/** The list with `site` added, or replacing the one of the same origin. */
export function upsertTaskSite(sites: readonly TaskSite[], site: TaskSite): TaskSite[] {
  const others = sites.filter((other) => other.origin !== site.origin);
  if (others.length >= MAX_TASK_SITES)
    throw new Error(`Puedes configurar hasta ${MAX_TASK_SITES} apps de tareas.`);
  return [...others, site];
}

/**
 * A code that is not an Odoo T-number (ABC-123) cannot go in the task's Odoo ID: it is
 * kept at the start of the name, the way Odoo shows its own codes ("[ABC-123] Título").
 */
export function titleWithReference(title: string, reference: string): string {
  const code = reference.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!code || title.includes(code)) return title;
  return `[${code}] ${title}`.trim();
}
