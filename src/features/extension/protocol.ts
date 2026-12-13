/**
 * Messages between the Chambapp web app and the browser extension.
 *
 * The page talks to the extension through `window.postMessage` with its own
 * origin as target; the extension's bridge script relays to the service worker.
 * Both sides validate every message with the functions below.
 */
import { isHeraRequestsSnapshot } from './heraRequests.ts';
import { isAssigneeList, isOwner } from '../../domain/taskOwner.ts';
import type { HeraRequestsSnapshot } from './heraRequests.ts';
import { REMINDER_KINDS, isLedgerState } from '../../domain/reminders.ts';
import type { LedgerState, Reminder, ReminderScope } from '../../domain/reminders.ts';
import { isTaskDescription } from '../../domain/taskDescription.ts';
import { validAnalyticAccount } from '../../domain/odoo.ts';
import type { AnalyticAccount } from '../../domain/odoo.ts';

export const APP_SOURCE = 'chambapp-app';
export const EXTENSION_SOURCE = 'chambapp-extension';

/** Odoo only accepts whole minutes; anything above this needs an extra confirmation. */
export const LONG_ODOO_MINUTES = 5 * 60;
export const MAX_ODOO_MINUTES = 24 * 60;
export const MAX_ODOO_DESCRIPTION = 1000;
export const MAX_ODOO_ENTRIES = 1000;

export type OdooEntryRef = { id: string; version: number };

export const ODOO_SYNC_CAPABILITY = 'odoo-sync';
export const RECIPES_CAPABILITY = 'recetas';
export const MAX_RECIPES_JSON_LENGTH = 2 * 1024 * 1024;
export type RecipeItemKind = 'site-fields' | 'site-imputation' | 'odoo-assigned' | 'odoo-closed';
export type RecipeConflictResolution = 'keep' | 'replace';
export type RecipeItemStatus = 'new' | 'conflict' | 'unchanged';
export type PortableRecipesErrorCode =
  | 'FILE_TOO_LARGE'
  | 'INVALID_JSON'
  | 'INVALID_FORMAT'
  | 'UNSUPPORTED_VERSION'
  | 'NEWER_VERSION'
  | 'INVALID_SCHEMA'
  | 'EMPTY_RECIPES'
  | 'TOO_MANY_SITES';
export type RecipeItemMetrics = {
  count: number;
  extra?: boolean;
};
export type RecipeImportItem = {
  id: string;
  kind: RecipeItemKind;
  origin: string;
  name: string;
  status: RecipeItemStatus;
  incoming: RecipeItemMetrics;
  existing?: RecipeItemMetrics;
};
export type RecipesInventory = {
  taskSites: number;
  imputations: number;
  odooAssigned: number;
  odooClosed: number;
  total: number;
};
export type RecipesPreview = {
  exportedAt: string;
  items: RecipeImportItem[];
  newCount: number;
  conflictCount: number;
  unchangedCount: number;
  missingPermissionOrigins: string[];
};
export type RecipesApplyResult = {
  added: number;
  replaced: number;
  kept: number;
  unchanged: number;
  missingPermissionOrigins: string[];
};
export type OdooSyncAction = 'import-assigned' | 'close-done';
export type OdooSyncRequest = {
  requestId: string;
  userId: string;
  generation: string | null;
  action: OdooSyncAction;
};
export type OdooSyncProgress =
  | { phase: 'preparing' }
  | { phase: 'listing'; page: number }
  | { phase: 'reviewing'; current: number; total: number };
export type OdooSyncResult = {
  imported: string[];
  existing: number;
  closed: string[];
  errors: { task: string; message: string }[];
  error: string;
};

/** One timesheet line to create in Odoo for a group of entries of one task and day. */
export type OdooRequest = {
  requestId: string;
  userId: string;
  taskId: string;
  taskVersion: number;
  /** ISO date of the entries (YYYY-MM-DD). */
  fecha: string;
  odooUrl: string;
  descripcion: string;
  minutos: number;
  /** `minutos` as HH:MM, the format typed into Odoo. */
  horasFormato: string;
  confirmLong: boolean;
  partes: OdooEntryRef[];
  /** Where the task and its entries are stored; absent means the cloud (older apps). */
  origen?: 'nube' | 'local';
};

