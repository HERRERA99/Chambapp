// Who does a task. `responsable` null means the signed-in user; a name means the time
// is logged on someone else's task. `asignados` are Odoo's «Asignado a» (user_ids).
// Same rules as the database (tareas_responsable_formato, asignados_validos).

export const MAX_ASSIGNEES = 20;
export const MAX_PERSON_NAME = 120;

/** One person's name: trimmed, inner spaces collapsed; '' when nothing is left. */
export function cleanPersonName(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

export function isPersonName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value === cleanPersonName(value) &&
    value.length >= 1 &&
    value.length <= MAX_PERSON_NAME
  );
}

export function isOwner(value: unknown): value is string | null {
  return value === null || isPersonName(value);
}

export function isAssigneeList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_ASSIGNEES &&
    value.every(isPersonName) &&
    new Set(value).size === value.length
  );
}

/** Names as the database stores them: cleaned, without empty ones or repeats, in order. */
export function cleanAssignees(values: readonly string[]) {
  const names: string[] = [];
  for (const value of values) {
    const name = cleanPersonName(value);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** "Ana, Luis; Marta" → ['Ana', 'Luis', 'Marta'] (commas, semicolons or new lines). */
export function parseAssignees(text: string) {
  return cleanAssignees(text.split(/[,;\n]/));
}

const fold = (value: string) =>
  cleanPersonName(value).normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');

/** Same person, ignoring case, accents and spacing. */
export function samePerson(a: string, b: string) {
  return fold(a) === fold(b);
}

export type TaskOwnership = { responsable?: string | null; asignados?: string[] | null };

export function isOwnTask(task: TaskOwnership) {
  return !task.responsable;
}

/**
 * Owner of a task imported from Odoo: the user when they are among the assignees (or
 * nobody is assigned, or their Odoo name is unknown); otherwise the first assignee.
 */
export function ownerFromAssignees(assignees: readonly string[], me: string | null | undefined) {
  if (!assignees.length || !me?.trim()) return null;
  return assignees.some((name) => samePerson(name, me)) ? null : assignees[0]!;
}

export type OwnerFilter = 'todas' | 'mias' | 'otros';

export function matchesOwner(task: TaskOwnership, filter: OwnerFilter) {
  if (filter === 'todas') return true;
  return filter === 'mias' ? isOwnTask(task) : !isOwnTask(task);
}

/** Every owner and assignee named in `tasks`, for suggestions (sorted, no repeats). */
export function knownPeople(tasks: readonly TaskOwnership[]) {
  const names = new Set<string>();
  for (const task of tasks) {
    if (task.responsable) names.add(task.responsable);
    for (const name of task.asignados ?? []) names.add(name);
  }
  return [...names].sort((a, b) => a.localeCompare(b, 'es'));
}
