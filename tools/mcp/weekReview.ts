// Read-only weekly close review ("cierra mi semana") for the MCP server.
// Inspects one week (Monday–Sunday) and flags:
//   1. Entries that may not fit their task (archived/deleted/completed task, project
//      mismatch, foreign Odoo id, or description matching another task / off-topic).
//   2. Suspicious dates and times (weekend without target, holiday/vacation, future
//      dates/times, out-of-week or inconsistent dates, anomalous durations, running
//      timers, and overlapping entries).
//   3. Workdays below the imputation threshold (90 % by default) against clocked time
//      (fichaje) or, when there is no attendance record, the workday target.
//
// Pure functions: never modifies data, never locks the week, never sends to Odoo.
import { DateTime } from 'luxon';
import type { Project, Task, TimeEntry, WorkspaceData } from '../../src/domain/models.ts';
import { absencesOn, isWholeDayAbsence } from '../../src/domain/calendar.ts';
import { readImputationThresholds } from '../../src/domain/imputationThresholds.ts';
import { weekDates } from '../../src/domain/time.ts';
import { buildWeekOverview } from '../../src/features/week/weekOverview.model.ts';
import { normalize, odooIdsIn } from './search.ts';

/** Finished entries shorter than this are flagged as likely accidental clicks. */
export const MIN_NORMAL_ENTRY_SECONDS = 60;
/** Entries longer than this are flagged as unusually long (e.g. forgotten timer). */
export const MAX_NORMAL_ENTRY_SECONDS = 10 * 3600;
/** Small clock-skew grace for timestamps on the current day. */
export const FUTURE_TOLERANCE_SECONDS = 60;
/** Backfilling the previous week on Monday is normal; older unimputed dates look like typos. */
export const BACKFILL_GRACE_DAYS = 7;

const MIN_SPECIFIC_TASK_TOKENS = 2;
const MIN_SPECIFIC_ENTRY_TOKENS = 3;
const MIN_OTHER_TASK_MATCHES = 2;

export type TaskMismatchReason =
  | 'sin_tarea'
  | 'tarea_no_disponible'
  | 'tarea_archivada'
  | 'proyecto_archivado'
  | 'tarea_completada'
  | 'proyecto_distinto'
  | 'referencia_otra_tarea'
  | 'descripcion_otra_tarea'
  | 'posible_desajuste_tema';

export type TaskMismatch = {
  entry: TimeEntry;
  task: Task | undefined;
  project: Project | undefined;
  reasons: TaskMismatchReason[];
  explanations: string[];
  suggestedTask: Task | null;
};

export type DateAnomalyReason =
  | 'fin_de_semana'
  | 'festivo_o_vacaciones'
  | 'fecha_futura'
  | 'fuera_de_la_semana'
  | 'duracion_anomala'
  | 'en_curso';

export type DurationKind = 'nula_o_negativa' | 'muy_corta' | 'muy_larga';

export type DateAnomaly = {
  entry: TimeEntry;
  task: Task | undefined;
  durationSeconds: number | null;
  reasons: DateAnomalyReason[];
  explanations: string[];
  outsideWeek: boolean;
  absenceLabel?: string;
  durationKind?: DurationKind;
};

export type EntryOverlap = {
  date: string;
  overlapSeconds: number;
  entries: [TimeEntry, TimeEntry];
};

export type UnderImputedDay = {
  date: string;
  name: string;
  targetSeconds: number;
  workedSeconds: number;
  imputedSeconds: number;
  reference: 'fichaje' | 'objetivo';
  referenceSeconds: number;
  percent: number;
  targetPercent: number | null;
  missingForThresholdSeconds: number;
  provisional: boolean;
  runningTimer: boolean;
};

export type OpenAttendanceNotice = {
  id: string;
  date: string;
  start: string;
};

export type WeekReview = {
  monday: string;
  sunday: string;
  today: string;
  zone: string;
  thresholdPercent: number;
  readyToClose: boolean;
  summary: {
    targetSeconds: number;
    workedSeconds: number;
    imputedSeconds: number;
    imputedPercent: number | null;
    reviewedEntries: number;
    pendingOdooEntries: number;
    hasRunningTimer: boolean;
    hasOpenAttendance: boolean;
  };
  alerts: string[];
  taskMismatches: TaskMismatch[];
  dateAnomalies: DateAnomaly[];
  overlaps: EntryOverlap[];
  underImputedDays: UnderImputedDay[];
  openAttendance: OpenAttendanceNotice[];
  criteria: string[];
};

// ---------------------------------------------------------------------------------
// Text normalization and topic matching

const STOPWORDS = new Set([
  // Spanish function words
  'para',
  'como',
  'pero',
  'este',
  'esta',
  'esto',
  'estos',
  'estas',
  'sobre',
  'entre',
  'hasta',
  'desde',
  'donde',
  'cuando',
  'todo',
  'toda',
  'todos',
  'todas',
  'otro',
  'otra',
  'otros',
  'otras',
  'unos',
  'unas',
  'algo',
  'nada',
  'poco',
  'mucho',
  'mas',
  'menos',
  'solo',
  'tambien',
  'tras',
  'ante',
  'bajo',
  'hacia',
  'segun',
  'contra',
  'durante',
  'mediante',
  'porque',
  'aunque',
  'mientras',
  'sino',
  'luego',
  'antes',
  'despues',
  'ahora',
  'aqui',
  'alli',
  'bien',
  'muy',
  'casi',
  'cada',
  'cual',
  'quien',
  'cuyo',
  'con',
  'sin',
  'por',
  'del',
  'las',
  'los',
  'una',
  'uno',
  'que',
  'son',
  'era',
  'fue',
  'han',
  'hay',
  'ser',
  'ver',
  'sus',
  'mis',
  'tus',
  'nos',
  'les',
  // English function words
  'the',
  'and',
  'for',
  'are',
  'but',
  'not',
  'you',
  'all',
  'can',
  'her',
  'was',
  'one',
  'our',
  'out',
  'with',
  'from',
  'that',
  'this',
  'have',
  'been',
  'were',
  'will',
  'would',
  'could',
  'should',
  'about',
  'into',
  'over',
  'after',
  'before',
  'under',
  'again',
  'then',
  'once',
  'here',
  'there',
  'when',
  'where',
  'some',
  'other',
  'only',
  'same',
  'than',
  'very',
  'just',
  'also',
  'more',
  'most',
  'such',
  'both',
  'each',
]);

