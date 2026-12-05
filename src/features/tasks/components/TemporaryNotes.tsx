import { useState } from 'react';
import type { FormEvent } from 'react';
import { DateTime } from 'luxon';
import type { Task, TaskNote } from '../../../domain/models';
import { MAX_TASK_NOTE_LENGTH, MAX_TASK_NOTES, taskNotes } from '../../../domain/taskNotes';
import { Button, IconButton } from '../../../shared/ui/Button';
import { Panel } from '../../../shared/ui/Panel';
import { useCommand } from '../../workspace/useCommand';
import { tx } from '../../../i18n/tx';
import { currentLocale } from '../../../i18n';

/**
 * Temporary development notes of a task: plain text kept on the task itself (never
 * encrypted, unlike the notes in «Notas»). Quick to add, tick off and delete.
 */
export function TemporaryNotes({ task, zone }: { task: Task; zone: string }) {
  const { run, pending } = useCommand();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const notes = taskNotes(task);
  const open = notes.filter((note) => !note.hecha).length;

  async function save(next: TaskNote[]) {
    setError('');
    try {
      await run('guardar_notas_tarea', { id: task.id, version: task.version, notas: next });
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudieron guardar las notas.'));
      return false;
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    if (notes.length >= MAX_TASK_NOTES)
      return setError(
        tx('Máximo {{0}} notas por tarea: borra alguna antes.', { 0: MAX_TASK_NOTES }),
      );
    const note: TaskNote = {
      id: crypto.randomUUID(),
      texto: value.slice(0, MAX_TASK_NOTE_LENGTH),
      creado_en: new Date().toISOString(),
    };
    if (await save([note, ...(task.notas_temporales ?? [])])) setText('');
  }

  const current = task.notas_temporales ?? [];
  return (
    <Panel
      title={tx('Notas temporales')}
      icon="sticky"
      action={
        <span className="mono dim">
          {notes.length
            ? tx('{{0}} abiertas · {{1}} en total', { 0: open, 1: notes.length })
            : tx('Sin cifrar')}
        </span>
      }
      className="temp-notes"
    >
      <form className="temp-notes__form" onSubmit={(event) => void add(event)}>
        <label className="sr-only" htmlFor={`temp-note-${task.id}`}>
          {tx('Nueva nota temporal')}
        </label>
        <textarea
          id={`temp-note-${task.id}`}
          rows={2}
          maxLength={MAX_TASK_NOTE_LENGTH}
          value={text}
          placeholder={tx('Apunta un detalle del desarrollo: rama, decisión, pendiente…')}
          disabled={pending}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey))
              event.currentTarget.form?.requestSubmit();
          }}
        />
        <Button type="submit" icon="plus" disabled={pending || !text.trim()}>
          {tx('Añadir')}
        </Button>
      </form>
      <p className="field__hint">
        {tx('Se guardan en la propia tarea, sin cifrar. Para algo privado, usa «Notas».')}
      </p>
      {error ? (
        <p role="alert" className="warning">
          {error}
        </p>
      ) : null}
      {notes.length ? (
        <ul className="temp-notes__list">
          {notes.map((note) => (
            <li key={note.id} className={note.hecha ? 'temp-notes__item--done' : undefined}>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={!!note.hecha}
                  disabled={pending}
                  aria-label={note.hecha ? tx('Marcar como pendiente') : tx('Marcar como hecha')}
                  onChange={(event) =>
                    void save(
                      current.map((item) =>
                        item.id === note.id ? { ...item, hecha: event.target.checked } : item,
                      ),
                    )
                  }
                />
              </label>
              <div>
                <p className="temp-notes__text">{note.texto}</p>
                <span className="mono dim">
                  {DateTime.fromISO(note.creado_en, { zone })
                    .setLocale(currentLocale())
                    .toFormat("d LLL yyyy '·' HH:mm")}
                </span>
              </div>
              <IconButton
                icon="trash"
                label={tx('Borrar nota')}
                disabled={pending}
                onClick={() => void save(current.filter((item) => item.id !== note.id))}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}
