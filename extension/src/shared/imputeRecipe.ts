// "Teach Chambapp to log time here": the steps a person takes on a task page to log a
// timesheet line (open a tab, press "Log work", type the date, the description and the
// hours, pick an option, save), recorded once with content/impute-recorder.ts and played
// back by content/impute-runner.ts for each send. Pure functions only.
import { DATE_FORMATS, formatOdooDate } from './automation.ts';
import type { DateFormat } from './automation.ts';
import { parseFingerprint } from './elementFingerprint.ts';
import type { ElementFingerprint } from './elementFingerprint.ts';

/** Values of a timesheet line the recipe types into the page. */
export const IMPUTE_VALUES = ['date', 'description', 'hours'] as const;
export type ImputeValue = (typeof IMPUTE_VALUES)[number];

export const IMPUTE_VALUE_LABELS: Record<ImputeValue, string> = {
  date: 'Fecha',
  description: 'Descripción',
  hours: 'Horas',
};

/**
 * How the app wants the hours: `clock` 02:30, `decimal` 2.5, `decimal-comma` 2,5,
 * `minutes` 150, `jira` 2h 30m.
 */
export const HOURS_FORMATS = ['clock', 'decimal', 'decimal-comma', 'minutes', 'jira'] as const;
export type HoursFormat = (typeof HOURS_FORMATS)[number];

/**
 * Where an element is: a CSS selector and, as fallbacks, its text and its label. The
 * fingerprint (its HTML and surroundings) tells it apart from elements with the same
 * text; recipes taught before 0.14 have none.
 */
export type ImputeTarget = {
  selector: string;
  /** Visible text of a button, tab or link ("Log work"), '' for inputs. */
  text: string;
  /** Label next to an input ("Fecha"), '' when there is none. */
  label: string;
  fingerprint?: ElementFingerprint;
};

export type ImputeStep =
  | { kind: 'click'; target: ImputeTarget }
  | { kind: 'fill'; target: ImputeTarget; value: ImputeValue }
  | { kind: 'choose'; target: ImputeTarget; option: string; optionText: string }
  | { kind: 'save'; target: ImputeTarget };

export type ImputeRecipe = {
  steps: ImputeStep[];
  dateFormat: DateFormat;
  hoursFormat: HoursFormat;
  updatedAt: number;
};

/** What a recipe needs to log one line. */
export type ImputeLine = {
  /** yyyy-mm-dd */
  fecha: string;
  descripcion: string;
  minutos: number;
};

export const MAX_RECIPE_STEPS = 20;
const MAX_SELECTOR = 600;
const MAX_TEXT = 80;

/** Hours written the way the app accepts them. */
export function formatHours(minutes: number, format: HoursFormat): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  switch (format) {
    case 'clock':
      return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
    case 'minutes':
      return String(total);
    case 'jira':
      return [hours ? `${hours}h` : '', rest ? `${rest}m` : ''].filter(Boolean).join(' ') || '0m';
    default: {
      const decimal = String(Math.round((total / 60) * 100) / 100);
      return format === 'decimal-comma' ? decimal.replace('.', ',') : decimal;
    }
  }
}

/** Example shown while recording, so the user sees what will be typed. */
export const HOURS_EXAMPLES: Record<HoursFormat, string> = {
  clock: formatHours(150, 'clock'),
  decimal: formatHours(150, 'decimal'),
  'decimal-comma': formatHours(150, 'decimal-comma'),
  minutes: `${formatHours(150, 'minutes')} (minutos)`,
  jira: formatHours(150, 'jira'),
};

/** The text a fill step types for a line. */
export function recipeValue(
  value: ImputeValue,
  line: ImputeLine,
  recipe: Pick<ImputeRecipe, 'dateFormat' | 'hoursFormat'>,
): string {
  if (value === 'date') return formatOdooDate(line.fecha, recipe.dateFormat);
  if (value === 'hours') return formatHours(line.minutos, recipe.hoursFormat);
  return line.descripcion;
}

/** Minutes read back from what the app shows in an hours field, in any common format. */
export function readMinutes(text: string): number | null {
  const value = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (!value) return null;
  const clock = /^(\d+):([0-5]\d)$/.exec(value);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const decimal = /^(\d+(?:[.,]\d+)?)$/.exec(value);
  const jira = /^(?:(\d+(?:[.,]\d+)?)\s*h)?\s*(?:(\d+)\s*m)?$/.exec(value);
  if (decimal) return Math.round(Number(decimal[1]!.replace(',', '.')) * 60);
  if (jira && (jira[1] || jira[2]))
    return Math.round(Number((jira[1] ?? '0').replace(',', '.')) * 60) + Number(jira[2] ?? 0);
  return null;
}

