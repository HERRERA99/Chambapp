// Description of a task: Markdown text. Odoo descriptions can be long, but a single
// task never needs more than this; the app, the extension and the bridge share it.
export const MAX_TASK_DESCRIPTION_LENGTH = 100_000;

/** Description as stored: trimmed, null when empty. */
export function cleanTaskDescription(value: string | null | undefined): string | null {
  const text = (value ?? '').replace(/\r\n?/g, '\n').trim();
  return text ? text : null;
}

export function isTaskDescription(value: unknown): value is string | null {
  return (
    value === null || (typeof value === 'string' && value.length <= MAX_TASK_DESCRIPTION_LENGTH)
  );
}
