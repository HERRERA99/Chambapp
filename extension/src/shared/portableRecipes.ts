// Portable export/import of the configurations the extension learned (task-site field
// pickers, imputation recipes with HTML element fingerprints, and Odoo sync recipes).
//
// Security invariant: exported files are built exclusively from explicit allowlists of
// structural recipe fields and NEVER read or emit sessions, cookies, tokens, credentials,
// passwords, queue items or personal data. Pure functions only (no chrome.* / DOM).
import { DATE_FORMATS } from './automation.ts';
import type { DateFormat } from './automation.ts';
import { FINGERPRINT_ATTRIBUTES, parseFingerprint } from './elementFingerprint.ts';
import type { ElementFingerprint } from './elementFingerprint.ts';
import { HOURS_FORMATS, IMPUTE_VALUES, parseImputeRecipe } from './imputeRecipe.ts';
import type { ImputeRecipe, ImputeStep, ImputeTarget } from './imputeRecipe.ts';
import { parseAssignedRecipe, parseClosedRecipe } from './odooSyncRecipe.ts';
import type { AssignedRecipe, ClosedRecipe, SyncTarget } from './odooSyncRecipe.ts';
import {
  FIELD_KEYS,
  MAX_TASK_SITES,
  TASK_SITES_KEY,
  parseTaskSite,
  parseTaskSites,
} from './taskSites.ts';
import type { FieldKey, FieldPick, PagePattern, TaskSite } from './taskSites.ts';
import type {
  PortableRecipesErrorCode,
  RecipeConflictResolution,
  RecipeImportItem,
  RecipeItemMetrics,
  RecipesApplyResult,
  RecipesInventory,
} from '../../../src/features/extension/protocol.ts';

export const RECIPES_FORMAT = 'chambapp-extension-recipes' as const;
export const RECIPES_VERSION = 1 as const;
export const MAX_RECIPES_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_ODOO_SYNC_ORIGINS = 20;
export const ODOO_SYNC_STORAGE_PREFIX = 'chambapp_odoo_sync_v1:';

export type PortableOdooSyncOrigin = {
  origin: string;
  assigned?: AssignedRecipe;
  closed?: ClosedRecipe;
};

export type StoredRecipes = {
  taskSites: TaskSite[];
  odooSync: PortableOdooSyncOrigin[];
};

export type PortableRecipesBundle = {
  formato: typeof RECIPES_FORMAT;
  version: typeof RECIPES_VERSION;
  exportado_en: string;
  recetas: StoredRecipes;
};

export type ParseRecipesResult =
  | { ok: true; bundle: PortableRecipesBundle }
  | { ok: false; code: PortableRecipesErrorCode; detail?: string; error: string };

export type RecipesPlan = {
  exportedAt: string;
  items: RecipeImportItem[];
  newCount: number;
  conflictCount: number;
  unchangedCount: number;
  /** Origins that would be added or updated by the incoming bundle. */
  origins: string[];
  /** Number of brand-new TaskSite origins the bundle would add beyond existing ones. */
  newSiteOrigins: number;
};

// Explicit allowlist of fingerprint attributes (same structural set used by elementFingerprint).
const ALLOWED_FINGERPRINT_ATTRS = new Set<string>([...FINGERPRINT_ATTRIBUTES, 'id']);

// Query/hash parameter names that must never be exported inside an Odoo list URL.
const SENSITIVE_PARAM_PATTERN =
  /^(?:access_?token|refresh_?token|id_?token|token|auth|authorization|cookie|cookies|session|session_?id|sid|csrf|csrf_?token|secret|password|passwd|pwd|api_?key|apikey|jwt|bearer|credential|credentials|email|user|username|login)$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const isIsoInstant = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value));

const isTimestamp = (value: unknown): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;

function validOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return url.origin === value ? value : null;
  } catch {
    return null;
  }
}

