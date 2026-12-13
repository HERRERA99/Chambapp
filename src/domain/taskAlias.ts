/** Maximum length (Unicode code points) of a personal task alias. */
export const MAX_TASK_ALIAS_LENGTH = 120;

/**
 * Valid stored alias: absent/null, or non-blank text up to MAX_TASK_ALIAS_LENGTH characters.
 * Absent is accepted for compatibility with snapshots written before aliases existed.
 */
export function isValidTaskAlias(value: unknown): value is string | null | undefined {
  if (value === null || value === undefined) return true;
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    [...value].length <= MAX_TASK_ALIAS_LENGTH
  );
}

/** Trims a typed alias: empty becomes null, too-long values throw a user-facing error. */
export function normalizeTaskAlias(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if ([...trimmed].length > MAX_TASK_ALIAS_LENGTH) {
    throw new Error(`El alias no puede superar los ${MAX_TASK_ALIAS_LENGTH} caracteres.`);
  }
  return trimmed;
}

/** Normalized alias stored on a task, or null when unset. */
export function taskAliasOf(task?: { alias?: string | null } | null): string | null {
  const value = task?.alias?.trim();
  return value ? value : null;
}

/** Plain-text label showing the personal alias alongside the real title without hiding it. */
export function formatTaskName(
  task?: { titulo: string; alias?: string | null } | null,
  fallback = '',
): string {
  if (!task) return fallback;
  const alias = taskAliasOf(task);
  return alias ? `${alias} · ${task.titulo}` : task.titulo;
}