/**
 * What the extension may ask a Chambapp tab about the data kept in that browser
 * (Plan 11). Only a tab of the same account with its local data open answers.
 */
export type LocalOperation =
  | { kind: 'listar'; odooSync?: boolean }
  | {
      kind: 'crear-tarea';
      tarea: Partial<AnalyticAccount> & {
        proyecto_id: string;
        titulo: string;
        odoo_id: string | null;
        odoo_url: string | null;
        /** Absent in older extensions. */
        estimacion_minutos?: number | null;
        /** Markdown; absent in older extensions. */
        descripcion?: string | null;
        /** Owner (null: the user) and Odoo assignees; absent in older extensions. */
        responsable?: string | null;
        asignados?: string[];
      };
    }
  | { kind: 'crear-proyecto'; nombre: string }
  | { kind: 'completar-tarea-odoo'; taskId: string; version: number }
  | ({ kind: 'cuenta-tarea-odoo'; taskId: string; version: number } & AnalyticAccount)
  | { kind: 'cargar'; taskId: string; partIds: string[] }
  | { kind: 'imputar'; partes: OdooEntryRef[] };

export type QueueStatus =
  'pending' | 'processing' | 'success' | 'error' | 'uncertain' | 'sent-unmarked';

/** What the app sees of a queued request: never descriptions or URLs. */
export type QueueSummaryItem = {
  requestId: string;
  taskId: string;
  entryIds: string[];
  status: QueueStatus;
  error: string;
};

export type QueueAction = 'retry' | 'discard' | 'confirm-created' | 'confirm-not-created';

/** Capability of an extension that shows the reminders as system notifications (PR 3). */
export const REMINDERS_CAPABILITY = 'recordatorios';
export type ReminderAction = 'done' | 'snooze';
export const MAX_REMINDERS = 8;

export type AppMessage =
  | { source: typeof APP_SOURCE; type: 'ping' }
  | {
      source: typeof APP_SOURCE;
      type: 'hera-requests-get';
      userId: string;
      generation: string | null;
    }
  | {
      source: typeof APP_SOURCE;
      type: 'local-reply';
      requestId: string;
      ok: boolean;
      error: string;
      data?: unknown;
    }
  | { source: typeof APP_SOURCE; type: 'send-odoo'; request: OdooRequest }
  | ({ source: typeof APP_SOURCE; type: 'odoo-sync' } & OdooSyncRequest)
  | { source: typeof APP_SOURCE; type: 'queue-action'; requestId: string; action: QueueAction }
  | {
      source: typeof APP_SOURCE;
      type: 'reminders-due';
      scope: ReminderScope;
      reminders: Reminder[];
    }
  | {
      source: typeof APP_SOURCE;
      type: 'reminder-action';
      scope: ReminderScope;
      reminderId: string;
      action: ReminderAction;
    }
  | { source: typeof APP_SOURCE; type: 'recipes-summary'; requestId: string }
  | { source: typeof APP_SOURCE; type: 'recipes-export'; requestId: string }
  | { source: typeof APP_SOURCE; type: 'recipes-preview'; requestId: string; rawJson: string }
  | {
      source: typeof APP_SOURCE;
      type: 'recipes-import';
      requestId: string;
      rawJson: string;
      resolutions: Record<string, RecipeConflictResolution>;
    };

export type ExtensionHello = {
  version: string;
  userId: string | null;
  odooOrigin: string | null;
  /** Features of this extension (absent in 0.8.0 and older). */
  capabilities?: string[];
  /** Whether it may show system notifications. */
  notifications?: boolean;
};