/** Removes any sensitive query or hash parameters from an Odoo list URL. */
function sanitizeListUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.username = '';
  url.password = '';
  for (const key of [...url.searchParams.keys()]) {
    if (SENSITIVE_PARAM_PATTERN.test(key)) url.searchParams.delete(key);
  }
  if (url.hash.startsWith('#') && url.hash.includes('=')) {
    const rawHash = url.hash.slice(1);
    // Preserve route hashes like #/tasks/12; sanitize key=value hashes like #action=1&model=project.task.
    if (!rawHash.startsWith('/') && !rawHash.startsWith('!/')) {
      const hashParams = new URLSearchParams(rawHash);
      let changed = false;
      for (const key of [...hashParams.keys()]) {
        if (SENSITIVE_PARAM_PATTERN.test(key)) {
          hashParams.delete(key);
          changed = true;
        }
      }
      if (changed) {
        const nextHash = hashParams.toString();
        url.hash = nextHash ? `#${nextHash}` : '';
      }
    }
  }
  return url.toString();
}

/** Explicit allowlist copy of an ElementFingerprint. */
function whitelistFingerprint(fp: ElementFingerprint): ElementFingerprint {
  const attrs: Record<string, string> = {};
  for (const [key, value] of Object.entries(fp.attrs)) {
    if (ALLOWED_FINGERPRINT_ATTRS.has(key) && typeof value === 'string' && value) {
      attrs[key] = value;
    }
  }
  return {
    tag: fp.tag,
    attrs,
    classes: [...fp.classes],
    path: [...fp.path],
    scope: fp.scope,
    inDialog: fp.inDialog === true,
    nth: fp.nth,
    peers: fp.peers,
  };
}

function whitelistImputeTarget(target: ImputeTarget): ImputeTarget {
  return {
    selector: target.selector,
    text: target.text,
    label: target.label,
    ...(target.fingerprint ? { fingerprint: whitelistFingerprint(target.fingerprint) } : {}),
  };
}

function whitelistImputeStep(step: ImputeStep): ImputeStep {
  const target = whitelistImputeTarget(step.target);
  switch (step.kind) {
    case 'click':
      return { kind: 'click', target };
    case 'save':
      return { kind: 'save', target };
    case 'fill':
      return { kind: 'fill', target, value: step.value };
    case 'choose':
      return {
        kind: 'choose',
        target,
        option: step.option,
        optionText: step.optionText,
      };
  }
}

function whitelistImputeRecipe(recipe: ImputeRecipe): ImputeRecipe {
  return {
    steps: recipe.steps.map(whitelistImputeStep),
    dateFormat: DATE_FORMATS.includes(recipe.dateFormat) ? recipe.dateFormat : 'dmy',
    hoursFormat: HOURS_FORMATS.includes(recipe.hoursFormat) ? recipe.hoursFormat : 'clock',
    updatedAt: isTimestamp(recipe.updatedAt),
  };
}

function whitelistPagePattern(page: PagePattern): PagePattern {
  return {
    path: [...page.path],
    hash: [...page.hash],
    query: [...page.query],
  };
}

function whitelistTaskSite(site: TaskSite): TaskSite {
  const fields: Partial<Record<FieldKey, FieldPick>> = {};
  for (const key of FIELD_KEYS) {
    const pick = site.fields[key];
    if (pick) fields[key] = { selector: pick.selector, label: pick.label };
  }
  return {
    origin: site.origin,
    name: site.name,
    page: whitelistPagePattern(site.page),
    fields,
    ...(site.imputation ? { imputation: whitelistImputeRecipe(site.imputation) } : {}),
    updatedAt: isTimestamp(site.updatedAt),
  };
}

function whitelistSyncTarget(target: SyncTarget): SyncTarget {
  return {
    selector: target.selector,
    text: target.text,
    fingerprint: whitelistFingerprint(target.fingerprint),
    fullPath: [...target.fullPath],
  };
}

