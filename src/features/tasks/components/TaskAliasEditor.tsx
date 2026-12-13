import { useId, useState } from 'react';
import type { FormEvent } from 'react';
import type { Task } from '../../../domain/models';
import { MAX_TASK_ALIAS_LENGTH, normalizeTaskAlias, taskAliasOf } from '../../../domain/taskAlias';
import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useCommand } from '../../workspace/useCommand';
import { tx } from '../../../i18n/tx';
import '../task-alias.css';

/**
 * Discreet inline editor for a task's personal alias inside TaskDetail: saves via
 * editar_tarea without opening a modal or reloading the interface.
 */
export function TaskAliasEditor({
  task,
  disabled = false,
  lockReason = null,
}: {
  task: Task;
  disabled?: boolean;
  lockReason?: string | null;
}) {
  const inputId = useId();
  const { run, pending } = useCommand();
  const notify = useFeedback();
  const current = taskAliasOf(task);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(current ?? '');
  const [error, setError] = useState('');

  function open() {
    setDraft(current ?? '');
    setError('');
    setEditing(true);
  }

  function cancel() {
    if (pending) return;
    setEditing(false);
    setError('');
  }

  async function persist(next: string | null) {
    if (next === current) {
      setEditing(false);
      setError('');
      return;
    }
    setError('');
    try {
      await run('editar_tarea', { id: task.id, version: task.version, alias: next });
      notify(next ? tx('Alias personal guardado.') : tx('Alias personal quitado.'));
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo guardar el alias.'));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await persist(normalizeTaskAlias(draft));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo guardar el alias.'));
    }
  }

  if (!editing) {
    return (
      <div className="task-alias-editor">
        {current ? (
          <button
            type="button"
            className="task-alias-editor__chip"
            disabled={disabled || pending}
            title={lockReason ?? tx('Editar alias personal')}
            onClick={open}
          >
            <Icon name="tag" size={12} />
            <span className="task-alias-editor__label">{tx('Alias personal')}</span>
            <strong className="task-alias-editor__value">{current}</strong>
            <Icon name="edit" size={12} className="task-alias-editor__edit-icon" />
          </button>
        ) : (
          <button
            type="button"
            className="task-alias-editor__add"
            disabled={disabled || pending}
            title={lockReason ?? tx('Solo para ti en Chambapp; nunca se envía a Odoo.')}
            onClick={open}
          >
            <Icon name="tag" size={12} />
            <span>{tx('Añadir alias personal')}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <form className="task-alias-editor task-alias-editor--editing" onSubmit={(e) => void submit(e)}>
      <label className="sr-only" htmlFor={inputId}>
        {tx('Alias personal')}
      </label>
      <div className="task-alias-editor__row">
        <input
          id={inputId}
          type="text"
          className="task-alias-editor__input"
          value={draft}
          maxLength={MAX_TASK_ALIAS_LENGTH}
          placeholder={tx('Nombre propio, p. ej. «lo del login»')}
          disabled={pending}
          autoFocus
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              cancel();
            }
          }}
        />
        <div className="task-alias-editor__actions">
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? tx('Guardando…') : tx('Guardar')}
          </Button>
          {current ? (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() => void persist(null)}
            >
              {tx('Quitar')}
            </Button>
          ) : null}
          <Button type="button" variant="ghost" disabled={pending} onClick={cancel}>
            {tx('Cancelar')}
          </Button>
        </div>
      </div>
      <p className="field__hint task-alias-editor__hint">
        {tx('Solo para ti en Chambapp; nunca se envía a Odoo.')}
      </p>
      {error ? (
        <p role="alert" className="warning task-alias-editor__error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