export type ExtensionMessage =
  | ({ source: typeof EXTENSION_SOURCE; type: 'hello' } & ExtensionHello)
  | { source: typeof EXTENSION_SOURCE; type: 'queue'; items: QueueSummaryItem[] }
  | ({ source: typeof EXTENSION_SOURCE; type: 'hera-requests' } & HeraRequestsSnapshot & {
        userId: string;
        generation: string | null;
      })
  | { source: typeof EXTENSION_SOURCE; type: 'hera-requests-changed' }
  | { source: typeof EXTENSION_SOURCE; type: 'workspace-changed' }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'odoo-sync-progress';
      requestId: string;
      progress: OdooSyncProgress;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'odoo-sync-result';
      requestId: string;
      result: OdooSyncResult;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'local-request';
      requestId: string;
      userId: string;
      op: LocalOperation;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'reminders-state';
      /** Ledger states of the reminders the app sent, by reminder id. */
      states: Record<string, LedgerState>;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'send-result';
      requestId: string;
      ok: boolean;
      error: string;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'recipes-summary-result';
      requestId: string;
      ok: boolean;
      error: string;
      inventory?: RecipesInventory;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'recipes-export-result';
      requestId: string;
      ok: boolean;
      error: string;
      json?: string;
      filename?: string;
      inventory?: RecipesInventory;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'recipes-preview-result';
      requestId: string;
      ok: boolean;
      error: string;
      errorCode?: PortableRecipesErrorCode;
      errorDetail?: string;
      preview?: RecipesPreview;
    }
  | {
      source: typeof EXTENSION_SOURCE;
      type: 'recipes-import-result';
      requestId: string;
      ok: boolean;
      error: string;
      errorCode?: PortableRecipesErrorCode;
      errorDetail?: string;
      result?: RecipesApplyResult;
      inventory?: RecipesInventory;
    };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const queueStatuses: readonly QueueStatus[] = [
  'pending',
  'processing',
  'success',
  'error',
  'uncertain',
  'sent-unmarked',
];
const queueActions: readonly QueueAction[] = [
  'retry',
  'discard',
  'confirm-created',
  'confirm-not-created',
];
const recipeItemKinds: readonly RecipeItemKind[] = [
  'site-fields',
  'site-imputation',
  'odoo-assigned',
  'odoo-closed',
];
const recipeItemStatuses: readonly RecipeItemStatus[] = ['new', 'conflict', 'unchanged'];
const recipeErrorCodes: readonly PortableRecipesErrorCode[] = [
  'FILE_TOO_LARGE',
  'INVALID_JSON',
  'INVALID_FORMAT',
  'UNSUPPORTED_VERSION',
  'NEWER_VERSION',
  'INVALID_SCHEMA',
  'EMPTY_RECIPES',
  'TOO_MANY_SITES',
];

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && uuidPattern.test(value);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const isVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Whole minutes as Odoo's "HH:MM" time widget expects them. */
export function formatHoursMinutes(minutes: number): string {
  const total = Math.max(0, Math.floor(minutes));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Seconds to send to Odoo: always rounded up to the next whole minute. */
export function odooMinutes(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  // Whole microseconds, the database precision (like groupRounding): float noise such as
  // 120.00000001 s stays two minutes, while 60.000001 s is a real extra microsecond.
  return Math.ceil(Math.round(seconds * 1e6) / 60e6);
}

/** First problem of a request, worded for the user; null when it is well formed. */
export function odooRequestProblem(value: unknown): string | null {
  if (!isRecord(value)) return 'La solicitud no es válida.';
  const request = value;
  if (!isUuid(request.requestId) || !isUuid(request.userId) || !isUuid(request.taskId))
    return 'La solicitud no identifica la cuenta o la tarea.';
  if (!isVersion(request.taskVersion)) return 'La versión de la tarea no es válida.';
  if (!isIsoDate(request.fecha)) return 'La fecha del parte no es válida.';
  if (typeof request.odooUrl !== 'string' || !request.odooUrl)
    return 'La tarea no tiene enlace de Odoo.';
  try {
    const url = new URL(request.odooUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      return 'El enlace de Odoo no es válido.';
  } catch {
    return 'El enlace de Odoo no es válido.';
  }
  if (typeof request.descripcion !== 'string' || !request.descripcion.trim())
    return 'Falta la descripción del parte.';
  if ([...request.descripcion].length > MAX_ODOO_DESCRIPTION)
    return `La descripción admite hasta ${MAX_ODOO_DESCRIPTION} caracteres.`;
  if (
    typeof request.minutos !== 'number' ||
    !Number.isSafeInteger(request.minutos) ||
    request.minutos < 1 ||
    request.minutos > MAX_ODOO_MINUTES
  )
    return 'El tiempo debe estar entre 1 minuto y 24 horas.';
  if (request.horasFormato !== formatHoursMinutes(request.minutos))
    return 'El tiempo en HH:MM no coincide con los minutos.';
  if (typeof request.confirmLong !== 'boolean') return 'Falta la confirmación de horas.';
  if (request.origen !== undefined && request.origen !== 'nube' && request.origen !== 'local')
    return 'La solicitud no indica dónde están los partes.';
  if (request.minutos > LONG_ODOO_MINUTES && !request.confirmLong)
    return 'El parte supera las 5 horas y requiere confirmación.';
  if (!Array.isArray(request.partes) || !request.partes.length)
    return 'Selecciona al menos un parte.';
  if (request.partes.length > MAX_ODOO_ENTRIES)
    return `Demasiados partes para imputarlos juntos (máx. ${MAX_ODOO_ENTRIES}).`;
  const ids = new Set<string>();
  for (const part of request.partes) {
    if (!isRecord(part) || !isUuid(part.id) || !isVersion(part.version))
      return 'Algún parte no es válido.';
    if (ids.has(part.id)) return 'Hay partes repetidos.';
    ids.add(part.id);
  }
  return null;
}

export function isOdooRequest(value: unknown): value is OdooRequest {
  return odooRequestProblem(value) === null;
}

/** Copy with only the known fields (drops anything extra a page might add). */
export function cleanOdooRequest(request: OdooRequest): OdooRequest {
  return {
    requestId: request.requestId,
    userId: request.userId,
    taskId: request.taskId,
    taskVersion: request.taskVersion,
    fecha: request.fecha,
    odooUrl: request.odooUrl,
    descripcion: request.descripcion,
    minutos: request.minutos,
    horasFormato: request.horasFormato,
    confirmLong: request.confirmLong,
    partes: request.partes.map((part) => ({ id: part.id, version: part.version })),
    origen: request.origen === 'local' ? 'local' : 'nube',
  };
}

const isEntryRefs = (value: unknown) =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.length <= MAX_ODOO_ENTRIES &&
  value.every((part) => isRecord(part) && isUuid(part.id) && isVersion(part.version));

const isNullableText = (value: unknown, max: number) =>
  value === null || (typeof value === 'string' && value.length <= max);

const reminderIdPattern = /^(salida|sin-imputar|semana|cronometro):\d{4}-\d{2}-\d{2}$/;
const isShortText = (value: unknown, max: number) =>
  typeof value === 'string' && value.length > 0 && value.length <= max;

export const isReminderId = (value: unknown): value is string =>
  typeof value === 'string' && reminderIdPattern.test(value);

export function isReminderScope(value: unknown): value is ReminderScope {
  return (
    isRecord(value) &&
    (value.backend === 'nube' || value.backend === 'local') &&
    isShortText(value.account, 128) &&
    isNullableText(value.generation, 128)
  );
}

export function isReminder(value: unknown): value is Reminder {
  return (
    isRecord(value) &&
    isReminderId(value.id) &&
    typeof value.kind === 'string' &&
    (REMINDER_KINDS as readonly string[]).includes(value.kind) &&
    value.id === `${value.kind}:${value.date}` &&
    isIsoDate(value.date) &&
    isShortText(value.title, 120) &&
    isShortText(value.body, 300)
  );
}

export function isLocalOperation(value: unknown): value is LocalOperation {
  if (!isRecord(value)) return false;
  switch (value.kind) {
    case 'listar':
      return value.odooSync === undefined || typeof value.odooSync === 'boolean';
    case 'crear-tarea': {
      const task = value.tarea;
      return (
        isRecord(task) &&
        isUuid(task.proyecto_id) &&
        typeof task.titulo === 'string' &&
        task.titulo.trim().length > 0 &&
        [...task.titulo].length <= 300 &&
        isNullableText(task.odoo_id, 64) &&
        validAnalyticAccount(task.cuenta_analitica, task.codigo_cuenta_analitica) &&
        isNullableText(task.odoo_url, 2048) &&
        (task.estimacion_minutos === undefined ||
          task.estimacion_minutos === null ||
          (typeof task.estimacion_minutos === 'number' &&
            Number.isSafeInteger(task.estimacion_minutos) &&
            task.estimacion_minutos >= 0 &&
            task.estimacion_minutos <= 1_000_000)) &&
        (task.descripcion === undefined || isTaskDescription(task.descripcion)) &&
        (task.responsable === undefined || isOwner(task.responsable)) &&
        (task.asignados === undefined || isAssigneeList(task.asignados))
      );
    }
    case 'crear-proyecto':
      return (
        typeof value.nombre === 'string' &&
        value.nombre.trim().length > 0 &&
        [...value.nombre].length <= 200
      );
    case 'cargar':
      return (
        isUuid(value.taskId) &&
        Array.isArray(value.partIds) &&
        value.partIds.length <= MAX_ODOO_ENTRIES &&
        value.partIds.every(isUuid)
      );
    case 'imputar':
      return isEntryRefs(value.partes);
    case 'completar-tarea-odoo':
      return isUuid(value.taskId) && isVersion(value.version);
    case 'cuenta-tarea-odoo':
      return (
        isUuid(value.taskId) &&
        isVersion(value.version) &&
        value.cuenta_analitica !== undefined &&
        value.codigo_cuenta_analitica !== undefined &&
        validAnalyticAccount(value.cuenta_analitica, value.codigo_cuenta_analitica)
      );
    default:
      return false;
  }
}

export function isAppMessage(value: unknown): value is AppMessage {
  if (!isRecord(value) || value.source !== APP_SOURCE) return false;
  if (value.type === 'ping') return true;
  if (value.type === 'hera-requests-get')
    return isUuid(value.userId) && isNullableText(value.generation, 128);
  if (value.type === 'local-reply')
    return (
      isUuid(value.requestId) && typeof value.ok === 'boolean' && typeof value.error === 'string'
    );
  if (value.type === 'send-odoo') return isOdooRequest(value.request);
  if (value.type === 'odoo-sync')
    return (
      isUuid(value.requestId) &&
      isUuid(value.userId) &&
      isNullableText(value.generation, 128) &&
      (value.action === 'import-assigned' || value.action === 'close-done')
    );
  if (value.type === 'queue-action')
    return (
      isUuid(value.requestId) &&
      typeof value.action === 'string' &&
      queueActions.includes(value.action as QueueAction)
    );
  if (value.type === 'reminders-due')
    return (
      isReminderScope(value.scope) &&
      Array.isArray(value.reminders) &&
      value.reminders.length <= MAX_REMINDERS &&
      value.reminders.every(isReminder)
    );
  if (value.type === 'reminder-action')
    return (
      isReminderScope(value.scope) &&
      isReminderId(value.reminderId) &&
      (value.action === 'done' || value.action === 'snooze')
    );
  if (value.type === 'recipes-summary' || value.type === 'recipes-export')
    return isUuid(value.requestId);
  if (value.type === 'recipes-preview')
    return (
      isUuid(value.requestId) &&
      typeof value.rawJson === 'string' &&
      value.rawJson.length <= MAX_RECIPES_JSON_LENGTH + 1
    );
  if (value.type === 'recipes-import')
    return (
      isUuid(value.requestId) &&
      typeof value.rawJson === 'string' &&
      value.rawJson.length <= MAX_RECIPES_JSON_LENGTH + 1 &&
      isRecord(value.resolutions) &&
      Object.keys(value.resolutions).length <= 100 &&
      Object.entries(value.resolutions).every(
        ([key, choice]) => isShortText(key, 300) && (choice === 'keep' || choice === 'replace'),
      )
    );
  return false;
}

function isQueueSummaryItem(value: unknown): value is QueueSummaryItem {
  return (
    isRecord(value) &&
    isUuid(value.requestId) &&
    isUuid(value.taskId) &&
    Array.isArray(value.entryIds) &&
    value.entryIds.every(isUuid) &&
    typeof value.status === 'string' &&
    queueStatuses.includes(value.status as QueueStatus) &&
    typeof value.error === 'string'
  );
}

function isOdooSyncProgress(value: unknown): value is OdooSyncProgress {
  if (!isRecord(value)) return false;
  if (value.phase === 'preparing') return true;
  if (value.phase === 'listing') return isVersion(value.page) && value.page > 0;
  return (
    value.phase === 'reviewing' &&
    isVersion(value.current) &&
    isVersion(value.total) &&
    value.current <= value.total
  );
}

function isOdooSyncResult(value: unknown): value is OdooSyncResult {
  const titles = (list: unknown) =>
    Array.isArray(list) && [...list].every((title) => isShortText(title, 600));
  return (
    isRecord(value) &&
    titles(value.imported) &&
    titles(value.closed) &&
    isVersion(value.existing) &&
    typeof value.error === 'string' &&
    value.error.length <= 2048 &&
    Array.isArray(value.errors) &&
    [...value.errors].every(
      (item) => isRecord(item) && isShortText(item.task, 600) && isShortText(item.message, 2048),
    )
  );
}

function isRecipesInventory(value: unknown): value is RecipesInventory {
  return (
    isRecord(value) &&
    isVersion(value.taskSites) &&
    isVersion(value.imputations) &&
    isVersion(value.odooAssigned) &&
    isVersion(value.odooClosed) &&
    isVersion(value.total)
  );
}

function isRecipeItemMetrics(value: unknown): value is RecipeItemMetrics {
  return (
    isRecord(value) &&
    isVersion(value.count) &&
    (value.extra === undefined || typeof value.extra === 'boolean')
  );
}

function isRecipeImportItem(value: unknown): value is RecipeImportItem {
  return (
    isRecord(value) &&
    isShortText(value.id, 300) &&
    typeof value.kind === 'string' &&
    recipeItemKinds.includes(value.kind as RecipeItemKind) &&
    isShortText(value.origin, 300) &&
    isShortText(value.name, 80) &&
    typeof value.status === 'string' &&
    recipeItemStatuses.includes(value.status as RecipeItemStatus) &&
    isRecipeItemMetrics(value.incoming) &&
    (value.existing === undefined || isRecipeItemMetrics(value.existing))
  );
}

function isOriginList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.length <= 40 && value.every((origin) => isShortText(origin, 300))
  );
}