function whitelistAssignedRecipe(recipe: AssignedRecipe): AssignedRecipe {
  return {
    listUrl: sanitizeListUrl(recipe.listUrl),
    steps: recipe.steps.map(whitelistSyncTarget),
    taskLink: whitelistSyncTarget(recipe.taskLink),
    ...(recipe.nextPage ? { nextPage: whitelistSyncTarget(recipe.nextPage) } : {}),
  };
}

function whitelistClosedRecipe(recipe: ClosedRecipe): ClosedRecipe {
  return {
    status: whitelistSyncTarget(recipe.status),
    closedTexts: [...recipe.closedTexts],
  };
}

function hasSiteFields(site: Pick<TaskSite, 'fields'>): boolean {
  return FIELD_KEYS.some((key) => !!site.fields[key]);
}

function countSiteFields(site: Pick<TaskSite, 'fields'>): number {
  return FIELD_KEYS.filter((key) => !!site.fields[key]).length;
}

/**
 * Extracts ONLY learned recipes from a raw chrome.storage.local dump using explicit
 * key and field allowlists. Sessions, tokens, cookies, credentials, queue entries,
 * settings and personal data are never read or included.
 */
export function extractStoredRecipesFromStorage(
  rawStorage: Record<string, unknown>,
): StoredRecipes {
  const parsedSites = parseTaskSites(rawStorage[TASK_SITES_KEY])
    .filter((site) => hasSiteFields(site) || !!site.imputation)
    .map(whitelistTaskSite)
    .sort((a, b) => a.origin.localeCompare(b.origin));

  const syncByOrigin = new Map<string, PortableOdooSyncOrigin>();
  const ensure = (origin: string) => {
    let entry = syncByOrigin.get(origin);
    if (!entry) {
      entry = { origin };
      syncByOrigin.set(origin, entry);
    }
    return entry;
  };

  for (const [storageKey, rawValue] of Object.entries(rawStorage)) {
    if (!storageKey.startsWith(ODOO_SYNC_STORAGE_PREFIX)) continue;
    const rest = storageKey.slice(ODOO_SYNC_STORAGE_PREFIX.length);
    const sep = rest.indexOf(':');
    if (sep <= 0) continue;
    const kind = rest.slice(0, sep);
    const origin = validOrigin(rest.slice(sep + 1));
    if (!origin) continue;
    if (kind === 'assigned') {
      const parsed = parseAssignedRecipe(rawValue, origin);
      if (parsed) ensure(origin).assigned = whitelistAssignedRecipe(parsed);
    } else if (kind === 'closed') {
      const parsed = parseClosedRecipe(rawValue);
      if (parsed) ensure(origin).closed = whitelistClosedRecipe(parsed);
    }
  }

  const odooSync = [...syncByOrigin.values()]
    .filter((entry) => !!entry.assigned || !!entry.closed)
    .sort((a, b) => a.origin.localeCompare(b.origin))
    .slice(0, MAX_ODOO_SYNC_ORIGINS);

  return { taskSites: parsedSites, odooSync };
}

/** Builds a portable JSON bundle from raw extension storage using only whitelisted fields. */
export function exportRecipesFromStorage(
  rawStorage: Record<string, unknown>,
  now = new Date(),
): PortableRecipesBundle {
  return {
    formato: RECIPES_FORMAT,
    version: RECIPES_VERSION,
    exportado_en: now.toISOString(),
    recetas: extractStoredRecipesFromStorage(rawStorage),
  };
}

/** Counts saved recipes by category. */
export function summarizeRecipes(recipes: StoredRecipes): RecipesInventory {
  let taskSites = 0;
  let imputations = 0;
  let odooAssigned = 0;
  let odooClosed = 0;
  for (const site of recipes.taskSites) {
    if (hasSiteFields(site)) taskSites += 1;
    if (site.imputation) imputations += 1;
  }
  for (const sync of recipes.odooSync) {
    if (sync.assigned) odooAssigned += 1;
    if (sync.closed) odooClosed += 1;
  }
  return {
    taskSites,
    imputations,
    odooAssigned,
    odooClosed,
    total: taskSites + imputations + odooAssigned + odooClosed,
  };
}