/** Whether the value the page holds is the one typed (dates and hours compared loosely). */
export function sameTyped(value: ImputeValue, typed: string, shown: string, minutes?: number) {
  const clean = (text: string) => text.replace(/\s+/g, ' ').trim();
  if (value === 'hours') {
    const read = readMinutes(shown);
    return read !== null && read === (minutes ?? readMinutes(typed));
  }
  return clean(typed) === clean(shown);
}

/** A sentence for each step, for the recorder and the options page. */
export function describeStep(step: ImputeStep): string {
  const where = step.target.text || step.target.label;
  switch (step.kind) {
    case 'click':
      return where ? `Pulsar «${where}»` : 'Pulsar un botón';
    case 'fill':
      return `Escribir ${IMPUTE_VALUE_LABELS[step.value].toLowerCase()}${
        step.target.label ? ` en «${step.target.label}»` : ''
      }`;
    case 'choose':
      return `Elegir «${step.optionText || step.option}»${where ? ` en «${where}»` : ''}`;
    default:
      return where ? `Guardar con «${where}»` : 'Guardar';
  }
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max;

function parseTarget(value: unknown): ImputeTarget | null {
  if (!value || typeof value !== 'object') return null;
  const target = value as Record<string, unknown>;
  if (!isText(target.selector, MAX_SELECTOR) || !target.selector.trim()) return null;
  const short = (text: unknown) =>
    typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) : '';
  const fingerprint = parseFingerprint(target.fingerprint);
  return {
    selector: target.selector,
    text: short(target.text),
    label: short(target.label),
    ...(fingerprint ? { fingerprint } : {}),
  };
}

function parseStep(value: unknown): ImputeStep | null {
  if (!value || typeof value !== 'object') return null;
  const step = value as Record<string, unknown>;
  const target = parseTarget(step.target);
  if (!target) return null;
  switch (step.kind) {
    case 'click':
    case 'save':
      return { kind: step.kind, target };
    case 'fill':
      return IMPUTE_VALUES.includes(step.value as ImputeValue)
        ? { kind: 'fill', target, value: step.value as ImputeValue }
        : null;
    case 'choose':
      return isText(step.option, 200)
        ? {
            kind: 'choose',
            target,
            option: step.option,
            optionText: isText(step.optionText, MAX_TEXT) ? step.optionText : '',
          }
        : null;
    default:
      return null;
  }
}

/** First problem of a recipe for the user, or null when it can log a line. */
export function recipeProblem(steps: readonly ImputeStep[]): string | null {
  if (!steps.length) return 'La receta no tiene pasos.';
  if (steps.length > MAX_RECIPE_STEPS) return `Una receta admite hasta ${MAX_RECIPE_STEPS} pasos.`;
  const saves = steps.filter((step) => step.kind === 'save').length;
  if (saves !== 1 || steps.at(-1)!.kind !== 'save')
    return 'El último paso tiene que ser pulsar Guardar.';
  const filled = new Set(steps.flatMap((step) => (step.kind === 'fill' ? [step.value] : [])));
  if (!filled.has('hours')) return 'Falta escribir las horas.';
  if (!filled.has('description')) return 'Falta escribir la descripción.';
  return null;
}

/** A stored or received recipe, checked field by field; null when it cannot be used. */
export function parseImputeRecipe(value: unknown): ImputeRecipe | null {
  if (!value || typeof value !== 'object') return null;
  const recipe = value as Record<string, unknown>;
  if (!Array.isArray(recipe.steps) || recipe.steps.length > MAX_RECIPE_STEPS) return null;
  const steps: ImputeStep[] = [];
  for (const raw of recipe.steps) {
    const step = parseStep(raw);
    if (!step) return null;
    steps.push(step);
  }
  if (recipeProblem(steps)) return null;
  return {
    steps,
    dateFormat: DATE_FORMATS.includes(recipe.dateFormat as DateFormat)
      ? (recipe.dateFormat as DateFormat)
      : 'dmy',
    hoursFormat: HOURS_FORMATS.includes(recipe.hoursFormat as HoursFormat)
      ? (recipe.hoursFormat as HoursFormat)
      : 'clock',
    updatedAt: typeof recipe.updatedAt === 'number' ? recipe.updatedAt : 0,
  };
}

/**
 * How many times the description shows in a page's text (inputs excluded). The check after
 * saving: one more than before means the line was stored.
 */
export function countOccurrences(text: string, description: string): number {
  const haystack = text.replace(/\s+/g, ' ');
  const needle = description.replace(/\s+/g, ' ').trim();
  if (!needle) return 0;
  let count = 0;
  for (
    let index = haystack.indexOf(needle);
    index >= 0;
    index = haystack.indexOf(needle, index + needle.length)
  )
    count += 1;
  return count;
}
