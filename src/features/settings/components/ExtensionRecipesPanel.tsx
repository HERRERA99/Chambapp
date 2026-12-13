import { useEffect, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import { Panel, Notice } from '../../../shared/ui/Panel';
import { Button } from '../../../shared/ui/Button';
import { useExtension } from '../../extension/useExtension';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { MAX_RECIPES_JSON_LENGTH } from '../../extension/protocol';
import type {
  PortableRecipesErrorCode,
  RecipeConflictResolution,
  RecipeImportItem,
  RecipeItemMetrics,
  RecipesInventory,
  RecipesPreview,
} from '../../extension/protocol';
import { tx } from '../../../i18n/tx';
import { currentLocale } from '../../../i18n';

function downloadJson(filename: string, json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function recipeErrorText(
  code: PortableRecipesErrorCode | undefined,
  detail: string | undefined,
  fallback: string,
): string {
  switch (code) {
    case 'FILE_TOO_LARGE':
      return tx('El archivo es demasiado grande (máximo 2 MB).');
    case 'INVALID_JSON':
      return tx('El archivo no es un JSON válido.');
    case 'INVALID_FORMAT':
      return tx('Este archivo no es una exportación de recetas de la extensión de Chambapp.');
    case 'NEWER_VERSION':
      return detail
        ? tx(
            'Este archivo usa una versión más reciente (v{{0}}). Actualiza la extensión para importarlo.',
            { 0: detail },
          )
        : tx('Este archivo usa una versión más reciente. Actualiza la extensión para importarlo.');
    case 'UNSUPPORTED_VERSION':
      return tx('La versión del formato de recetas no es compatible.');
    case 'INVALID_SCHEMA':
      return tx('El esquema del archivo de recetas no es válido o contiene alguna receta dañada.');
    case 'EMPTY_RECIPES':
      return tx('El archivo no contiene ninguna receta para importar.');
    case 'TOO_MANY_SITES':
      return tx('No se pueden importar todas las webs: el límite es de 20 apps de tareas.');
    default:
      return fallback;
  }
}

function kindLabel(kind: RecipeImportItem['kind']): string {
  switch (kind) {
    case 'site-fields':
      return tx('Lectura de tareas');
    case 'site-imputation':
      return tx('Imputación');
    case 'odoo-assigned':
      return tx('Sincronizar asignadas (Odoo)');
    case 'odoo-closed':
      return tx('Tareas cerradas (Odoo)');
  }
}

function describeMetrics(kind: RecipeImportItem['kind'], metrics: RecipeItemMetrics): string {
  switch (kind) {
    case 'site-fields':
      return metrics.count === 1 ? tx('1 campo') : tx('{{0}} campos', { 0: metrics.count });
    case 'site-imputation': {
      const steps = metrics.count === 1 ? tx('1 paso') : tx('{{0}} pasos', { 0: metrics.count });
      return metrics.extra ? tx('{{0}} · huella HTML', { 0: steps }) : steps;
    }
    case 'odoo-assigned': {
      const filters =
        metrics.count === 0
          ? tx('sin filtros')
          : metrics.count === 1
            ? tx('1 filtro')
            : tx('{{0}} filtros', { 0: metrics.count });
      return metrics.extra ? tx('{{0}} · paginación', { 0: filters }) : filters;
    }
    case 'odoo-closed':
      return metrics.count === 1 ? tx('1 estado') : tx('{{0}} estados', { 0: metrics.count });
  }
}

function inventoryLine(inventory: RecipesInventory): string {
  if (!inventory.total) return tx('Todavía no tienes ninguna receta guardada en la extensión.');
  const parts: string[] = [];
  if (inventory.taskSites)
    parts.push(
      inventory.taskSites === 1
        ? tx('1 app de lectura de tareas')
        : tx('{{0}} apps de lectura de tareas', { 0: inventory.taskSites }),
    );
  if (inventory.imputations)
    parts.push(
      inventory.imputations === 1
        ? tx('1 receta de imputación')
        : tx('{{0}} recetas de imputación', { 0: inventory.imputations }),
    );
  const syncCount = inventory.odooAssigned + inventory.odooClosed;
  if (syncCount)
    parts.push(
      syncCount === 1
        ? tx('1 receta de sincronización de Odoo')
        : tx('{{0}} recetas de sincronización de Odoo', { 0: syncCount }),
    );
  return tx('Guardadas en la extensión: {{0}}.', { 0: parts.join(' · ') });
}

function formatInstant(iso: string): string {
  const dt = DateTime.fromISO(iso);
  if (!dt.isValid) return iso;
  return dt.setLocale(currentLocale()).toFormat(tx("d LLL yyyy 'a las' HH:mm"));
}

/** Portable export/import of learned extension recipes from Settings → Extensión. */
export function ExtensionRecipesPanel() {
  const extension = useExtension();
  const notify = useFeedback();
  const fileInput = useRef<HTMLInputElement>(null);
  const [inventory, setInventory] = useState<RecipesInventory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [missingAfterImport, setMissingAfterImport] = useState<string[]>([]);
  const [pending, setPending] = useState<{
    filename: string;
    rawJson: string;
    preview: RecipesPreview;
    resolutions: Record<string, RecipeConflictResolution>;
  } | null>(null);

  useEffect(() => {
    if (!extension.available || !extension.recipes.supported) return;
    let cancelled = false;
    void extension.recipes.summary().then((reply) => {
      if (!cancelled && reply.ok && reply.inventory) setInventory(reply.inventory);
    });
    return () => {
      cancelled = true;
    };
  }, [extension.available, extension.recipes]);

  if (!extension.available) return null;

  if (!extension.recipes.supported) {
    return (
      <Panel title={tx('Recetas portables')} icon="file">
        <p className="muted">
          {tx(
            'Actualiza la extensión para exportar e importar tus recetas de lectura, imputación y sincronización.',
          )}
        </p>
      </Panel>
    );
  }

  async function handleExport() {
    setBusy(true);
    setError('');
    setMissingAfterImport([]);
    try {
      const reply = await extension.recipes.exportRecipes();
      if (!reply.ok || !reply.json || !reply.filename) {
        setError(reply.error || tx('No se pudieron exportar las recetas.'));
        return;
      }
      if (reply.inventory) setInventory(reply.inventory);
      if (!reply.inventory?.total) {
        setError(tx('Todavía no tienes ninguna receta para exportar.'));
        return;
      }
      downloadJson(reply.filename, reply.json);
      notify(tx('Recetas exportadas en {{0}}.', { 0: reply.filename }));
    } finally {
      setBusy(false);
    }
  }

  async function handleFile(file: File) {
    setBusy(true);
    setError('');
    setMissingAfterImport([]);
    setPending(null);
    try {
      if (file.size > MAX_RECIPES_JSON_LENGTH) {
        setError(tx('El archivo es demasiado grande (máximo 2 MB).'));
        return;
      }
      const rawJson = await file.text();
      const reply = await extension.recipes.previewImport(rawJson);
      if (!reply.ok || !reply.preview) {
        setError(recipeErrorText(reply.errorCode, reply.errorDetail, reply.error));
        return;
      }
      const resolutions: Record<string, RecipeConflictResolution> = {};
      for (const item of reply.preview.items) {
        if (item.status === 'conflict') resolutions[item.id] = 'keep';
      }
      setPending({ filename: file.name, rawJson, preview: reply.preview, resolutions });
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
    setMissingAfterImport([]);
    try {
      const reply = await extension.recipes.applyImport(pending.rawJson, pending.resolutions);
      if (!reply.ok || !reply.result) {
        setError(recipeErrorText(reply.errorCode, reply.errorDetail, reply.error));
        return;
      }
      if (reply.inventory) setInventory(reply.inventory);
      setPending(null);
      setMissingAfterImport(reply.result.missingPermissionOrigins);
      const { added, replaced, kept } = reply.result;
      const parts: string[] = [];
      if (added) parts.push(added === 1 ? tx('1 nueva') : tx('{{0}} nuevas', { 0: added }));
      if (replaced)
        parts.push(
          replaced === 1 ? tx('1 reemplazada') : tx('{{0}} reemplazadas', { 0: replaced }),
        );
      if (kept) parts.push(kept === 1 ? tx('1 conservada') : tx('{{0}} conservadas', { 0: kept }));
      notify(
        parts.length
          ? tx('Recetas importadas: {{0}}.', { 0: parts.join(', ') })
          : tx('No se modificó ninguna receta.'),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title={tx('Recetas portables')} icon="file">
      <p className="muted">
        {tx(
          'Exporta en un archivo JSON lo que ha aprendido la extensión (lectura de tareas, pasos de imputación con huella HTML y sincronización de Odoo) para llevarlo a otro navegador. Nunca incluye sesiones, cookies, tokens, contraseñas ni datos personales.',
        )}
      </p>
      {inventory ? (
        <p className="field__hint ext-recipes__summary">{inventoryLine(inventory)}</p>
      ) : null}
      <div className="actions">
        <Button
          icon="download"
          disabled={busy || !inventory?.total}
          onClick={() => void handleExport()}
        >
          {tx('Exportar recetas')}
        </Button>
        <Button
          variant="ghost"
          icon="upload"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          {tx('Importar recetas')}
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

      {error ? (
        <p role="alert" className="form-error ext-recipes__alert">
          {error}
        </p>
      ) : null}

      {missingAfterImport.length ? (
        <div className="ext-recipes__alert">
          <Notice title={tx('Faltan permisos en la extensión')}>
            {tx('Abre los ajustes de la extensión para conceder acceso a: {{0}}.', {
              0: missingAfterImport.join(', '),
            })}
          </Notice>
        </div>
      ) : null}

      {pending ? (
        <div
          className="storage-preview ext-recipes__preview"
          role="region"
          aria-label={tx('Vista previa de recetas')}
        >
          <div className="ext-recipes__head">
            <p>
              <strong>{pending.filename}</strong>{' '}
              <span className="dim">
                {tx('· Exportado el {{0}}', { 0: formatInstant(pending.preview.exportedAt) })}
              </span>
            </p>
            {pending.preview.conflictCount > 1 ? (
              <div className="actions">
                <Button variant="ghost" onClick={() => setAllConflicts('keep')}>
                  {tx('Conservar todos')}
                </Button>
                <Button variant="ghost" onClick={() => setAllConflicts('replace')}>
                  {tx('Reemplazar todos')}
                </Button>
              </div>
            ) : null}
          </div>

          <ul className="ext-recipes__list">
            {pending.preview.items.map((item) => (
              <li key={item.id} className="ext-recipes__item">
                <div className="ext-recipes__item-top">
                  <strong>{item.name}</strong>
                  <span className="badge">{kindLabel(item.kind)}</span>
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
                      ? tx('Nueva')
                      : item.status === 'conflict'
                        ? tx('Conflicto')
                        : tx('Igual')}
                  </span>
                </div>
                <span className="mono dim">{item.origin}</span>
                <span className="field__hint">
                  {item.existing
                    ? tx('Archivo: {{0}} · Aquí: {{1}}', {
                        0: describeMetrics(item.kind, item.incoming),
                        1: describeMetrics(item.kind, item.existing),
                      })
                    : tx('Archivo: {{0}}', {
                        0: describeMetrics(item.kind, item.incoming),
                      })}
                </span>
                {item.status === 'conflict' ? (
                  <div
                    className="segmented ext-recipes__conflict"
                    role="group"
                    aria-label={tx('Conflicto en {{0}}', { 0: item.name })}
                  >
                    <button
                      type="button"
                      aria-pressed={(pending.resolutions[item.id] ?? 'keep') === 'keep'}
                      onClick={() => setResolution(item.id, 'keep')}
                    >
                      {tx('Conservar la actual')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={pending.resolutions[item.id] === 'replace'}
                      onClick={() => setResolution(item.id, 'replace')}
                    >
                      {tx('Reemplazar por la del archivo')}
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          {missingForSelected.length ? (
            <Notice title={tx('Permisos de acceso')}>
              {tx(
                'Las recetas se guardarán ahora, pero después tendrás que conceder permiso en los ajustes de la extensión para: {{0}}.',
                { 0: missingForSelected.join(', ') },
              )}
            </Notice>
          ) : null}

          <div className="actions">
            <Button
              variant="primary"
              icon="check"
              disabled={busy || willChangeCount === 0}
              onClick={() => void handleApply()}
            >
              {busy ? tx('Importando…') : tx('Aplicar importación')}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setPending(null)}>
              {tx('Cancelar')}
            </Button>
          </div>
          {willChangeCount === 0 ? (
            <p className="field__hint">
              {tx('Todas las recetas son iguales o están marcadas para conservar.')}
            </p>
          ) : null}
        </div>
      ) : null}
    </Panel>
  );
}