export function recipesExportFilename(now = new Date()): string {
  const isoDay = now.toISOString().slice(0, 10);
  return `chambapp-recetas-${isoDay}.json`;
}

export function portableRecipesErrorMessage(
  code: PortableRecipesErrorCode,
  detail?: string,
): string {
  switch (code) {
    case 'FILE_TOO_LARGE':
      return 'El archivo es demasiado grande (máximo 2 MB).';
    case 'INVALID_JSON':
      return 'El archivo no es un JSON válido.';
    case 'INVALID_FORMAT':
      return 'Este archivo no es una exportación de recetas de la extensión de Chambapp.';
    case 'NEWER_VERSION':
      return detail
        ? `Este archivo usa una versión más reciente (v${detail}). Actualiza la extensión para importarlo.`
        : 'Este archivo usa una versión más reciente. Actualiza la extensión para importarlo.';
    case 'UNSUPPORTED_VERSION':
      return 'La versión del formato de recetas no es compatible.';
    case 'INVALID_SCHEMA':
      return 'El esquema del archivo de recetas no es válido o contiene alguna receta dañada.';
    case 'EMPTY_RECIPES':
      return 'El archivo no contiene ninguna receta para importar.';
    case 'TOO_MANY_SITES':
      return `No se pueden importar todas las webs: el límite es de ${MAX_TASK_SITES} apps de tareas.`;
  }
}

function fail(code: PortableRecipesErrorCode, detail?: string): ParseRecipesResult {
  return {
    ok: false,
    code,
    ...(detail ? { detail } : {}),
    error: portableRecipesErrorMessage(code, detail),
  };
}

/**
 * Strict validation of an incoming TaskSite entry (unlike parseTaskSite for legacy storage,
 * malformed `fields` or `imputation` entries fail the import instead of being silently dropped).
 */
function strictParseImportedSite(raw: unknown): TaskSite | null {
  if (!isRecord(raw)) return null;
  if (!isRecord(raw.fields)) return null;
  for (const key of FIELD_KEYS) {
    if (raw.fields[key] !== undefined) {
      const pick = raw.fields[key];
      if (!isRecord(pick) || typeof pick.selector !== 'string' || !pick.selector.trim())
        return null;
      if (pick.label !== undefined && typeof pick.label !== 'string') return null;
    }
  }
  if (raw.imputation !== undefined) {
    if (!isRecord(raw.imputation)) return null;
    if (
      raw.imputation.dateFormat !== undefined &&
      !DATE_FORMATS.includes(raw.imputation.dateFormat as DateFormat)
    )
      return null;
    if (
      raw.imputation.hoursFormat !== undefined &&
      !HOURS_FORMATS.includes(raw.imputation.hoursFormat as never)
    )
      return null;
    if (!Array.isArray(raw.imputation.steps)) return null;
    for (const rawStep of raw.imputation.steps) {
      if (!isRecord(rawStep) || !isRecord(rawStep.target)) return null;
      if (rawStep.target.fingerprint !== undefined && !parseFingerprint(rawStep.target.fingerprint))
        return null;
      if (rawStep.kind === 'fill' && !IMPUTE_VALUES.includes(rawStep.value as never)) return null;
    }
    if (!parseImputeRecipe(raw.imputation)) return null;
  }
  const site = parseTaskSite(raw);
  if (!site) return null;
  if (!hasSiteFields(site) && !site.imputation) return null;
  return whitelistTaskSite(site);
}

function strictParseImportedSync(raw: unknown): PortableOdooSyncOrigin | null {
  if (!isRecord(raw)) return null;
  const origin = validOrigin(raw.origin);
  if (!origin) return null;
  let assigned: AssignedRecipe | undefined;
  let closed: ClosedRecipe | undefined;
  if (raw.assigned !== undefined) {
    const parsed = parseAssignedRecipe(raw.assigned, origin);
    if (!parsed) return null;
    assigned = whitelistAssignedRecipe(parsed);
  }
  if (raw.closed !== undefined) {
    const parsed = parseClosedRecipe(raw.closed);
    if (!parsed) return null;
    closed = whitelistClosedRecipe(parsed);
  }
  if (!assigned && !closed) return null;
  return {
    origin,
    ...(assigned ? { assigned } : {}),
    ...(closed ? { closed } : {}),
  };
}

