import { useRef, useState } from 'react';
import type {
  RecipeConflictResolution,
  RecipeImportItem,
  RecipeItemMetrics,
  RecipesApplyResult,
  RecipesInventory,
  RecipesPreview,
} from '../../../src/features/extension/protocol';
import { ask } from '../shared/messages';
import type { ExtensionState } from '../shared/messages';
import { MAX_RECIPES_FILE_BYTES } from '../shared/portableRecipes';
import { originPattern } from '../shared/patterns';
import { errorMessage } from '../shared/feedback';
import { Button, ErrorText, Notice } from '../shared/ui';

type ExportResponse = { json: string; filename: string; inventory: RecipesInventory };
type PreviewResponse = { ok: true; preview: RecipesPreview } | { ok: false; error: string };
type ImportResponse =
  | { ok: true; result: RecipesApplyResult; inventory: RecipesInventory; state: ExtensionState }
  | { ok: false; error: string };

const KIND_LABELS: Record<RecipeImportItem['kind'], string> = {
  'site-fields': 'Lectura de tareas',
  'site-imputation': 'Imputación',
  'odoo-assigned': 'Sincronizar asignadas (Odoo)',
  'odoo-closed': 'Tareas cerradas (Odoo)',
};

function describeMetrics(kind: RecipeImportItem['kind'], metrics: RecipeItemMetrics): string {
  switch (kind) {
    case 'site-fields':
      return metrics.count === 1 ? '1 campo' : `${metrics.count} campos`;
    case 'site-imputation':
      return `${metrics.count === 1 ? '1 paso' : `${metrics.count} pasos`}${
        metrics.extra ? ' · huella HTML' : ''
      }`;
    case 'odoo-assigned': {
      const filters =
        metrics.count === 0
          ? 'sin filtros'
          : metrics.count === 1
            ? '1 filtro'
            : `${metrics.count} filtros`;
      return metrics.extra ? `${filters} · paginación` : filters;
    }
    case 'odoo-closed':
      return metrics.count === 1 ? '1 estado' : `${metrics.count} estados`;
  }
}

function summarizeInventory(inventory: RecipesInventory): string {
  if (!inventory.total) return 'Todavía no tienes ninguna receta guardada.';
  const parts: string[] = [];
  if (inventory.taskSites)
    parts.push(
      inventory.taskSites === 1
        ? '1 app de lectura de tareas'
        : `${inventory.taskSites} apps de lectura de tareas`,
    );
  if (inventory.imputations)
    parts.push(
      inventory.imputations === 1
        ? '1 receta de imputación'
        : `${inventory.imputations} recetas de imputación`,
    );
  const syncCount = inventory.odooAssigned + inventory.odooClosed;
  if (syncCount)
    parts.push(
      syncCount === 1
        ? '1 receta de sincronización de Odoo'
        : `${syncCount} recetas de sincronización de Odoo`,
    );
  return `Guardadas ahora: ${parts.join(' · ')}.`;
}

