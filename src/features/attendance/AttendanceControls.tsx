import { Button } from '../../shared/ui/Button';
import { Badge } from '../../shared/ui/Panel';
import { formatClock, formatTime } from '../../domain/time';
import { useWorkspace } from '../workspace/useWorkspace';
import { useAttendance } from './useAttendance';
import { ManualAttendanceButton } from './ManualAttendanceButton';
import { QuickAttendanceButton } from './QuickAttendanceButton';
import './attendance.css';
import { tx } from '../../i18n/tx';

export function AttendanceControls({ compact = false }: { compact?: boolean }) {
  const attendance = useAttendance();
  const { data, error } = useWorkspace();
  if (!data) return null;
  const zone = data.profile.zona_horaria;
  const disabled = attendance.busy || attendance.pending || !!error;
  // Top bar: one chip that shows the status and opens the clock-in/out popup.
  if (compact)
    return (
      <div className="attendance-controls attendance-controls--compact">
        <QuickAttendanceButton disabled={disabled} />
      </div>
    );
  return (
    <div className={`attendance-controls ${compact ? 'attendance-controls--compact' : ''}`}>
      <div className="attendance-controls__status">
        <Badge tone={attendance.active ? 'success' : 'neutral'}>
          {attendance.active ? (
            <>
              <span className="status-dot" /> {tx('Dentro')}
            </>
          ) : (
            'Fuera'
          )}
        </Badge>
        {attendance.active ? (
          <>
            <span
              className="mono attendance-controls__elapsed"
              aria-label={tx('Tiempo desde la entrada')}
            >
              {formatClock(attendance.elapsedSeconds)}
            </span>
            {!compact ? (
              <span className="muted">
                {tx('Entrada: {{0}} · {{1}}', {
                  0: formatTime(attendance.active.inicio_en, zone),
                  1: zone,
                })}
              </span>
            ) : null}
          </>
        ) : !compact ? (
          <span className="muted">{tx('Fichaje de jornada independiente de las tareas.')}</span>
        ) : null}
      </div>
      <div className="actions">
        {attendance.pending ? (
          <Button
            variant="primary"
            disabled={attendance.busy}
            onClick={() => void attendance.retry().catch(() => undefined)}
          >
            {attendance.busy ? tx('Confirmando…') : tx('Reintentar fichaje')}
          </Button>
        ) : (
          <Button
            variant={attendance.active ? 'secondary' : 'primary'}
            icon={attendance.active ? 'logout' : 'play'}
            disabled={disabled}
            onClick={() =>
              void (attendance.active ? attendance.stop() : attendance.start()).catch(
                () => undefined,
              )
            }
          >
            {attendance.busy
              ? tx('Guardando…')
              : attendance.active
                ? tx('Fichar salida')
                : tx('Fichar entrada')}
          </Button>
        )}
        {!compact ? <ManualAttendanceButton /> : null}
      </div>
      {!compact && attendance.pending ? (
        <p className="muted attendance-controls__message" role="status">
          {tx('Hay una operación pendiente de confirmar. Reintentar conserva el mismo fichaje.')}
        </p>
      ) : null}
      {!compact && attendance.error ? (
        <p className="form-error attendance-controls__message" role="alert">
          {attendance.error}
        </p>
      ) : null}
    </div>
  );
}