/** Validates an imported JSON text (size, JSON, format, version, schema) and strips unknown fields. */
export function parsePortableRecipes(rawText: string): ParseRecipesResult {
  if (typeof rawText !== 'string' || rawText.length > MAX_RECIPES_FILE_BYTES) {
    return fail('FILE_TOO_LARGE');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return fail('INVALID_JSON');
  }
  if (!isRecord(parsed)) return fail('INVALID_FORMAT');
  if (parsed.formato !== RECIPES_FORMAT) return fail('INVALID_FORMAT');
  if (
    typeof parsed.version !== 'number' ||
    !Number.isInteger(parsed.version) ||
    parsed.version < 1
  ) {
    return fail('UNSUPPORTED_VERSION');
  }
  if (parsed.version > RECIPES_VERSION) {
    return fail('NEWER_VERSION', String(parsed.version));
  }
  if (!isIsoInstant(parsed.exportado_en)) return fail('INVALID_SCHEMA');
  if (!isRecord(parsed.recetas)) return fail('INVALID_SCHEMA');
  const { taskSites: rawSites, odooSync: rawSync } = parsed.recetas;
  if (!Array.isArray(rawSites) || !Array.isArray(rawSync)) return fail('INVALID_SCHEMA');
  if (rawSites.length > MAX_TASK_SITES) return fail('TOO_MANY_SITES');
  if (rawSync.length > MAX_ODOO_SYNC_ORIGINS) return fail('INVALID_SCHEMA');

  const taskSites: TaskSite[] = [];
  const seenSiteOrigins = new Set<string>();
  for (const item of rawSites) {
    const site = strictParseImportedSite(item);
    if (!site || seenSiteOrigins.has(site.origin)) return fail('INVALID_SCHEMA');
    seenSiteOrigins.add(site.origin);
    taskSites.push(site);
  }

  const odooSync: PortableOdooSyncOrigin[] = [];
  const seenSyncOrigins = new Set<string>();
  for (const item of rawSync) {
    const entry = strictParseImportedSync(item);
    if (!entry || seenSyncOrigins.has(entry.origin)) return fail('INVALID_SCHEMA');
    seenSyncOrigins.add(entry.origin);
    odooSync.push(entry);
  }

  if (!taskSites.length && !odooSync.length) return fail('EMPTY_RECIPES');

  return {
    ok: true,
    bundle: {
      formato: RECIPES_FORMAT,
      version: RECIPES_VERSION,
      exportado_en: parsed.exportado_en,
      recetas: { taskSites, odooSync },
    },
  };
}

// ---------------------------------------------------------------- comparison & conflict planning

