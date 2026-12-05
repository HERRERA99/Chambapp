import { useState } from 'react';
import type { FormEvent } from 'react';
import type { CalendarAbsence } from '../../domain/models';
import { parseHours, validDateRange } from '../../domain/calendar';
import { InputField, SelectField } from '../../shared/ui/FormField';
import { Modal } from '../../shared/ui/Modal';
import { Button } from '../../shared/ui/Button';
import { useCommand } from '../workspace/useCommand';
import { tx } from '../../i18n/tx';

function hoursText(minutes: number) {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

export function AbsenceForm({
  absence,
  date,
  defaultType,
  onClose,
}: {
  absence?: CalendarAbsence;
  date: string;
  defaultType?: CalendarAbsence['tipo'];
  onClose: () => void;
}) {
  const { run, pending } = useCommand();
  const [id] = useState(() => absence?.id ?? crypto.randomUUID());
  const [title, setTitle] = useState(absence?.titulo ?? '');
  const [type, setType] = useState<CalendarAbsence['tipo']>(
    absence?.tipo ?? defaultType ?? 'festivo',
  );
  const [hours, setHours] = useState(absence?.minutos ? hoursText(absence.minutos) : '');
  const personal = type === 'asuntos_propios';
  const [start, setStart] = useState(absence?.inicio ?? date);
  const [end, setEnd] = useState(absence?.fin ?? date);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    const finish = personal ? start : end;
    if (!title.trim() || !validDateRange(start, finish)) {
      setError(tx('Escribe un nombre y un intervalo de fechas válido.'));
      return;
    }
    const minutes = personal ? parseHours(hours) : null;
    if (personal && minutes === null) {
      setError(tx('Indica las horas de asuntos propios (por ejemplo 2:30 o 2,5), hasta 24.'));
      return;
    }
    setError('');
    try {
      await run('guardar_ausencia', {
        id,
        ...(absence ? { version: absence.version } : {}),
        titulo: title.trim(),
        tipo: type,
        inicio: start,
        fin: finish,
        ...(personal ? { minutos: minutes } : {}),
      });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : tx('No se pudo guardar.'));
    }
  }
  return (
    <Modal
      open
      title={
        absence
          ? tx('Editar día libre')
          : personal
            ? tx('Aplicar horas de asuntos propios')
            : tx('Añadir festivo o vacaciones')
      }
      onClose={() => {
        if (!pending) onClose();
      }}
      description={
        personal
          ? tx('Elige el día y las horas: se restan del objetivo de ese día y de la semana.')
          : tx('Los días incluidos tendrán objetivo cero. Las horas registradas se conservan.')
      }
    >
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <InputField
          label={tx('Nombre')}
          required
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <SelectField
          label={tx('Tipo')}
          value={type}
          onChange={(e) => setType(e.target.value as CalendarAbsence['tipo'])}
        >
          <option value="festivo">{tx('Festivo')}</option>
          <option value="vacaciones">{tx('Vacaciones')}</option>
          <option value="asuntos_propios">{tx('Asuntos propios (horas)')}</option>
        </SelectField>
        {personal ? (
          <div className="form-grid">
            <InputField
              label={tx('Día')}
              type="date"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
            <InputField
              label={tx('Horas')}
              required
              inputMode="decimal"
              placeholder="2:30"
              hint={tx('Formato h:mm o decimal (2,5).')}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </div>
        ) : (
          <div className="form-grid">
            <InputField
              label={tx('Desde (incluido)')}
              type="date"
              required
              value={start}
              onChange={(e) => setStart(e.target.value)}
            />
            <InputField
              label={tx('Hasta (incluido)')}
              type="date"
              required
              min={start}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
            />
          </div>
        )}
        {absence?.fuente === 'nager' ? (
          <p className="muted">{tx('Al editarlo se guardará como registro manual.')}</p>
        ) : null}
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        <div className="form-actions">
          <Button disabled={pending} onClick={onClose}>
            {tx('Cancelar')}
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? tx('Guardando…') : tx('Guardar')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