// Generic work / timesheet vocabulary: ignored as topic discriminators so short or
// generic descriptions ("Revisión PR", "Pruebas y ajustes") do not raise false alarms.
const GENERIC_WORK_WORDS = new Set([
  'tarea',
  'tareas',
  'parte',
  'partes',
  'trabajo',
  'trabajar',
  'avance',
  'avances',
  'cambio',
  'cambios',
  'ajuste',
  'ajustes',
  'arreglo',
  'arreglos',
  'arreglar',
  'corregir',
  'correccion',
  'fix',
  'fixes',
  'bug',
  'bugs',
  'error',
  'errores',
  'fallo',
  'fallos',
  'incidencia',
  'incidencias',
  'problema',
  'problemas',
  'prueba',
  'pruebas',
  'test',
  'tests',
  'testing',
  'revisar',
  'revision',
  'review',
  'reunion',
  'reuniones',
  'meeting',
  'daily',
  'standup',
  'call',
  'llamada',
  'seguimiento',
  'soporte',
  'apoyo',
  'ayuda',
  'duda',
  'dudas',
  'consulta',
  'consultas',
  'gestion',
  'interno',
  'interna',
  'general',
  'varios',
  'varias',
  'mantenimiento',
  'desarrollo',
  'implementar',
  'implementacion',
  'actualizar',
  'actualizacion',
  'update',
  'mejora',
  'mejoras',
  'refactor',
  'limpieza',
  'documentacion',
  'documentar',
  'preparar',
  'preparacion',
  'analisis',
  'analizar',
  'investigar',
  'investigacion',
  'despliegue',
  'deploy',
  'subida',
  'entrega',
  'cierre',
  'pendiente',
  'pendientes',
  'nuevo',
  'nueva',
  'nuevos',
  'nuevas',
  'codigo',
  'code',
  'proyecto',
  'cliente',
  'equipo',
  'semana',
  'semanal',
  'diaria',
  'diario',
  'horas',
  'tiempo',
  'notas',
  'pequeno',
  'pequena',
  'rapido',
  'rapida',
  'final',
  'inicial',
  'primera',
  'segunda',
  'tercera',
  'ultimo',
  'ultima',
  'sigue',
  'continuar',
  'terminar',
  'completar',
  'crear',
  'creacion',
  'editar',
  'edicion',
  'anadir',
  'quitar',
  'borrar',
  'eliminar',
  'mover',
  'pasar',
  'hacer',
  'hecho',
]);

const STEM_SUFFIXES = [
  'aciones',
  'iciones',
  'amientos',
  'imientos',
  'amiento',
  'imiento',
  'acion',
  'icion',
  'ando',
  'endo',
  'iendo',
  'mente',
  'idades',
  'idad',
  'ables',
  'ibles',
  'able',
  'ible',
  'tion',
  'sion',
  'ing',
  'as',
  'os',
  'es',
  'ar',
  'er',
  'ir',
  'ed',
  's',
];

type Token = { raw: string; stem: string };

function stemWord(word: string): string {
  for (const suffix of STEM_SUFFIXES) {
    if (word.endsWith(suffix) && word.length - suffix.length >= 4) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

/** Extracts normalized topic tokens (length >= 3, non-numeric, non-stopword, non-generic). */
export function topicTokens(text: string | null | undefined): Token[] {
  if (!text) return [];
  const clean = normalize(text).replace(/https?:\/\/\S+/g, ' ');
  const matches = clean.match(/[a-z0-9]{3,}/g) ?? [];
  const seen = new Set<string>();
  const tokens: Token[] = [];
  for (const word of matches) {
    if (/^\d+$/.test(word) || STOPWORDS.has(word) || GENERIC_WORK_WORDS.has(word)) continue;
    const stem = stemWord(word);
    if (seen.has(stem)) continue;
    seen.add(stem);
    tokens.push({ raw: word, stem });
  }
  return tokens;
}

function stemsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5) return false;
  return a.startsWith(b) || b.startsWith(a);
}

function overlappingWords(entryTokens: readonly Token[], lexicon: readonly Token[]): string[] {
  const matched: string[] = [];
  for (const token of entryTokens) {
    if (lexicon.some((candidate) => stemsMatch(token.stem, candidate.stem))) {
      matched.push(token.raw);
    }
  }
  return matched;
}

/** Explicit Odoo task ids mentioned in free text (T1234 or an Odoo URL). */
function mentionedOdooIds(text: string): string[] {
  const ids = new Set<string>();
  for (const match of text.matchAll(/\bT\d{3,}\b/gi)) {
    ids.add(match[0].toUpperCase());
  }
  for (const match of text.matchAll(/https?:\/\/\S+/gi)) {
    for (const id of odooIdsIn(match[0].replace(/[),.;:]+$/, ''))) {
      ids.add(id.toUpperCase());
    }
  }
  return [...ids];
}

// ---------------------------------------------------------------------------------
// Formatting helpers

function localIsoDate(iso: string | null | undefined, zone: string): string | null {
  if (!iso) return null;
  const parsed = DateTime.fromISO(iso, { zone });
  return parsed.isValid ? parsed.toISODate() : null;
}

function shortDay(date: string): string {
  const parsed = DateTime.fromISO(date, { zone: 'UTC' }).setLocale('es');
  if (!parsed.isValid) return date;
  const weekday = parsed.toFormat('ccc').replace(/\.$/, '').toLocaleLowerCase('es');
  return `${weekday} ${parsed.toFormat('dd')}`;
}

