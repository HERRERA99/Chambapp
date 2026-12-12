import { OdooEntryStatus } from '../time-entries/components/OdooEntryStatus';
import { StartTimerButton } from './StartTimerButton';
import { InterruptTimerButton } from './InterruptTimerButton';
import { useState } from 'react';
import { Badge } from '../../shared/ui/Panel';
import { Button, IconButton } from '../../shared/ui/Button';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { useTracker } from './useTracker';
import { useWorkspace } from '../workspace/useWorkspace';
import { formatClock } from '../../domain/time';
import { formatTaskName } from '../../domain/taskAlias';
import { TaskAliasTag } from '../tasks/components/TaskAliasTag';
import { tx } from '../../i18n/tx';

import { translateError } from '../../i18n/errors';

function LiveTimer({ compact }: { compact: boolean }) {
  const tracker = useTracker();
  const { data } = useWorkspace();
  const notify = useFeedback();
  const task = data?.tasks.find(
    (item) => item.id === (tracker.active?.tarea_id ?? tracker.pausedTaskId),
  );
  // Task interrupted by «Me interrumpen», while it is not the one running or paused.
  const returnTask = tracker.interruptedTaskId
    ? data?.tasks.find((item) => item.id === tracker.interruptedTaskId && !item.eliminado_en)
    : undefined;
  const offerReturn =
    !!returnTask &&
    !tracker.pending &&
    returnTask.id !== (tracker.active?.tarea_id ?? tracker.pausedTaskId);
  async function action(work: () => Promise<void>) {
    try {
      await work();
    } catch (cause) {
      notify(translateError(cause));
    }
  }
  const returnButton =
    offerReturn && returnTask ? (
      compact ? (
        <IconButton
          icon="undo"
          label={tx('Volver a «{{0}}»', { 0: returnTask.titulo })}
          disabled={tracker.busy}
          onClick={() => void action(tracker.returnFromInterruption)}
        />
      ) : (
        <Button
          icon="undo"
          disabled={tracker.busy}
          title={returnTask.titulo}
          onClick={() => void action(tracker.returnFromInterruption)}
        >
          {tx('Volver a «{{0}}»', { 0: returnTask.titulo })}
        </Button>
      )
    ) : null;
  if (!tracker.active && !tracker.pausedTaskId && !tracker.pending)
    return (
      <div className="actions">
        {returnButton}
        <StartTimerButton
          label={tx('Iniciar cronómetro')}
          defaultWhen="now"
          variant="primary"
          className={compact ? 'header-chip header-chip--timer' : undefined}
        />
      </div>
    );
  const disabled = tracker.busy || tracker.pending;
  return (
    <div className={`timer-display ${compact ? 'timer-display--compact' : ''}`}>
      <div className="timer-display__context">
        <span className="eyebrow">
          {tracker.pending
            ? tx('Confirmación pendiente')
            : tracker.active
              ? offerReturn
                ? tx('Interrupción')
                : tx('Registro activo')
              : tx('Pausado')}
        </span>
        <strong title={formatTaskName(task, tx('Tarea'))}>
          <TaskAliasTag alias={task?.alias} />
          {task?.titulo ??
            (tracker.active && tracker.active.tarea_id === null ? tx('Sin tarea') : tx('Tarea'))}
        </strong>
        {tracker.active && tracker.active.tarea_id === null && tracker.active.descripcion ? (
          <span className="muted">{tracker.active.descripcion}</span>
        ) : null}
        {tracker.active ? <OdooEntryStatus entry={tracker.active} /> : null}
      </div>
      <div className="timer-display__clock">
        <span className="eyebrow">{compact ? null : tx('Duración de sesión')}</span>
        <span className="timer-digits">{formatClock(tracker.elapsedSeconds)}</span>
      </div>
      <div className="timer-display__controls">
        {tracker.pending ? (
          <Button
            icon="activity"
            disabled={tracker.busy}
            onClick={() => void action(tracker.retryPending)}
          >
            {tx('Reintentar')}
          </Button>
        ) : tracker.active ? (
          <>
            {/* Without task there is nothing to pause nor to come back to: only stop. */}
            {offerReturn ? (
              returnButton
            ) : tracker.active.tarea_id === null ? null : (
              <InterruptTimerButton compact={compact} />
            )}
            {tracker.active.tarea_id === null ? null : compact ? (
              <IconButton
                icon="pause"
                label={tx('Pausar cronómetro')}
                disabled={disabled}
                onClick={() => void action(tracker.pause)}
              />
            ) : (
              <Button icon="pause" disabled={disabled} onClick={() => void action(tracker.pause)}>
                {tx('Pausar')}
              </Button>
            )}
            <Button
              variant="primary"
              icon={compact ? undefined : 'stop'}
              disabled={disabled}
              onClick={() => void action(tracker.stop)}
            >
              {tracker.busy
                ? tx('Guardando…')
                : compact
                  ? tx('Detener')
                  : tx('Detener y guardar parte')}
            </Button>
          </>
        ) : (
          <>
            {returnButton}
            <StartTimerButton taskId={tracker.pausedTaskId ?? undefined} />
            <Button
              icon="play"
              variant="primary"
              disabled={disabled}
              onClick={() => void action(tracker.resume)}
            >
              {tx('Reanudar')}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

function PreviewTimer() {
  const [paused, setPaused] = useState(false);
  const notify = useFeedback();
  return (
    <div className="timer-display">
      <div className="timer-display__context">
        <Badge tone="accent">{paused ? tx('Pausado · Ejemplo') : tx('En curso · Ejemplo')}</Badge>
      </div>
      <div className="timer-display__clock">
        <span className="eyebrow">{tx('Duración de sesión')}</span>
        <span className="timer-digits">02:44:19</span>
      </div>
      <div className="timer-display__controls">
        <Button icon={paused ? 'play' : 'pause'} onClick={() => setPaused((value) => !value)}>
          {paused ? tx('Reanudar') : tx('Pausar')}
        </Button>
        <Button
          variant="primary"
          icon="stop"
          onClick={() =>
            notify(tx('Este cronómetro es un ejemplo. Accede a tu cuenta para registrar tiempo.'))
          }
        >
          {tx('Detener y guardar parte')}
        </Button>
      </div>
    </div>
  );
}

export function TimerDisplay({
  compact = false,
  preview = false,
}: {
  compact?: boolean;
  preview?: boolean;
}) {
  return preview ? <PreviewTimer /> : <LiveTimer compact={compact} />;
}
