// Background worker handlers for exporting and importing portable extension recipes.
import type {
  PortableRecipesErrorCode,
  RecipeConflictResolution,
  RecipesApplyResult,
  RecipesInventory,
  RecipesPreview,
} from '../../../src/features/extension/protocol';
import {
  applyRecipesImport,
  exportRecipesFromStorage,
  extractStoredRecipesFromStorage,
  parsePortableRecipes,
  planRecipesImport,
  recipesExportFilename,
  recipesStorageUpdates,
  summarizeRecipes,
} from '../shared/portableRecipes';
import type { TaskSite } from '../shared/taskSites';
import { hasOdooPermission, syncDetector } from './settings';

async function missingPermissions(origins: readonly string[]): Promise<string[]> {
  const missing: string[] = [];
  for (const origin of new Set(origins)) {
    if (!(await hasOdooPermission(origin))) missing.push(origin);
  }
  return missing;
}

export async function taskSitePermissions(
  sites: readonly TaskSite[],
): Promise<Record<string, boolean>> {
  const map: Record<string, boolean> = {};
  for (const site of sites) {
    map[site.origin] = await hasOdooPermission(site.origin);
  }
  return map;
}

export async function recipesInventory(): Promise<RecipesInventory> {
  const raw = await chrome.storage.local.get(null);
  return summarizeRecipes(extractStoredRecipesFromStorage(raw));
}

export async function exportPortableRecipes(): Promise<{
  json: string;
  filename: string;
  inventory: RecipesInventory;
}> {
  const raw = await chrome.storage.local.get(null);
  const now = new Date();
  const bundle = exportRecipesFromStorage(raw, now);
  return {
    json: `${JSON.stringify(bundle, null, 2)}\n`,
    filename: recipesExportFilename(now),
    inventory: summarizeRecipes(bundle.recetas),
  };
}

export type PreviewPortableResult =
  | { ok: true; preview: RecipesPreview }
  | { ok: false; error: string; errorCode: PortableRecipesErrorCode; errorDetail?: string };

export async function previewPortableRecipes(rawJson: string): Promise<PreviewPortableResult> {
  const parsed = parsePortableRecipes(rawJson);
  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error,
      errorCode: parsed.code,
      ...(parsed.detail ? { errorDetail: parsed.detail } : {}),
    };
  }
  const raw = await chrome.storage.local.get(null);
  const current = extractStoredRecipesFromStorage(raw);
  const plan = planRecipesImport(current, parsed.bundle);
  const missingPermissionOrigins = await missingPermissions(plan.origins);
  return {
    ok: true,
    preview: {
      exportedAt: plan.exportedAt,
      items: plan.items,
      newCount: plan.newCount,
      conflictCount: plan.conflictCount,
      unchangedCount: plan.unchangedCount,
      missingPermissionOrigins,
    },
  };
}

export type ApplyPortableResult =
  | { ok: true; result: RecipesApplyResult; inventory: RecipesInventory }
  | { ok: false; error: string; errorCode: PortableRecipesErrorCode; errorDetail?: string };

export async function importPortableRecipes(
  rawJson: string,
  resolutions: Record<string, RecipeConflictResolution>,
): Promise<ApplyPortableResult> {
  const safeResolutions: Record<string, RecipeConflictResolution> = {};
  if (resolutions && typeof resolutions === 'object' && !Array.isArray(resolutions)) {
    for (const [key, value] of Object.entries(resolutions)) {
      if (value === 'keep' || value === 'replace') safeResolutions[key] = value;
    }
  }
  const parsed = parsePortableRecipes(rawJson);
  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error,
      errorCode: parsed.code,
      ...(parsed.detail ? { errorDetail: parsed.detail } : {}),
    };
  }
  const raw = await chrome.storage.local.get(null);
  const current = extractStoredRecipesFromStorage(raw);
  const applied = applyRecipesImport(current, parsed.bundle, safeResolutions, 'keep', new Date());
  if (!applied.ok) {
    return { ok: false, error: applied.error, errorCode: applied.code };
  }
  const updates = recipesStorageUpdates(current, applied.next);
  if (Object.keys(updates).length) {
    await chrome.storage.local.set(updates);
    await syncDetector();
  }
  const affectedOrigins = new Set<string>();
  const plan = planRecipesImport(current, parsed.bundle);
  for (const item of plan.items) {
    if (
      item.status === 'new' ||
      (item.status === 'conflict' && safeResolutions[item.id] === 'replace')
    ) {
      affectedOrigins.add(item.origin);
    }
  }
  return {
    ok: true,
    result: {
      ...applied.result,
      missingPermissionOrigins: await missingPermissions([...affectedOrigins]),
    },
    inventory: summarizeRecipes(applied.next),
  };
}
