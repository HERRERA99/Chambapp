import { isOdooId } from '../../../src/domain/odoo.ts';

/** Task read from an Odoo task form, or from a page of another app the user configured. */
export type DetectedTask = {
  origin: string;
  /** Odoo record id; 0 for a task of another app (see `app`). */
  recordId: number;
  /** Another app (Jira…): its name and the key of the task page (see taskPageKey). */
  app?: { name: string; key: string };
  url: string;
  title: string;
  projectName: string;
  code: string | null;
  /** Odoo's planned hours (planned_hours / allocated_hours) in minutes; null when not shown. */
  plannedMinutes: number | null;
  /** Odoo's description as Markdown; '' when the form does not show one. */
  description?: string;
  /** Names in Odoo's «Asignado a» (user_ids); absent or empty when not shown. */
  assignees?: string[];
  /** The Odoo user signed in on the page, when its menu shows the name. */
  currentUser?: string | null;
};

/** Largest estimate accepted from Odoo or typed in the popup (about 16 666 h). */
export const MAX_ESTIMATE_MINUTES = 1_000_000;

type TaskLike = {
  id: string;
  titulo: string;
  proyecto_id: string;
  odoo_id: string | null;
  odoo_url: string | null;
  eliminado_en?: string | null;
};

type ProjectLike = {
  id: string;
  nombre: string;
  archivado_en: string | null;
  eliminado_en: string | null;
};

const taskPathPatterns = [
  /^\/odoo\/(?:.+\/)?tasks\/(\d+)\/?$/,
  /^\/odoo\/project\.task\/(\d+)\/?$/,
  /^\/odoo\/(?:my-tasks|all-tasks)\/(\d+)\/?$/,
  /^\/odoo\/action-[^/]*task[^/]*\/(\d+)\/?$/i,
];

function recordId(text: string | undefined | null): number | null {
  if (!text || !/^\d{1,15}$/.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * Odoo record of a task URL. Supports `/odoo/...` routes (Odoo 17.2+) and the
 * older `/web#model=project.task&id=…` hash. With `assumeTask` (the page shows a
 * task form), the last numeric segment of any `/odoo/...` route is used.
 */
export function parseOdooTaskUrl(
  value: string,
  { assumeTask = false }: { assumeTask?: boolean } = {},
): { origin: string; recordId: number } | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  const path = url.pathname;
  for (const pattern of taskPathPatterns) {
    const id = recordId(pattern.exec(path)?.[1]);
    if (id) return { origin: url.origin, recordId: id };
  }
  if (path === '/web' || path === '/web/') {
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const id = recordId(hash.get('id'));
    if (id && hash.get('model') === 'project.task') return { origin: url.origin, recordId: id };
  }
  if (assumeTask && (path === '/web' || path === '/web/')) {
    // Some menus open the form without the model in the hash: #action=…&id=…&view_type=form.
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const id = recordId(hash.get('id'));
    if (id && !hash.get('model') && hash.get('view_type') === 'form')
      return { origin: url.origin, recordId: id };
  }
  if (assumeTask && path.startsWith('/odoo/')) {
    const id = recordId(path.replace(/\/$/, '').split('/').at(-1));
    if (id) return { origin: url.origin, recordId: id };
  }
  return null;
}

/**
 * Some Odoo setups put the task code in the title: "[T457973] Revisar". Returns
 * that code and the title without it (the original title if nothing else is left).
 */
export function splitTaskTitle(value: string): { code: string | null; title: string } {
  const title = value.replace(/\s+/g, ' ').trim();
  const match = /^\[(T\d+)\]\s*/i.exec(title);
  const code = match ? normalizeOdooCode(match[1]) : null;
  if (!match || !code) return { code: null, title };
  return { code, title: title.slice(match[0].length).trim() || title };
}

/** Odoo shows projects as "[CODE] Name" in some versions. */
export function cleanProjectName(value: string): string {
  return value
    .replace(/^\s*\[[^\]]*\]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Task code in the format Chambapp stores (T + digits), or null. */
export function normalizeOdooCode(value: string | null | undefined): string | null {
  const code = (value ?? '').trim().toUpperCase();
  return isOdooId(code) ? code : null;
}

/**
 * Odoo float_time text ("1:30", "01:30", "1,5", "1.5 h", "90 min") → minutes.
 * Null when empty, not a time or out of range; never guesses from partial text.
 */
export function parseFloatTime(value: string | null | undefined): number | null {
  const text = (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!text) return null;
  let minutes = NaN;
  const clock = /^(\d{1,6}):([0-5]\d)(?::[0-5]\d)?(?: ?h)?$/.exec(text);
  const decimal = /^(\d{1,6}(?:[.,]\d{1,4})?) ?(h|hora|horas|hours?)?$/.exec(text);
  const onlyMinutes = /^(\d{1,7}) ?(m|min|mins|minutos?|minutes?)$/.exec(text);
  // Jira and others: "3h 30m", "3 h 30 min", "2 horas 15 minutos".
  const hoursMinutes =
    /^(\d{1,6}) ?(?:h|hora|horas|hours?) ?(\d{1,2}) ?(?:m|min|mins|minutos?|minutes?)$/.exec(text);
  if (clock) minutes = Number(clock[1]) * 60 + Number(clock[2]);
  else if (hoursMinutes && Number(hoursMinutes[2]) < 60)
    minutes = Number(hoursMinutes[1]) * 60 + Number(hoursMinutes[2]);
  else if (decimal) minutes = Math.round(Number((decimal[1] ?? '').replace(',', '.')) * 60);
  else if (onlyMinutes) minutes = Number(onlyMinutes[1]);
  return Number.isSafeInteger(minutes) && minutes >= 0 && minutes <= MAX_ESTIMATE_MINUTES
    ? minutes
    : null;
}

/** Minutes as Odoo shows float_time: "1:30". */
export function formatFloatTime(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('es');
}

/**
 * `same`: a live task already points at this Odoo record (same instance and id).
 * `possible`: only the T… code matches, which may belong to another Odoo instance.
 */
export function findExistingTask<T extends TaskLike>(
  tasks: readonly T[],
  detected: Pick<DetectedTask, 'origin' | 'recordId' | 'code' | 'app'>,
  /** Key of a stored task's link for another app (taskPageKey of its site). */
  appKey?: (url: string) => string | null,
): { kind: 'same' | 'possible'; task: T } | null {
  const live = tasks.filter((task) => !task.eliminado_en);
  const same = live.find((task) => {
    if (detected.app)
      return !!task.odoo_url && !!appKey && appKey(task.odoo_url) === detected.app.key;
    const parsed = task.odoo_url ? parseOdooTaskUrl(task.odoo_url, { assumeTask: true }) : null;
    return parsed?.origin === detected.origin && parsed.recordId === detected.recordId;
  });
  if (same) return { kind: 'same', task: same };
  const possible = detected.code ? live.find((task) => task.odoo_id === detected.code) : undefined;
  return possible ? { kind: 'possible', task: possible } : null;
}

/** Live, not archived project whose name matches the Odoo project (case and accents ignored). */
export function suggestProject<P extends ProjectLike>(
  projects: readonly P[],
  odooProjectName: string,
): P | null {
  const name = fold(cleanProjectName(odooProjectName));
  if (!name) return null;
  return (
    projects.find(
      (project) => !project.eliminado_en && !project.archivado_en && fold(project.nombre) === name,
    ) ?? null
  );
}
