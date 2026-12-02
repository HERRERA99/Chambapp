// Temporary notes of a task: plain text, never encrypted. Pure helpers.
import type { TaskNote } from './models.ts';

export const MAX_TASK_NOTES = 200;
export const MAX_TASK_NOTE_LENGTH = 4000;

/** Shape of `tareas.notas_temporales` (same rule as the database check). */
export function isTaskNoteList(value: unknown): value is TaskNote[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_TASK_NOTES &&
    value.every(
      (note) =>
        !!note &&
        typeof note === 'object' &&
        !Array.isArray(note) &&
        typeof note.id === 'string' &&
        typeof note.texto === 'string' &&
        note.texto.length > 0 &&
        note.texto.length <= MAX_TASK_NOTE_LENGTH &&
        typeof note.creado_en === 'string' &&
        (note.hecha === undefined || typeof note.hecha === 'boolean'),
    )
  );
}

/** Notes of a task, newest first (rows written before notes existed have none). */
export function taskNotes(task: { notas_temporales?: TaskNote[] | null }) {
  return [...(task.notas_temporales ?? [])].sort((a, b) => b.creado_en.localeCompare(a.creado_en));
}