function formatDurationShort(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h && m) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (h) return `${h} h`;
  if (m) return `${m} min`;
  return `${total} s`;
}

function formatPercentShort(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${String(rounded).replace('.', ',')} %`;
}

function summarizeList(items: readonly string[], limit = 4): string {
  const unique = [...new Set(items.filter(Boolean))];
  if (unique.length <= limit) return unique.join(', ');
  return `${unique.slice(0, limit).join(', ')} y ${unique.length - limit} más`;
}

// ---------------------------------------------------------------------------------
// Review engine

type TaskLexicon = {
  task: Task;
  project: Project | undefined;
  active: boolean;
  coreTokens: Token[];
  fullTokens: Token[];
};

function buildLexicon(task: Task, project: Project | undefined): TaskLexicon {
  const coreText = [
    task.titulo,
    task.descripcion,
    ...(task.notas_temporales ?? []).map((note) => note.texto),
  ]
    .filter(Boolean)
    .join(' ');
  const fullText = [coreText, project?.nombre, project?.cliente, project?.descripcion]
    .filter(Boolean)
    .join(' ');
  return {
    task,
    project,
    active: !task.eliminado_en && !task.archivado_en && !project?.archivado_en,
    coreTokens: topicTokens(coreText),
    fullTokens: topicTokens(fullText),
  };
}

function detectTaskMismatches(
  entries: readonly TimeEntry[],
  data: WorkspaceData,
  zone: string,
): TaskMismatch[] {
  const projects = new Map(data.projects.map((project) => [project.id, project]));
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const tasksByOdoo = new Map<string, Task>();
  const lexicons = new Map<string, TaskLexicon>();

  for (const task of data.tasks) {
    if (task.eliminado_en) continue;
    const project = projects.get(task.proyecto_id);
    lexicons.set(task.id, buildLexicon(task, project));
    if (task.odoo_id) tasksByOdoo.set(task.odoo_id.toUpperCase(), task);
  }
  const activeLexicons = [...lexicons.values()].filter((item) => item.active);

  const mismatches: TaskMismatch[] = [];
  for (const entry of entries) {
    // An entry without task is not a mismatch of a task but still needs one before Odoo:
    // suggest the task its description points to (Odoo id first, then shared terms).
    if (entry.tarea_id === null) {
      const description = entry.descripcion?.trim() ?? '';
      const byOdoo = mentionedOdooIds(description)
        .map((id) => tasksByOdoo.get(id))
        .find((item) => !!item && !item.archivado_en);
      let suggested: Task | null = byOdoo ?? null;
      if (!suggested) {
        const entryTokens = topicTokens(description);
        let best: { task: Task; words: number; coreHits: number } | null = null;
        for (const candidate of activeLexicons) {
          const words = overlappingWords(entryTokens, candidate.fullTokens).length;
          if (words < MIN_OTHER_TASK_MATCHES) continue;
          const coreHits = overlappingWords(entryTokens, candidate.coreTokens).length;
          if (!best || words > best.words || (words === best.words && coreHits > best.coreHits))
            best = { task: candidate.task, words, coreHits };
        }
        suggested = best?.task ?? null;
      }
      mismatches.push({
        entry,
        task: undefined,
        project: undefined,
        reasons: ['sin_tarea'],
        explanations: [
          suggested
            ? `Parte sin tarea: no se enviará a Odoo hasta asignarle una (¿«${suggested.titulo}»?).`
            : 'Parte sin tarea: no se enviará a Odoo hasta asignarle una.',
        ],
        suggestedTask: suggested,
      });
      continue;
    }
    const task = tasks.get(entry.tarea_id);
    const project = projects.get(task?.proyecto_id ?? entry.proyecto_id ?? '');
    const reasons: TaskMismatchReason[] = [];
    const explanations: string[] = [];
    let suggestedTask: Task | null = null;

    if (!task || task.eliminado_en) {
      reasons.push('tarea_no_disponible');
      explanations.push('La tarea asociada ya no existe o está eliminada.');
      mismatches.push({ entry, task, project, reasons, explanations, suggestedTask });
      continue;
    }

    if (task.archivado_en) {
      reasons.push('tarea_archivada');
      const archivedDate = localIsoDate(task.archivado_en, zone);
      explanations.push(
        archivedDate
          ? `La tarea «${task.titulo}» está archivada desde el ${archivedDate}.`
          : `La tarea «${task.titulo}» está archivada.`,
      );
    }

    if (project?.archivado_en) {
      reasons.push('proyecto_archivado');
      const archivedDate = localIsoDate(project.archivado_en, zone);
      explanations.push(
        archivedDate
          ? `El proyecto «${project.nombre}» está archivado desde el ${archivedDate}.`
          : `El proyecto «${project.nombre}» está archivado.`,
      );
    }

    if (task.estado === 'completada') {
      const entryStartMs = Date.parse(entry.inicio_en);
      const updatedMs = task.actualizado_en ? Date.parse(task.actualizado_en) : NaN;
      if (
        !Number.isFinite(updatedMs) ||
        (Number.isFinite(entryStartMs) && entryStartMs > updatedMs)
      ) {
        reasons.push('tarea_completada');
        const closedDate = localIsoDate(task.actualizado_en, zone);
        explanations.push(
          closedDate
            ? `La tarea figura como completada antes de este parte (actualizada el ${closedDate}).`
            : 'La tarea figura como completada.',
        );
      }
    }

    if (entry.proyecto_id && task.proyecto_id && entry.proyecto_id !== task.proyecto_id) {
      reasons.push('proyecto_distinto');
      explanations.push('El proyecto registrado en el parte no coincide con el de su tarea.');
    }

    const description = entry.descripcion?.trim();
    if (description) {
      const ownOdoo = task.odoo_id?.toUpperCase() ?? null;
      const foreignIds = mentionedOdooIds(description).filter((id) => id !== ownOdoo);
      if (foreignIds.length > 0) {
        const refId = foreignIds[0]!;
        const target = tasksByOdoo.get(refId) ?? null;
        if (!target || target.id !== task.id) {
          reasons.push('referencia_otra_tarea');
          suggestedTask = target;
          explanations.push(
            target
              ? `La descripción cita ${refId}, que corresponde a otra tarea («${target.titulo}»).`
              : ownOdoo
                ? `La descripción cita ${refId}, distinto del id de Odoo de esta tarea (${ownOdoo}).`
                : `La descripción cita ${refId}, pero esta tarea no tiene ese id de Odoo.`,
          );
        }
      } else {
        const entryTokens = topicTokens(description);
        const ownLexicon = lexicons.get(task.id);
        const ownMatches = ownLexicon ? overlappingWords(entryTokens, ownLexicon.fullTokens) : [];
        if (entryTokens.length >= 2 && ownMatches.length === 0) {
          let best: { task: Task; words: string[]; coreHits: number } | null = null;
          for (const candidate of activeLexicons) {
            if (candidate.task.id === task.id) continue;
            const words = overlappingWords(entryTokens, candidate.fullTokens);
            if (words.length < MIN_OTHER_TASK_MATCHES) continue;
            const coreHits = overlappingWords(entryTokens, candidate.coreTokens).length;
            if (
              !best ||
              words.length > best.words.length ||
              (words.length === best.words.length && coreHits > best.coreHits)
            ) {
              best = { task: candidate.task, words, coreHits };
            }
          }
          if (best) {
            reasons.push('descripcion_otra_tarea');
            suggestedTask = best.task;
            explanations.push(
              `La descripción no coincide con «${task.titulo}» y comparte términos con «${best.task.titulo}» (${best.words.slice(0, 4).join(', ')}).`,
            );
          } else if (
            entryTokens.length >= MIN_SPECIFIC_ENTRY_TOKENS &&
            (ownLexicon?.coreTokens.length ?? 0) >= MIN_SPECIFIC_TASK_TOKENS
          ) {
            reasons.push('posible_desajuste_tema');
            explanations.push(
              `La descripción (${entryTokens.length} términos específicos) no comparte palabras clave con «${task.titulo}», su proyecto ni sus notas.`,
            );
          }
        }
      }
    }

    if (reasons.length > 0) {
      mismatches.push({ entry, task, project, reasons, explanations, suggestedTask });
    }
  }
  return mismatches;
}

function detectDateAnomalies(
  inWeekEntries: readonly TimeEntry[],
  allLiveEntries: readonly TimeEntry[],
  data: WorkspaceData,
  dates: readonly string[],
  effectiveTargets: ReadonlyMap<string, number>,
  today: string,
  nowMs: number,
  zone: string,
): DateAnomaly[] {
  const monday = dates[0]!;
  const sunday = dates[dates.length - 1]!;
  const weekDateSet = new Set(dates);
  const weekStartMs = DateTime.fromISO(monday, { zone }).startOf('day').toMillis();
  const weekEndMs = DateTime.fromISO(sunday, { zone }).startOf('day').plus({ days: 1 }).toMillis();
  const backfillCutoff = DateTime.fromISO(monday, { zone: 'UTC' })
    .minus({ days: BACKFILL_GRACE_DAYS })
    .toISODate()!;
  const futureCutoffMs = nowMs + FUTURE_TOLERANCE_SECONDS * 1000;
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const anomalies: DateAnomaly[] = [];

  for (const entry of inWeekEntries) {
    const reasons: DateAnomalyReason[] = [];
    const explanations: string[] = [];
    let absenceLabel: string | undefined;
    let durationKind: DurationKind | undefined;

    const startMs = Date.parse(entry.inicio_en);
    const endMs = entry.fin_en ? Date.parse(entry.fin_en) : null;
    const durationSeconds = entry.fin_en
      ? Number.isFinite(startMs) && Number.isFinite(endMs!)
        ? (endMs! - startMs) / 1000
        : (entry.duracion_real_segundos ?? 0)
      : Number.isFinite(startMs)
        ? Math.max(0, (nowMs - startMs) / 1000)
        : null;

    // 1. Weekend without scheduled target
    const weekday = DateTime.fromISO(entry.fecha, { zone: 'UTC' }).weekday;
    const dayTarget = effectiveTargets.get(entry.fecha) ?? 0;
    if (weekday >= 6 && dayTarget === 0) {
      const dayName = DateTime.fromISO(entry.fecha, { zone: 'UTC' })
        .setLocale('es')
        .toFormat('cccc');
      reasons.push('fin_de_semana');
      explanations.push(`Registrado en fin de semana (${dayName}) sin objetivo programado.`);
    }

    // 2. Holiday or vacation
    const wholeDayAbsences = absencesOn(data.absences ?? [], entry.fecha).filter(isWholeDayAbsence);
    if (wholeDayAbsences.length > 0) {
      absenceLabel = wholeDayAbsences
        .map((item) => `${item.tipo === 'festivo' ? 'festivo' : 'vacaciones'}: ${item.titulo}`)
        .join(', ');
      reasons.push('festivo_o_vacaciones');
      explanations.push(`Registrado en día no laborable (${absenceLabel}).`);
    }

    // 3. Future date or timestamp
    if (entry.fecha > today) {
      reasons.push('fecha_futura');
      explanations.push(`Fecha futura (${entry.fecha}; hoy es ${today}).`);
    } else if (
      (Number.isFinite(startMs) && startMs > futureCutoffMs) ||
      (endMs !== null && Number.isFinite(endMs) && endMs > futureCutoffMs)
    ) {
      reasons.push('fecha_futura');
      explanations.push('La hora de inicio o fin es posterior a la hora actual.');
    }

    // 4. Timestamp date mismatch or spilling outside the week
    const startLocal = localIsoDate(entry.inicio_en, zone);
    const endLocal =
      endMs !== null && Number.isFinite(endMs) && Number.isFinite(startMs) && endMs > startMs
        ? DateTime.fromMillis(endMs - 1, { zone }).toISODate()
        : null;
    if (startLocal && startLocal !== entry.fecha) {
      reasons.push('fuera_de_la_semana');
      explanations.push(
        `La hora de inicio cae en ${startLocal}, distinta de la fecha del parte (${entry.fecha}).`,
      );
    } else if (
      (startLocal && !weekDateSet.has(startLocal)) ||
      (endLocal && !weekDateSet.has(endLocal))
    ) {
      reasons.push('fuera_de_la_semana');
      explanations.push(`El horario del parte se sale de la semana ${monday}–${sunday}.`);
    }

    // 5. Running timer and anomalous duration
    if (!entry.fin_en) {
      reasons.push('en_curso');
      explanations.push('Parte en curso (cronómetro sin detener).');
      if (durationSeconds !== null && durationSeconds > MAX_NORMAL_ENTRY_SECONDS) {
        reasons.push('duracion_anomala');
        durationKind = 'muy_larga';
        explanations.push(
          `Cronómetro abierto desde hace más de 10 h (${formatDurationShort(durationSeconds)}).`,
        );
      }
    } else if (durationSeconds !== null) {
      if (durationSeconds <= 0) {
        reasons.push('duracion_anomala');
        durationKind = 'nula_o_negativa';
        explanations.push(`Duración nula o negativa (${Math.round(durationSeconds)} s).`);
      } else if (durationSeconds < MIN_NORMAL_ENTRY_SECONDS) {
        reasons.push('duracion_anomala');
        durationKind = 'muy_corta';
        explanations.push(`Duración muy corta (${Math.round(durationSeconds)} s, menos de 1 min).`);
      } else if (durationSeconds > MAX_NORMAL_ENTRY_SECONDS) {
        reasons.push('duracion_anomala');
        durationKind = 'muy_larga';
        explanations.push(
          `Duración inusualmente larga (${formatDurationShort(durationSeconds)}, más de 10 h).`,
        );
      }
    }

    if (reasons.length > 0) {
      anomalies.push({
        entry,
        task: entry.tarea_id === null ? undefined : tasks.get(entry.tarea_id),
        durationSeconds,
        reasons,
        explanations,
        outsideWeek: false,
        absenceLabel,
        durationKind,
      });
    }
  }

  // Outside-week suspects: entries whose `fecha` is outside [monday, sunday] yet either
  // their timestamp touches this week, or they were created during this week (not yet in
  // Odoo) with a future date (> sunday) or an unexpectedly old date (< monday - 7 days).
  for (const entry of allLiveEntries) {
    if (weekDateSet.has(entry.fecha)) continue;
    const startMs = Date.parse(entry.inicio_en);
    const endMs = entry.fin_en ? Date.parse(entry.fin_en) : nowMs;
    const touchesWeek =
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      startMs < weekEndMs &&
      endMs > weekStartMs;
    const createdMs = entry.creado_en ? Date.parse(entry.creado_en) : NaN;
    const createdThisWeek =
      Number.isFinite(createdMs) && createdMs >= weekStartMs && createdMs < weekEndMs;
    const suspiciousOutsideDate =
      createdThisWeek &&
      !entry.imputado_en_odoo &&
      (entry.fecha > sunday || entry.fecha < backfillCutoff);

    if (!touchesWeek && !suspiciousOutsideDate) continue;

    const reasons: DateAnomalyReason[] = ['fuera_de_la_semana'];
    const explanations: string[] = [];
    if (touchesWeek) {
      explanations.push(
        `Su fecha (${entry.fecha}) está fuera de la semana ${monday}–${sunday}, pero sus horas entran en ella.`,
      );
    } else if (entry.fecha > sunday) {
      explanations.push(
        `Creado durante esta semana pero fechado en una semana posterior (${entry.fecha}).`,
      );
    } else {
      explanations.push(
        `Creado durante esta semana pero con fecha de hace más de ${BACKFILL_GRACE_DAYS} días (${entry.fecha}).`,
      );
    }
    if (entry.fecha > today) {
      reasons.push('fecha_futura');
      explanations.push(`Fecha futura (${entry.fecha}; hoy es ${today}).`);
    }
    const durationSeconds = entry.fin_en
      ? Number.isFinite(startMs) && Number.isFinite(endMs)
        ? (endMs - startMs) / 1000
        : (entry.duracion_real_segundos ?? 0)
      : Number.isFinite(startMs)
        ? Math.max(0, (nowMs - startMs) / 1000)
        : null;
    anomalies.push({
      entry,
      task: entry.tarea_id === null ? undefined : tasks.get(entry.tarea_id),
      durationSeconds,
      reasons,
      explanations,
      outsideWeek: true,
    });
  }

  return anomalies;
}

function detectOverlaps(
  allLiveEntries: readonly TimeEntry[],
  weekDateSet: ReadonlySet<string>,
  weekStartMs: number,
  weekEndMs: number,
  nowMs: number,
  zone: string,
): EntryOverlap[] {
  const candidates = allLiveEntries
    .map((entry) => {
      const startMs = Date.parse(entry.inicio_en);
      const endMs = entry.fin_en ? Date.parse(entry.fin_en) : nowMs;
      return { entry, startMs, endMs };
    })
    .filter(
      (item) =>
        Number.isFinite(item.startMs) &&
        Number.isFinite(item.endMs) &&
        item.endMs > item.startMs &&
        (weekDateSet.has(item.entry.fecha) ||
          (item.startMs < weekEndMs && item.endMs > weekStartMs)),
    )
    .sort(
      (a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.entry.id.localeCompare(b.entry.id),
    );

  const overlaps: EntryOverlap[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const first = candidates[i]!;
    for (let j = i + 1; j < candidates.length; j++) {
      const second = candidates[j]!;
      if (second.startMs >= first.endMs) break;
      const overlapStart = Math.max(first.startMs, second.startMs);
      const overlapEnd = Math.min(first.endMs, second.endMs);
      const overlapSeconds = (overlapEnd - overlapStart) / 1000;
      if (overlapSeconds <= 0) continue;
      const date = DateTime.fromMillis(overlapStart, { zone }).toISODate() ?? first.entry.fecha;
      overlaps.push({ date, overlapSeconds, entries: [first.entry, second.entry] });
    }
  }
  return overlaps;
}

/**
 * Groups findings into at most one concise alert per category/reason so repeated
 * warnings never flood the user.
 */
function buildGroupedAlerts({
  thresholdPercent,
  underImputedDays,
  taskMismatches,
  dateAnomalies,
  overlaps,
  openAttendance,
  zone,
}: {
  thresholdPercent: number;
  underImputedDays: readonly UnderImputedDay[];
  taskMismatches: readonly TaskMismatch[];
  dateAnomalies: readonly DateAnomaly[];
  overlaps: readonly EntryOverlap[];
  openAttendance: readonly OpenAttendanceNotice[];
  zone: string;
}): string[] {
  const alerts: string[] = [];

  if (underImputedDays.length === 1) {
    const item = underImputedDays[0]!;
    alerts.push(
      `1 día laborable por debajo del ${thresholdPercent} % de imputación: ${shortDay(item.date)} (${formatPercentShort(item.percent)} sobre ${item.reference}).`,
    );
  } else if (underImputedDays.length > 1) {
    const detail = summarizeList(
      underImputedDays.map(
        (item) => `${shortDay(item.date)} (${formatPercentShort(item.percent)})`,
      ),
      5,
    );
    alerts.push(
      `${underImputedDays.length} días laborables por debajo del ${thresholdPercent} % de imputación: ${detail}.`,
    );
  }

  // Task mismatches grouped by reason
  const withoutTask = taskMismatches.filter((m) => m.reasons.includes('sin_tarea'));
  if (withoutTask.length === 1) {
    alerts.push(
      `1 parte sin tarea (${shortDay(withoutTask[0]!.entry.fecha)}): asígnale una con asignar_tarea antes de enviarlo a Odoo.`,
    );
  } else if (withoutTask.length > 1) {
    alerts.push(
      `${withoutTask.length} partes sin tarea (${summarizeList(withoutTask.map((m) => shortDay(m.entry.fecha)))}): asígnales una con asignar_tarea antes de enviarlos a Odoo.`,
    );
  }

  const unavailable = taskMismatches.filter((m) => m.reasons.includes('tarea_no_disponible'));
  if (unavailable.length === 1) {
    alerts.push(
      `1 parte apunta a una tarea eliminada o no disponible (${shortDay(unavailable[0]!.entry.fecha)}).`,
    );
  } else if (unavailable.length > 1) {
    alerts.push(
      `${unavailable.length} partes apuntan a tareas eliminadas o no disponibles (${summarizeList(unavailable.map((m) => shortDay(m.entry.fecha)))}).`,
    );
  }

  const archived = taskMismatches.filter(
    (m) => m.reasons.includes('tarea_archivada') || m.reasons.includes('proyecto_archivado'),
  );
  if (archived.length === 1) {
    const title = archived[0]!.task?.titulo ?? 'Tarea';
    alerts.push(
      `1 parte en una tarea o proyecto archivado («${title}», ${shortDay(archived[0]!.entry.fecha)}).`,
    );
  } else if (archived.length > 1) {
    const titles = summarizeList(archived.map((m) => `«${m.task?.titulo ?? 'Tarea'}»`));
    alerts.push(`${archived.length} partes en tareas o proyectos archivados (${titles}).`);
  }

  const completed = taskMismatches.filter((m) => m.reasons.includes('tarea_completada'));
  if (completed.length === 1) {
    const title = completed[0]!.task?.titulo ?? 'Tarea';
    alerts.push(
      `1 parte posterior al cierre de su tarea («${title}», ${shortDay(completed[0]!.entry.fecha)}).`,
    );
  } else if (completed.length > 1) {
    const titles = summarizeList(completed.map((m) => `«${m.task?.titulo ?? 'Tarea'}»`));
    alerts.push(`${completed.length} partes posteriores al cierre de su tarea (${titles}).`);
  }

  const wrongProject = taskMismatches.filter((m) => m.reasons.includes('proyecto_distinto'));
  if (wrongProject.length === 1) {
    alerts.push(
      `1 parte tiene un proyecto distinto al de su tarea («${wrongProject[0]!.task?.titulo ?? 'Tarea'}»).`,
    );
  } else if (wrongProject.length > 1) {
    alerts.push(`${wrongProject.length} partes tienen un proyecto distinto al de su tarea.`);
  }

  const foreignOdoo = taskMismatches.filter((m) => m.reasons.includes('referencia_otra_tarea'));
  if (foreignOdoo.length === 1) {
    alerts.push(
      `1 parte menciona en su descripción un id de Odoo distinto al de su tarea (${shortDay(foreignOdoo[0]!.entry.fecha)}).`,
    );
  } else if (foreignOdoo.length > 1) {
    alerts.push(
      `${foreignOdoo.length} partes mencionan en su descripción un id de Odoo distinto al de su tarea (${summarizeList(foreignOdoo.map((m) => shortDay(m.entry.fecha)))}).`,
    );
  }

  const topicOff = taskMismatches.filter(
    (m) =>
      m.reasons.includes('descripcion_otra_tarea') || m.reasons.includes('posible_desajuste_tema'),
  );
  if (topicOff.length === 1) {
    const item = topicOff[0]!;
    const suffix = item.suggestedTask ? ` — posible «${item.suggestedTask.titulo}»` : '';
    alerts.push(
      `1 parte cuya descripción no parece encajar con «${item.task?.titulo ?? 'su tarea'}» (${shortDay(item.entry.fecha)}${suffix}).`,
    );
  } else if (topicOff.length > 1) {
    alerts.push(
      `${topicOff.length} partes cuya descripción no parece encajar con su tarea (${summarizeList(topicOff.map((m) => shortDay(m.entry.fecha)))}).`,
    );
  }

  // Date & duration anomalies grouped by reason
  const weekends = dateAnomalies.filter((a) => a.reasons.includes('fin_de_semana'));
  if (weekends.length === 1) {
    alerts.push(`1 parte registrado en fin de semana (${shortDay(weekends[0]!.entry.fecha)}).`);
  } else if (weekends.length > 1) {
    alerts.push(
      `${weekends.length} partes registrados en fin de semana (${summarizeList(weekends.map((a) => shortDay(a.entry.fecha)))}).`,
    );
  }

  const holidays = dateAnomalies.filter((a) => a.reasons.includes('festivo_o_vacaciones'));
  if (holidays.length === 1) {
    const item = holidays[0]!;
    alerts.push(
      `1 parte en día no laborable (${shortDay(item.entry.fecha)}${item.absenceLabel ? ` — ${item.absenceLabel}` : ''}).`,
    );
  } else if (holidays.length > 1) {
    alerts.push(
      `${holidays.length} partes en festivo o vacaciones (${summarizeList(holidays.map((a) => shortDay(a.entry.fecha)))}).`,
    );
  }

  const future = dateAnomalies.filter((a) => a.reasons.includes('fecha_futura'));
  if (future.length === 1) {
    alerts.push(`1 parte con fecha u hora futura (${future[0]!.entry.fecha}).`);
  } else if (future.length > 1) {
    alerts.push(
      `${future.length} partes con fecha u hora futura (${summarizeList(future.map((a) => a.entry.fecha))}).`,
    );
  }

  const outside = dateAnomalies.filter((a) => a.reasons.includes('fuera_de_la_semana'));
  if (outside.length === 1) {
    alerts.push(
      `1 parte con fecha fuera de la semana o incoherente con sus horas (${outside[0]!.entry.fecha}).`,
    );
  } else if (outside.length > 1) {
    alerts.push(
      `${outside.length} partes con fecha fuera de la semana o incoherente con sus horas (${summarizeList(outside.map((a) => a.entry.fecha))}).`,
    );
  }

  const badDuration = dateAnomalies.filter((a) => a.reasons.includes('duracion_anomala'));
  if (badDuration.length === 1) {
    const item = badDuration[0]!;
    const detail =
      item.durationKind === 'nula_o_negativa'
        ? 'duración nula o negativa'
        : item.durationKind === 'muy_corta'
          ? 'menos de 1 min'
          : 'más de 10 h';
    alerts.push(`1 parte con duración anómala (${shortDay(item.entry.fecha)}: ${detail}).`);
  } else if (badDuration.length > 1) {
    const parts: string[] = [];
    const zero = badDuration.filter((a) => a.durationKind === 'nula_o_negativa').length;
    const short = badDuration.filter((a) => a.durationKind === 'muy_corta').length;
    const long = badDuration.filter((a) => a.durationKind === 'muy_larga').length;
    if (zero) parts.push(`${zero} nula/negativa`);
    if (short) parts.push(`${short} < 1 min`);
    if (long) parts.push(`${long} > 10 h`);
    alerts.push(
      `${badDuration.length} partes con duración anómala (${parts.join(', ')}; ${summarizeList(badDuration.map((a) => shortDay(a.entry.fecha)))}).`,
    );
  }

  const running = dateAnomalies.filter((a) => a.reasons.includes('en_curso'));
  if (running.length === 1) {
    const item = running[0]!;
    const since = DateTime.fromISO(item.entry.inicio_en, { zone }).toFormat('HH:mm');
    alerts.push(
      `Hay un cronómetro en marcha en «${item.task?.titulo ?? 'Tarea'}» desde las ${since}; detenlo antes de cerrar la semana.`,
    );
  } else if (running.length > 1) {
    alerts.push(`Hay ${running.length} partes en curso sin detener.`);
  }

  if (overlaps.length === 1) {
    const item = overlaps[0]!;
    alerts.push(
      `1 solape entre partes (${shortDay(item.date)}, ${formatDurationShort(item.overlapSeconds)}).`,
    );
  } else if (overlaps.length > 1) {
    alerts.push(
      `${overlaps.length} solapes entre partes (${summarizeList(overlaps.map((o) => shortDay(o.date)))}).`,
    );
  }

  if (openAttendance.length === 1) {
    const item = openAttendance[0]!;
    const since = DateTime.fromISO(item.start, { zone }).toFormat('HH:mm');
    alerts.push(
      `Hay un fichaje abierto el ${shortDay(item.date)} desde las ${since}; su duración es provisional.`,
    );
  } else if (openAttendance.length > 1) {
    alerts.push(
      `Hay ${openAttendance.length} fichajes abiertos en la semana (${summarizeList(openAttendance.map((item) => shortDay(item.date)))}).`,
    );
  }

  return alerts;
}

/**
 * Reviews the week starting at `monday` (YYYY-MM-DD) as of `nowIso` (defaults to
 * `data.serverTime`), returning structured findings and grouped alerts.
 */
export function reviewWeek(
  data: WorkspaceData,
  monday: string,
  nowIso = data.serverTime,
): WeekReview {
  const zone = data.profile.zona_horaria;
  const parsedNow = Date.parse(nowIso);
  const nowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const safeNowIso = new Date(nowMs).toISOString();
  const today = DateTime.fromISO(safeNowIso, { zone }).toISODate()!;
  const dates = weekDates(monday);
  const sunday = dates[dates.length - 1]!;
  const weekDateSet = new Set(dates);
  const weekStartMs = DateTime.fromISO(monday, { zone }).startOf('day').toMillis();
  const weekEndMs = DateTime.fromISO(sunday, { zone }).startOf('day').plus({ days: 1 }).toMillis();

  const overview = buildWeekOverview(data, monday, today, safeNowIso);
  const thresholds = readImputationThresholds(data.profile.preferencias ?? {});
  const thresholdPercent = thresholds.verdeDesde;

  const overviewByDate = new Map(overview.days.map((day) => [day.date, day]));
  const sheetByDate = new Map(overview.timesheetDays.map((day) => [day.date, day]));
  const effectiveTargets = new Map<string, number>();

  for (const reportDay of overview.reportDays) {
    const targetSeconds = reportDay.jornada
      ? reportDay.targetSeconds
      : Math.max(0, reportDay.plannedTargetSeconds - reportDay.personalSeconds);
    effectiveTargets.set(reportDay.date, targetSeconds);
  }

  const liveEntries = data.entries.filter((entry) => !entry.eliminado_en);
  const inWeekEntries = liveEntries
    .filter((entry) => weekDateSet.has(entry.fecha))
    .sort((a, b) => a.inicio_en.localeCompare(b.inicio_en) || a.id.localeCompare(b.id));

  // 1. Task fit heuristics
  const taskMismatches = detectTaskMismatches(inWeekEntries, data, zone);

  // 2. Date, duration & overlap anomalies
  const dateAnomalies = detectDateAnomalies(
    inWeekEntries,
    liveEntries,
    data,
    dates,
    effectiveTargets,
    today,
    nowMs,
    zone,
  );
  const overlaps = detectOverlaps(liveEntries, weekDateSet, weekStartMs, weekEndMs, nowMs, zone);

  // 3. Workdays below imputation threshold (default 90 %)
  const underImputedDays: UnderImputedDay[] = [];
  for (const reportDay of overview.reportDays) {
    if (reportDay.isFuture) continue;
    const hasWholeDayAbsence = reportDay.absences.some(isWholeDayAbsence);
    if (hasWholeDayAbsence) continue;

    const weekday = DateTime.fromISO(reportDay.date, { zone: 'UTC' }).weekday;
    const targetSeconds = effectiveTargets.get(reportDay.date) ?? 0;
    const workedSeconds = reportDay.workedSeconds;
    const isWorkday = targetSeconds > 0 || (weekday <= 5 && workedSeconds > 0);
    if (!isWorkday) continue;

    const overviewDay = overviewByDate.get(reportDay.date);
    const sheetDay = sheetByDate.get(reportDay.date);
    const imputedSeconds = overviewDay?.imputedSeconds ?? sheetDay?.loggedSeconds ?? 0;
    const reference: 'fichaje' | 'objetivo' = workedSeconds > 0 ? 'fichaje' : 'objetivo';
    const referenceSeconds = workedSeconds > 0 ? workedSeconds : targetSeconds;
    if (referenceSeconds <= 0) continue;

    const percent = (imputedSeconds * 100) / referenceSeconds;
    if (percent + 1e-9 < thresholdPercent) {
      const neededSeconds = (referenceSeconds * thresholdPercent) / 100;
      const name = reportDay.name[0]!.toLocaleUpperCase('es') + reportDay.name.slice(1);
      underImputedDays.push({
        date: reportDay.date,
        name,
        targetSeconds,
        workedSeconds,
        imputedSeconds,
        reference,
        referenceSeconds,
        percent,
        targetPercent: targetSeconds > 0 ? (imputedSeconds * 100) / targetSeconds : null,
        missingForThresholdSeconds: Math.max(0, neededSeconds - imputedSeconds),
        provisional: overviewDay?.provisional ?? false,
        runningTimer: (sheetDay?.groups ?? []).some((group) => group.running.length > 0),
      });
    }
  }

  const openAttendance: OpenAttendanceNotice[] = [];
  for (const day of overview.days) {
    for (const record of day.attendance) {
      if (record.provisional) {
        openAttendance.push({ id: record.id, date: day.date, start: record.start });
      }
    }
  }

  const alerts = buildGroupedAlerts({
    thresholdPercent,
    underImputedDays,
    taskMismatches,
    dateAnomalies,
    overlaps,
    openAttendance,
    zone,
  });

  const weekTargetSeconds = [...effectiveTargets.values()].reduce((sum, value) => sum + value, 0);
  const pendingOdooEntries = inWeekEntries.filter(
    (entry) => !!entry.fin_en && !entry.imputado_en_odoo,
  ).length;
  const hasRunningTimer = inWeekEntries.some((entry) => !entry.fin_en);

  const criteria = [
    'Encaje con la tarea: avisa si la tarea o su proyecto están archivados o eliminados, si el parte empieza tras marcar la tarea como completada, si el proyecto del parte no coincide con el de la tarea, si la descripción menciona otro id de Odoo, si comparte ≥2 términos específicos con otra tarea activa sin compartir ninguno con la suya, o si una descripción detallada (≥3 términos específicos) no coincide con la tarea, su proyecto ni sus notas (solo en tareas con ≥2 términos propios).',
    `Fechas, duraciones y solapes: revisa partes en fin de semana sin objetivo programado, en festivos o vacaciones, en fechas u horas futuras, con fecha fuera de la semana o incoherente con sus horas (incluidos partes sin imputar creados esta semana con fecha posterior al domingo o de hace más de ${BACKFILL_GRACE_DAYS} días), duraciones nulas/negativas, menores de 1 min o mayores de 10 h, cronómetros en marcha y solapes entre partes.`,
    `Imputación diaria: comprueba los días laborables hasta hoy frente al umbral del ${thresholdPercent} % (umbrales_imputacion.verdeDesde, 90 % por defecto) sobre el tiempo fichado; si un día laborable no tiene fichaje, usa el objetivo de la jornada o de la configuración semanal descontando asuntos propios.`,
  ];

  return {
    monday,
    sunday,
    today,
    zone,
    thresholdPercent,
    readyToClose: alerts.length === 0,
    summary: {
      targetSeconds: weekTargetSeconds,
      workedSeconds: overview.total.workedSeconds,
      imputedSeconds: overview.total.imputedSeconds,
      imputedPercent: overview.total.imputedPercent,
      reviewedEntries: inWeekEntries.length,
      pendingOdooEntries,
      hasRunningTimer,
      hasOpenAttendance: openAttendance.length > 0,
    },
    alerts,
    taskMismatches,
    dateAnomalies,
    overlaps,
    underImputedDays,
    openAttendance,
    criteria,
  };
}