function isRecipesPreview(value: unknown): value is RecipesPreview {
  return (
    isRecord(value) &&
    isShortText(value.exportedAt, 64) &&
    Array.isArray(value.items) &&
    value.items.length <= 100 &&
    value.items.every(isRecipeImportItem) &&
    isVersion(value.newCount) &&
    isVersion(value.conflictCount) &&
    isVersion(value.unchangedCount) &&
    isOriginList(value.missingPermissionOrigins)
  );
}

function isRecipesApplyResult(value: unknown): value is RecipesApplyResult {
  return (
    isRecord(value) &&
    isVersion(value.added) &&
    isVersion(value.replaced) &&
    isVersion(value.kept) &&
    isVersion(value.unchanged) &&
    isOriginList(value.missingPermissionOrigins)
  );
}

const isRecipeErrorCode = (value: unknown): value is PortableRecipesErrorCode =>
  typeof value === 'string' && recipeErrorCodes.includes(value as PortableRecipesErrorCode);

export function isExtensionMessage(value: unknown): value is ExtensionMessage {
  if (!isRecord(value) || value.source !== EXTENSION_SOURCE) return false;
  switch (value.type) {
    case 'hello':
      return (
        typeof value.version === 'string' &&
        (value.userId === null || isUuid(value.userId)) &&
        (value.odooOrigin === null || typeof value.odooOrigin === 'string') &&
        (value.capabilities === undefined ||
          (Array.isArray(value.capabilities) &&
            value.capabilities.length <= 32 &&
            value.capabilities.every((item) => isShortText(item, 64)))) &&
        (value.notifications === undefined || typeof value.notifications === 'boolean')
      );
    case 'reminders-state':
      return (
        isRecord(value.states) &&
        Object.keys(value.states).length <= MAX_REMINDERS &&
        Object.entries(value.states).every(
          ([id, state]) => isReminderId(id) && isLedgerState(state),
        )
      );
    case 'queue':
      return Array.isArray(value.items) && value.items.every(isQueueSummaryItem);
    case 'hera-requests':
      return (
        isUuid(value.userId) &&
        isNullableText(value.generation, 128) &&
        isHeraRequestsSnapshot(value)
      );
    case 'hera-requests-changed':
    case 'workspace-changed':
      return true;
    case 'local-request':
      return isUuid(value.requestId) && isUuid(value.userId) && isLocalOperation(value.op);
    case 'odoo-sync-progress':
      return isUuid(value.requestId) && isOdooSyncProgress(value.progress);
    case 'odoo-sync-result':
      return isUuid(value.requestId) && isOdooSyncResult(value.result);
    case 'send-result':
      return (
        isUuid(value.requestId) && typeof value.ok === 'boolean' && typeof value.error === 'string'
      );
    case 'recipes-summary-result':
      return (
        isUuid(value.requestId) &&
        typeof value.ok === 'boolean' &&
        typeof value.error === 'string' &&
        (value.inventory === undefined || isRecipesInventory(value.inventory))
      );
    case 'recipes-export-result':
      return (
        isUuid(value.requestId) &&
        typeof value.ok === 'boolean' &&
        typeof value.error === 'string' &&
        (value.json === undefined ||
          (typeof value.json === 'string' && value.json.length <= MAX_RECIPES_JSON_LENGTH)) &&
        (value.filename === undefined || isShortText(value.filename, 128)) &&
        (value.inventory === undefined || isRecipesInventory(value.inventory))
      );
    case 'recipes-preview-result':
      return (
        isUuid(value.requestId) &&
        typeof value.ok === 'boolean' &&
        typeof value.error === 'string' &&
        (value.errorCode === undefined || isRecipeErrorCode(value.errorCode)) &&
        (value.errorDetail === undefined || isShortText(value.errorDetail, 64)) &&
        (value.preview === undefined || isRecipesPreview(value.preview))
      );
    case 'recipes-import-result':
      return (
        isUuid(value.requestId) &&
        typeof value.ok === 'boolean' &&
        typeof value.error === 'string' &&
        (value.errorCode === undefined || isRecipeErrorCode(value.errorCode)) &&
        (value.errorDetail === undefined || isShortText(value.errorDetail, 64)) &&
        (value.result === undefined || isRecipesApplyResult(value.result)) &&
        (value.inventory === undefined || isRecipesInventory(value.inventory))
      );
    default:
      return false;
  }
}

/** Requests that still hold their entries: they must not be edited, marked or resent. */
export const activeStatuses: readonly QueueStatus[] = [
  'pending',
  'processing',
  'uncertain',
  'sent-unmarked',
];

export function activeQueueItems(items: readonly QueueSummaryItem[]) {
  return items.filter((item) => activeStatuses.includes(item.status));
}

/** Entry and task ids held by active requests. */
export function lockedIds(items: readonly QueueSummaryItem[]) {
  const entries = new Set<string>();
  const tasks = new Set<string>();
  for (const item of activeQueueItems(items)) {
    tasks.add(item.taskId);
    for (const id of item.entryIds) entries.add(id);
  }
  return { entries, tasks };
}

/** Same origin as the configured Odoo instance (the only site the extension automates). */
export function sameOrigin(url: string, origin: string | null): boolean {
  if (!origin) return false;
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}
