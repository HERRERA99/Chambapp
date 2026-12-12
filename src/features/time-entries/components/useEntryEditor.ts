import { useState } from 'react';
import type { FormEvent } from 'react';
import { DateTime } from 'luxon';
import type { TimeEntry, WorkspaceData } from '../../../domain/models';
import { localDateTimeToIso, todayInZone } from '../../../domain/time';
import { DataError } from '../../../lib/supabase/errors';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useCommand } from '../../workspace/useCommand';
import { useExtension } from '../../extension/useExtension';
import { planEntry } from '../../../domain/overlap';
import type { OverlapPlan } from '../../../domain/overlap';
import { useCommandSequence } from '../../workspace/useCommandSequence';
import { plannedEntries } from '../overlapPlanning';
import { tx } from '../../../i18n/tx.ts';

/** Value of the project field for an entry saved without task (assigned later). */
export const NO_TASK = 'sin-tarea';

export function useEntryEditor({
  data,
  entry,
  taskId,
  date,
  onClose,
}: {
  data: WorkspaceData;
  entry?: TimeEntry | null;
  taskId?: string;
  date?: string;
  onClose: () => void;
}) {
  const { run, pending: single } = useCommand();
  const sequence = useCommandSequence();
  const pending = single || sequence.pending;
  const notify = useFeedback();
  const extension = useExtension();
  const zone = entry?.zona_horaria ?? data.profile.zona_horaria;
  const projectById = new Map(data.projects.map((project) => [project.id, project]));
  const availableTasks = data.tasks.filter(
    (task) =>
      !task.eliminado_en &&
      // An existing entry stays in its store (cloud or this browser).
      (!entry || (task.origen ?? 'nube') === (entry.origen ?? 'nube')) &&
      ((!task.archivado_en &&
        projectById.has(task.proyecto_id) &&
        !projectById.get(task.proyecto_id)?.archivado_en) ||
        task.id === entry?.tarea_id),
  );
  // An entry without task keeps it so; a new one starts without task when none is active.
  const initialTask =
    entry && entry.tarea_id === null
      ? undefined
      : (availableTasks.find((task) => task.id === (entry?.tarea_id ?? taskId)) ??
        availableTasks[0]);
  const start = entry ? DateTime.fromISO(entry.inicio_en, { zone }) : null;
  const end = entry?.fin_en ? DateTime.fromISO(entry.fin_en, { zone }) : null;
  const [projectId, setProjectId] = useState(initialTask?.proyecto_id ?? NO_TASK);
  const [selectedTask, setSelectedTask] = useState(initialTask?.id ?? '');
  const [startDate, setStartDate] = useState(start?.toISODate() ?? date ?? todayInZone(zone));
  const [endDate, setEndDate] = useState(end?.toISODate() ?? date ?? todayInZone(zone));
  const [startTime, setStartTime] = useState(start?.toFormat('HH:mm:ss') ?? '');
  const [endTime, setEndTime] = useState(end?.toFormat('HH:mm:ss') ?? '');
  const [description, setDescription] = useState(entry?.descripcion ?? '');
  const [imputedInOdoo, setImputedInOdoo] = useState(entry?.imputado_en_odoo ?? false);
  const [error, setError] = useState('');
  const [targetZone, setTargetZone] = useState<string | null>(null);
  const [acceptZone, setAcceptZone] = useState(false);
  const interval = entry?.intervalo_redondeo_minutos ?? data.profile.intervalo_redondeo_minutos;
  // A running timer counts until "now" for the overlap preview; fixed while the form is open.
  const [openedAt] = useState(() => Date.now());

  const withoutTask = projectId === NO_TASK;

  function updateProject(value: string) {
    setProjectId(value);
    setSelectedTask(
      value === NO_TASK
        ? ''
        : (availableTasks.find((task) => task.proyecto_id === value)?.id ?? ''),
    );
    if (value === NO_TASK) setImputedInOdoo(false);
  }

  function updateStartDate(value: string) {
    setStartDate(value);
    setTargetZone(null);
    setAcceptZone(false);
  }

  function exactStart() {
    // Preserve server precision and the original offset for untouched timestamps.
    return entry && startDate === start?.toISODate() && startTime === start?.toFormat('HH:mm:ss')
      ? entry.inicio_en
      : localDateTimeToIso(startDate, startTime, zone);
  }

  function exactEnd() {
    return entry?.fin_en && endDate === end?.toISODate() && endTime === end?.toFormat('HH:mm:ss')
      ? entry.fin_en
      : localDateTimeToIso(endDate, endTime, zone);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try {
      if (!withoutTask && !selectedTask)
        throw new Error(tx('Selecciona una tarea para este parte.'));
      if (withoutTask && !description.trim())
        throw new Error(
          tx('Describe en qué has trabajado: un parte sin tarea necesita descripción.'),
        );
      const locked = entry ? extension.lockReason({ entryIds: [entry.id] }) : null;
      if (locked) throw new Error(locked);
      const inicio = exactStart();
      const fin = exactEnd();
      // Server-confirmed microsecond intervals can collapse to the same browser
      // millisecond. Keep them valid when only notes or Odoo status change.
      const unchangedInterval = entry?.inicio_en === inicio && entry.fin_en === fin;
      if (!unchangedInterval && Date.parse(fin) <= Date.parse(inicio))
        throw new Error(tx('La fecha y hora de fin deben ser posteriores al inicio.'));
      if (targetZone && !acceptZone)
        throw new Error(tx('Confirma el cambio de zona horaria antes de guardar.'));
      const payload = {
        tarea_id: withoutTask ? null : selectedTask,
        inicio_en: inicio,
        fin_en: fin,
        descripcion: description.trim() || null,
        imputado_en_odoo: withoutTask ? false : imputedInOdoo,
        ...(targetZone && acceptZone ? { confirmar_zona: targetZone } : {}),
        // Pieces split off an entry without task stay in the entry's store.
        ...(withoutTask && entry ? { destino: entry.origen ?? 'nube' } : {}),
      };
      const plan = unchangedInterval ? null : planFor(inicio, fin, payload);
      if (plan && !plan.ok) throw new Error(plan.reason);
      if (plan?.adjusted) {
        // Overlaps: the longer entry yields and breaks always win (domain/overlap.ts).
        await sequence.runSteps(plan.steps);
        notify(
          plan.affected.length
            ? `Parte guardado; ${plan.affected.length === 1 ? tx('se ajustó 1 parte solapado') : tx('se ajustaron {{0}} partes solapados', { 0: plan.affected.length })}.`
            : tx('Parte guardado en varios tramos alrededor de los partes y descansos existentes.'),
        );
        onClose();
        return;
      }
      await run(entry ? 'editar_parte' : 'crear_parte', {
        ...(entry ? { id: entry.id, version: entry.version } : {}),
        ...payload,
      });
      notify(entry ? tx('Parte actualizado.') : tx('Parte de horas creado.'));
      onClose();
    } catch (cause) {
      const raw =
        cause instanceof DataError
          ? (cause.rawMessage ?? cause.message)
          : cause instanceof Error
            ? cause.message
            : '';
      const nextZone = raw.match(/CONFIRMAR_CAMBIO_ZONA:([^\s]+)/)?.[1];
      if (nextZone) {
        setTargetZone(nextZone);
        setAcceptZone(false);
      }
      setError(cause instanceof Error ? cause.message : tx('No se pudo guardar el parte.'));
    }
  }

  function planFor(
    inicio: string,
    fin: string,
    payload: Record<string, string | number | boolean | null>,
  ): OverlapPlan {
    return planEntry({
      draft: { start: Date.parse(inicio), end: Date.parse(fin) },
      draftId: entry?.id ?? null,
      draftVersion: entry?.version ?? null,
      draftPayload: payload,
      entries: plannedEntries(data, (id) => extension.lockReason({ entryIds: [id] })),
      breaks: data.breaks ?? [],
      now: openedAt,
    });
  }

  /** What saving would do to overlapping entries, for the form (null while incomplete). */
  let overlapPlan: OverlapPlan | null = null;
  try {
    const inicio = exactStart();
    const fin = exactEnd();
    if (
      Date.parse(fin) > Date.parse(inicio) &&
      !(entry?.inicio_en === inicio && entry.fin_en === fin)
    )
      overlapPlan = planFor(inicio, fin, { tarea_id: withoutTask ? null : selectedTask });
  } catch {
    overlapPlan = null;
  }

  let duration: number | null = null;
  try {
    const inicio = exactStart();
    const fin = exactEnd();
    const elapsed =
      entry?.inicio_en === inicio && entry.fin_en === fin
        ? entry.duracion_real_segundos
        : (Date.parse(fin) - Date.parse(inicio)) / 1000;
    if (elapsed !== null && Number.isFinite(elapsed) && elapsed > 0) duration = elapsed;
  } catch {
    /* The incomplete form is validated on submit. */
  }

  return {
    pending,
    submit,
    overlapPlan,
    zone,
    interval,
    availableTasks,
    duration,
    projectId,
    updateProject,
    withoutTask,
    selectedTask,
    setSelectedTask,
    startDate,
    updateStartDate,
    endDate,
    setEndDate,
    startTime,
    setStartTime,
    endTime,
    setEndTime,
    description,
    setDescription,
    imputedInOdoo,
    setImputedInOdoo,
    error,
    targetZone,
    acceptZone,
    setAcceptZone,
  };
}