function downloadJson(filename: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export function RecipesSection({
  state,
  onState,
}: {
  state: ExtensionState | null;
  onState: (next: ExtensionState) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<{
    filename: string;
    rawJson: string;
    preview: RecipesPreview;
    resolutions: Record<string, RecipeConflictResolution>;
  } | null>(null);

  const inventory = state?.recipesInventory ?? {
    taskSites: 0,
    imputations: 0,
    odooAssigned: 0,
    odooClosed: 0,
    total: 0,
  };

  async function handleExport() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await ask<ExportResponse>({ type: 'recipes-export' });
      if (!result.inventory.total) {
        setError('Todavía no tienes ninguna receta para exportar.');
        return;
      }
      downloadJson(result.filename, result.json);
      setNotice(`Recetas exportadas en ${result.filename}.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(file: File) {
    setBusy(true);
    setError('');
    setNotice('');
    setPending(null);
    try {
      if (file.size > MAX_RECIPES_FILE_BYTES) {
        setError('El archivo es demasiado grande (máximo 2 MB).');
        return;
      }
      const rawJson = await file.text();
      const response = await ask<PreviewResponse>({ type: 'recipes-preview', rawJson });
      if (!response.ok) {
        setError(response.error);
        return;
      }
      const resolutions: Record<string, RecipeConflictResolution> = {};
      for (const item of response.preview.items) {
        if (item.status === 'conflict') resolutions[item.id] = 'keep';
      }
      setPending({ filename: file.name, rawJson, preview: response.preview, resolutions });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function setResolution(id: string, value: RecipeConflictResolution) {
    setPending((current) =>
      current ? { ...current, resolutions: { ...current.resolutions, [id]: value } } : null,
    );
  }

  function setAllConflicts(value: RecipeConflictResolution) {
    setPending((current) => {
      if (!current) return null;
      const next = { ...current.resolutions };
      for (const item of current.preview.items) {
        if (item.status === 'conflict') next[item.id] = value;
      }
      return { ...current, resolutions: next };
    });
  }

  const willChangeCount = pending
    ? pending.preview.items.filter(
        (item) =>
          item.status === 'new' ||
          (item.status === 'conflict' && pending.resolutions[item.id] === 'replace'),
      ).length
    : 0;

  const missingForSelected = pending
    ? [
        ...new Set(
          pending.preview.items
            .filter(
              (item) =>
                (item.status === 'new' ||
                  (item.status === 'conflict' && pending.resolutions[item.id] === 'replace')) &&
                pending.preview.missingPermissionOrigins.includes(item.origin),
            )
            .map((item) => item.origin),
        ),
      ]
    : [];

  async function handleApply() {
    if (!pending) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      // Request missing host permissions inside the user click gesture; if declined,
      // the recipes are still imported safely and the user can grant access later.
      if (missingForSelected.length) {
        const patterns = [...new Set(missingForSelected.map(originPattern))];
        await chrome.permissions.request({ origins: patterns }).catch(() => false);
      }
      const response = await ask<ImportResponse>({
        type: 'recipes-import',
        rawJson: pending.rawJson,
        resolutions: pending.resolutions,
      });
      if (!response.ok) {
        setError(response.error);
        return;
      }
      onState(response.state);
      setPending(null);
      const { added, replaced, kept, unchanged, missingPermissionOrigins } = response.result;
      const summaryParts: string[] = [];
      if (added) summaryParts.push(added === 1 ? '1 nueva' : `${added} nuevas`);
      if (replaced)
        summaryParts.push(replaced === 1 ? '1 reemplazada' : `${replaced} reemplazadas`);
      if (kept) summaryParts.push(kept === 1 ? '1 conservada' : `${kept} conservadas`);
      if (unchanged) summaryParts.push(`${unchanged} sin cambios`);
      const permissionSuffix = missingPermissionOrigins.length
        ? ` Falta conceder permiso de acceso para: ${missingPermissionOrigins.join(', ')}.`
        : '';
      setNotice(
        `Importación completada (${summaryParts.join(', ') || 'sin cambios'}).${permissionSuffix}`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel stack">
      <div>
        <p className="eyebrow">Recetas portables</p>
        <h2>Exportar e importar recetas</h2>
        <p className="muted">
          Guarda en un archivo JSON lo que ha aprendido la extensión (lectura de tareas, pasos de
          imputación con huella HTML y sincronización de Odoo) para llevarlo a otro navegador. Nunca
          incluye sesiones, cookies, tokens, contraseñas ni datos personales.
        </p>
      </div>

      <p className="field__hint">{summarizeInventory(inventory)}</p>

      <div className="row row--wrap">
        <Button
          icon="download"
          variant="primary"
          disabled={busy || !inventory.total}
          onClick={() => void handleExport()}
        >
          Exportar recetas
        </Button>
        <Button
          icon="upload"
          variant="secondary"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          Importar recetas
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void handleFile(file);
          }}
        />
      </div>

      <ErrorText>{error}</ErrorText>
      {notice ? (
        <p className="form-ok" role="status">
          {notice}
        </p>
      ) : null}

      {pending ? (
        <div className="recipe-preview stack" role="region" aria-label="Vista previa de recetas">
          <div className="row row--wrap">
            <strong>{pending.filename}</strong>
            <span className="dim">Exportado el {formatDate(pending.preview.exportedAt)}</span>
          </div>
          <div className="row row--wrap">
            {pending.preview.newCount ? (
              <span className="badge badge--success">
                {pending.preview.newCount === 1 ? '1 nueva' : `${pending.preview.newCount} nuevas`}
              </span>
            ) : null}
            {pending.preview.conflictCount ? (
              <span className="badge badge--warning">
                {pending.preview.conflictCount === 1
                  ? '1 conflicto'
                  : `${pending.preview.conflictCount} conflictos`}
              </span>
            ) : null}
            {pending.preview.unchangedCount ? (
              <span className="badge">{pending.preview.unchangedCount} sin cambios</span>
            ) : null}
            <span className="spacer" />
            {pending.preview.conflictCount > 1 ? (
              <div className="row">
                <Button variant="ghost" onClick={() => setAllConflicts('keep')}>
                  Conservar todos
                </Button>
                <Button variant="ghost" onClick={() => setAllConflicts('replace')}>
                  Reemplazar todos
                </Button>
              </div>
            ) : null}
          </div>

          <ul className="list">
            {pending.preview.items.map((item) => (
              <li key={item.id} className="list-item recipe-item">
                <div className="row row--wrap" style={{ width: '100%' }}>
                  <strong>{item.name}</strong>
                  <span className="badge">{KIND_LABELS[item.kind]}</span>
                  <span className="spacer" />
                  <span
                    className={`badge ${
                      item.status === 'new'
                        ? 'badge--success'
                        : item.status === 'conflict'
                          ? 'badge--warning'
                          : ''
                    }`}
                  >
                    {item.status === 'new'
                      ? 'Nueva'
                      : item.status === 'conflict'
                        ? 'Conflicto'
                        : 'Igual'}
                  </span>
                </div>
                <span className="mono dim truncate">{item.origin}</span>
                <p className="field__hint">
                  Archivo: {describeMetrics(item.kind, item.incoming)}
                  {item.existing ? ` · Aquí: ${describeMetrics(item.kind, item.existing)}` : ''}
                </p>
                {item.status === 'conflict' ? (
                  <div
                    className="segmented recipe-conflict"
                    role="group"
                    aria-label={`Conflicto en ${item.name}`}
                  >
                    <button
                      type="button"
                      aria-pressed={(pending.resolutions[item.id] ?? 'keep') === 'keep'}
                      onClick={() => setResolution(item.id, 'keep')}
                    >
                      Conservar la actual
                    </button>
                    <button
                      type="button"
                      aria-pressed={pending.resolutions[item.id] === 'replace'}
                      onClick={() => setResolution(item.id, 'replace')}
                    >
                      Reemplazar por la del archivo
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          {missingForSelected.length ? (
            <Notice icon="info" title="Permisos de acceso">
              <p>
                Al importar se pedirá permiso de acceso para {missingForSelected.join(', ')}. Si no
                lo concedes ahora, las recetas se guardarán igual y podrás activarlo después.
              </p>
            </Notice>
          ) : null}

          <div className="row row--wrap">
            <Button
              variant="primary"
              icon="check"
              disabled={busy || willChangeCount === 0}
              onClick={() => void handleApply()}
            >
              {busy ? 'Importando…' : 'Aplicar importación'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setPending(null)}>
              Cancelar
            </Button>
            {willChangeCount === 0 ? (
              <span className="field__hint">
                Todas las recetas son iguales o están marcadas para conservar.
              </span>
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
