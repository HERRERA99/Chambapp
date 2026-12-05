import { useState } from 'react';
import type { Attendance } from '../../domain/models';
import { DateTime } from 'luxon';
import { Button } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { formatClock } from '../../domain/time';
import { Modal } from '../../shared/ui/Modal';

import { useWorkspace } from '../workspace/useWorkspace';
import { useAttendance } from './useAttendance';
import { AttendanceEditor } from './AttendanceEditor';
import { tx } from '../../i18n/tx';
import { translateError } from '../../i18n/errors';

/** Header clock-in/out: one button that asks for "right now" or another time. */
export function QuickAttendanceButton({ disabled }: { disabled: boolean }) {
  const attendance = useAttendance();
  const { data } = useWorkspace();
  const [step, setStep] = useState<'closed' | 'choose' | 'other'>('closed');
  const [error, setError] = useState('');
  // Snapshot taken when the manual editor opens, so a later refresh cannot change
  // the record (and version) it saves against.
  const [editor, setEditor] = useState<{ mode: 'entry' } | { mode: 'exit'; record: Attendance }>({
    mode: 'entry',
  });
  if (!data) return null;
  const zone = data.profile.zona_horaria;
  const exit = !!attendance.active;
  const verb = exit ? 'Fichar salida' : 'Fichar entrada';
  const today = DateTime.fromISO(attendance.now, { zone }).toISODate()!;

  async function now() {
    setError('');
    try {
      await (exit ? attendance.stop() : attendance.start());
      setStep('closed');
    } catch (cause) {
      setError(translateError(cause));
    }
  }

  return (
    <>
      {attendance.pending && step === 'closed' ? (
        <button
          type="button"
          className="header-chip header-chip--warning"
          disabled={attendance.busy}
          onClick={() => void attendance.retry().catch(() => undefined)}
        >
          <Icon name="refresh" size={15} />
          {attendance.busy ? tx('Confirmando…') : tx('Reintentar fichaje')}
        </button>
      ) : (
        <button
          type="button"
          className={`header-chip header-chip--attendance ${exit ? 'header-chip--in' : ''}`}
          disabled={disabled || step !== 'closed'}
          aria-label={`${verb}${exit ? ` (dentro desde hace ${formatClock(attendance.elapsedSeconds)})` : ''}`}
          onClick={() => {
            setError('');
            setStep('choose');
          }}
        >
          <span className="header-chip__status" aria-hidden="true">
            <span className="header-chip__dot" />
            {exit ? formatClock(attendance.elapsedSeconds) : tx('Fuera')}
          </span>
          <span className="header-chip__action" aria-hidden="true">
            <Icon name={exit ? 'logout' : 'play'} size={15} />
            {attendance.busy ? tx('Guardando…') : verb}
          </span>
        </button>
      )}
      {step === 'choose' ? (
        <Modal
          open
          title={verb}
          description={tx('¿A qué hora? Zona horaria {{0}}.', { 0: zone })}
          onClose={() => {
            if (!attendance.busy) setStep('closed');
          }}
        >
          <div className="quick-attendance">
            <Button
              variant="primary"
              icon="clock"
              disabled={attendance.busy || attendance.pending}
              onClick={() => void now()}
            >
              {attendance.busy
                ? tx('Guardando…')
                : tx('Ahora mismo ({{0}})', {
                    0: DateTime.fromISO(attendance.now, { zone }).toFormat('HH:mm'),
                  })}
            </Button>
            <Button
              icon="edit"
              disabled={attendance.busy}
              onClick={() => {
                setEditor(
                  attendance.active
                    ? { mode: 'exit', record: attendance.active }
                    : { mode: 'entry' },
                );
                setStep('other');
              }}
            >
              {tx('Otra hora…')}
            </Button>
          </div>
          {error ? (
            <p role="alert" className="form-error">
              {error}
            </p>
          ) : null}
        </Modal>
      ) : null}
      {step === 'other' ? (
        <AttendanceEditor
          data={data}
          mode={editor.mode}
          record={editor.mode === 'exit' ? editor.record : undefined}
          date={today}
          onClose={() => setStep('closed')}
        />
      ) : null}
    </>
  );
}