export const recipeItemId = (kind: RecipeImportItem['kind'], origin: string) => `${kind}:${origin}`;

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`;
}

function sameSiteReading(a: TaskSite, b: TaskSite): boolean {
  return (
    a.name === b.name &&
    canonical(a.page) === canonical(b.page) &&
    canonical(a.fields) === canonical(b.fields)
  );
}

function sameImputation(
  a: ImputeRecipe,
  b: ImputeRecipe,
  comparePage?: { a: PagePattern; b: PagePattern },
): boolean {
  if (comparePage && canonical(comparePage.a) !== canonical(comparePage.b)) return false;
  return (
    a.dateFormat === b.dateFormat &&
    a.hoursFormat === b.hoursFormat &&
    canonical(a.steps) === canonical(b.steps)
  );
}

function sameAssigned(a: AssignedRecipe, b: AssignedRecipe): boolean {
  return canonical(a) === canonical(b);
}

function sameClosed(a: ClosedRecipe, b: ClosedRecipe): boolean {
  return canonical(a) === canonical(b);
}

function fieldsMetrics(site: TaskSite): RecipeItemMetrics {
  return { count: countSiteFields(site) };
}

function imputationMetrics(recipe: ImputeRecipe): RecipeItemMetrics {
  return {
    count: recipe.steps.length,
    extra: recipe.steps.some((step) => !!step.target.fingerprint),
  };
}

function assignedMetrics(recipe: AssignedRecipe): RecipeItemMetrics {
  return { count: recipe.steps.length, extra: !!recipe.nextPage };
}

function closedMetrics(recipe: ClosedRecipe): RecipeItemMetrics {
  return { count: recipe.closedTexts.length };
}

/**
 * Compares an incoming recipes bundle against currently stored recipes and produces
 * a per-recipe plan showing new, unchanged and conflicting items.
 */
export function planRecipesImport(
  current: StoredRecipes,
  incoming: PortableRecipesBundle,
): RecipesPlan {
  const existingSites = new Map(current.taskSites.map((site) => [site.origin, site]));
  const existingSync = new Map(current.odooSync.map((entry) => [entry.origin, entry]));
  const items: RecipeImportItem[] = [];
  const origins = new Set<string>();
  let newSiteOrigins = 0;

  for (const site of incoming.recetas.taskSites) {
    origins.add(site.origin);
    const existing = existingSites.get(site.origin);
    if (!existing) newSiteOrigins += 1;

    if (hasSiteFields(site)) {
      const existingHasFields = !!existing && hasSiteFields(existing);
      const status: RecipeImportItem['status'] = !existingHasFields
        ? 'new'
        : sameSiteReading(existing, site)
          ? 'unchanged'
          : 'conflict';
      items.push({
        id: recipeItemId('site-fields', site.origin),
        kind: 'site-fields',
        origin: site.origin,
        name: site.name,
        status,
        incoming: fieldsMetrics(site),
        ...(existingHasFields ? { existing: fieldsMetrics(existing) } : {}),
      });
    }

    if (site.imputation) {
      const existingImputation = existing?.imputation;
      const comparePage =
        existing && !hasSiteFields(site) && !hasSiteFields(existing)
          ? { a: existing.page, b: site.page }
          : undefined;
      const status: RecipeImportItem['status'] = !existingImputation
        ? 'new'
        : sameImputation(existingImputation, site.imputation, comparePage)
          ? 'unchanged'
          : 'conflict';
      items.push({
        id: recipeItemId('site-imputation', site.origin),
        kind: 'site-imputation',
        origin: site.origin,
        name: site.name,
        status,
        incoming: imputationMetrics(site.imputation),
        ...(existingImputation ? { existing: imputationMetrics(existingImputation) } : {}),
      });
    }
  }

  for (const sync of incoming.recetas.odooSync) {
    origins.add(sync.origin);
    const existing = existingSync.get(sync.origin);
    const siteName = existingSites.get(sync.origin)?.name ?? 'Odoo';

    if (sync.assigned) {
      const existingAssigned = existing?.assigned;
      const status: RecipeImportItem['status'] = !existingAssigned
        ? 'new'
        : sameAssigned(existingAssigned, sync.assigned)
          ? 'unchanged'
          : 'conflict';
      items.push({
        id: recipeItemId('odoo-assigned', sync.origin),
        kind: 'odoo-assigned',
        origin: sync.origin,
        name: siteName,
        status,
        incoming: assignedMetrics(sync.assigned),
        ...(existingAssigned ? { existing: assignedMetrics(existingAssigned) } : {}),
      });
    }

    if (sync.closed) {
      const existingClosed = existing?.closed;
      const status: RecipeImportItem['status'] = !existingClosed
        ? 'new'
        : sameClosed(existingClosed, sync.closed)
          ? 'unchanged'
          : 'conflict';
      items.push({
        id: recipeItemId('odoo-closed', sync.origin),
        kind: 'odoo-closed',
        origin: sync.origin,
        name: siteName,
        status,
        incoming: closedMetrics(sync.closed),
        ...(existingClosed ? { existing: closedMetrics(existingClosed) } : {}),
      });
    }
  }

  return {
    exportedAt: incoming.exportado_en,
    items,
    newCount: items.filter((item) => item.status === 'new').length,
    conflictCount: items.filter((item) => item.status === 'conflict').length,
    unchangedCount: items.filter((item) => item.status === 'unchanged').length,
    origins: [...origins],
    newSiteOrigins,
  };
}

/**
 * Applies a validated recipes bundle onto current stored recipes without breaking
 * untouched sites or recipes. Any conflict defaults to `'keep'` unless explicitly
 * resolved as `'replace'`.
 */
export function applyRecipesImport(
  current: StoredRecipes,
  incoming: PortableRecipesBundle,
  resolutions: Readonly<Record<string, RecipeConflictResolution>> = {},
  defaultResolution: RecipeConflictResolution = 'keep',
  now = new Date(),
):
  | { ok: true; next: StoredRecipes; result: Omit<RecipesApplyResult, 'missingPermissionOrigins'> }
  | { ok: false; code: PortableRecipesErrorCode; error: string } {
  const plan = planRecipesImport(current, incoming);
  if (current.taskSites.length + plan.newSiteOrigins > MAX_TASK_SITES) {
    return {
      ok: false,
      code: 'TOO_MANY_SITES',
      error: portableRecipesErrorMessage('TOO_MANY_SITES'),
    };
  }

  const itemById = new Map(plan.items.map((item) => [item.id, item]));
  const shouldApply = (id: string): 'add' | 'replace' | 'keep' | 'unchanged' => {
    const item = itemById.get(id);
    if (!item || item.status === 'unchanged') return 'unchanged';
    if (item.status === 'new') return 'add';
    const choice = resolutions[id] ?? defaultResolution;
    return choice === 'replace' ? 'replace' : 'keep';
  };

  let added = 0;
  let replaced = 0;
  let kept = 0;
  let unchanged = 0;
  const countOutcome = (outcome: 'add' | 'replace' | 'keep' | 'unchanged') => {
    if (outcome === 'add') added += 1;
    else if (outcome === 'replace') replaced += 1;
    else if (outcome === 'keep') kept += 1;
    else unchanged += 1;
  };

  const timestamp = now.getTime();
  const nextSites = new Map<string, TaskSite>(
    current.taskSites.map((site) => [site.origin, whitelistTaskSite(site)]),
  );

  for (const incomingSite of incoming.recetas.taskSites) {
    const fieldsAction = hasSiteFields(incomingSite)
      ? shouldApply(recipeItemId('site-fields', incomingSite.origin))
      : null;
    const imputationAction = incomingSite.imputation
      ? shouldApply(recipeItemId('site-imputation', incomingSite.origin))
      : null;
    if (fieldsAction) countOutcome(fieldsAction);
    if (imputationAction) countOutcome(imputationAction);

    const writeFields = fieldsAction === 'add' || fieldsAction === 'replace';
    const writeImputation = imputationAction === 'add' || imputationAction === 'replace';
    if (!writeFields && !writeImputation) continue;

    const existing = nextSites.get(incomingSite.origin);
    if (!existing) {
      nextSites.set(incomingSite.origin, {
        origin: incomingSite.origin,
        name: incomingSite.name,
        page: whitelistPagePattern(incomingSite.page),
        fields: writeFields ? whitelistTaskSite(incomingSite).fields : {},
        ...(writeImputation && incomingSite.imputation
          ? {
              imputation: {
                ...whitelistImputeRecipe(incomingSite.imputation),
                updatedAt: timestamp,
              },
            }
          : {}),
        updatedAt: timestamp,
      });
    } else {
      const merged: TaskSite = {
        origin: existing.origin,
        name: writeFields ? incomingSite.name : existing.name,
        page:
          writeFields || !hasSiteFields(existing)
            ? whitelistPagePattern(incomingSite.page)
            : existing.page,
        fields: writeFields ? whitelistTaskSite(incomingSite).fields : existing.fields,
        ...(writeImputation && incomingSite.imputation
          ? {
              imputation: {
                ...whitelistImputeRecipe(incomingSite.imputation),
                updatedAt: timestamp,
              },
            }
          : existing.imputation
            ? { imputation: existing.imputation }
            : {}),
        updatedAt: timestamp,
      };
      nextSites.set(incomingSite.origin, merged);
    }
  }

  const nextSync = new Map<string, PortableOdooSyncOrigin>(
    current.odooSync.map((entry) => [
      entry.origin,
      {
        origin: entry.origin,
        ...(entry.assigned ? { assigned: whitelistAssignedRecipe(entry.assigned) } : {}),
        ...(entry.closed ? { closed: whitelistClosedRecipe(entry.closed) } : {}),
      },
    ]),
  );

  for (const incomingSync of incoming.recetas.odooSync) {
    const assignedAction = incomingSync.assigned
      ? shouldApply(recipeItemId('odoo-assigned', incomingSync.origin))
      : null;
    const closedAction = incomingSync.closed
      ? shouldApply(recipeItemId('odoo-closed', incomingSync.origin))
      : null;
    if (assignedAction) countOutcome(assignedAction);
    if (closedAction) countOutcome(closedAction);

    const writeAssigned = assignedAction === 'add' || assignedAction === 'replace';
    const writeClosed = closedAction === 'add' || closedAction === 'replace';
    if (!writeAssigned && !writeClosed) continue;

    const existing = nextSync.get(incomingSync.origin) ?? { origin: incomingSync.origin };
    nextSync.set(incomingSync.origin, {
      origin: incomingSync.origin,
      ...(writeAssigned && incomingSync.assigned
        ? { assigned: whitelistAssignedRecipe(incomingSync.assigned) }
        : existing.assigned
          ? { assigned: existing.assigned }
          : {}),
      ...(writeClosed && incomingSync.closed
        ? { closed: whitelistClosedRecipe(incomingSync.closed) }
        : existing.closed
          ? { closed: existing.closed }
          : {}),
    });
  }

  return {
    ok: true,
    next: {
      taskSites: [...nextSites.values()].sort((a, b) => a.origin.localeCompare(b.origin)),
      odooSync: [...nextSync.values()].sort((a, b) => a.origin.localeCompare(b.origin)),
    },
    result: { added, replaced, kept, unchanged },
  };
}

/**
 * Storage keys to write to `chrome.storage.local` after applying an import.
 * Touches ONLY `TASK_SITES_KEY` and changed `chambapp_odoo_sync_v1:*` keys.
 */
export function recipesStorageUpdates(
  previous: StoredRecipes,
  next: StoredRecipes,
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};
  const byOrigin = (sites: readonly TaskSite[]) =>
    [...sites].sort((a, b) => a.origin.localeCompare(b.origin));
  if (canonical(byOrigin(previous.taskSites)) !== canonical(byOrigin(next.taskSites))) {
    updates[TASK_SITES_KEY] = next.taskSites;
  }
  const prevSync = new Map(previous.odooSync.map((entry) => [entry.origin, entry]));
  for (const entry of next.odooSync) {
    const prev = prevSync.get(entry.origin);
    if (entry.assigned && (!prev?.assigned || !sameAssigned(prev.assigned, entry.assigned))) {
      updates[`${ODOO_SYNC_STORAGE_PREFIX}assigned:${entry.origin}`] = entry.assigned;
    }
    if (entry.closed && (!prev?.closed || !sameClosed(prev.closed, entry.closed))) {
      updates[`${ODOO_SYNC_STORAGE_PREFIX}closed:${entry.origin}`] = entry.closed;
    }
  }
  return updates;
}
