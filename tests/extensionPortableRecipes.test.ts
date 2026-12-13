import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_RECIPES_FILE_BYTES,
  ODOO_SYNC_STORAGE_PREFIX,
  RECIPES_FORMAT,
  RECIPES_VERSION,
  applyRecipesImport,
  exportRecipesFromStorage,
  parsePortableRecipes,
  planRecipesImport,
  recipeItemId,
  recipesExportFilename,
  recipesStorageUpdates,
  summarizeRecipes,
} from '../extension/src/shared/portableRecipes.ts';
import type { StoredRecipes } from '../extension/src/shared/portableRecipes.ts';
import { FINGERPRINT_ATTRIBUTES } from '../extension/src/shared/elementFingerprint.ts';
import type { ElementFingerprint } from '../extension/src/shared/elementFingerprint.ts';
import type { ImputeRecipe } from '../extension/src/shared/imputeRecipe.ts';
import type {
  AssignedRecipe,
  ClosedRecipe,
  SyncTarget,
} from '../extension/src/shared/odooSyncRecipe.ts';
import { FIELD_KEYS, MAX_TASK_SITES, TASK_SITES_KEY } from '../extension/src/shared/taskSites.ts';
import type { TaskSite } from '../extension/src/shared/taskSites.ts';

const odooOrigin = 'https://empresa.odoo.com';
const jiraOrigin = 'https://empresa.atlassian.net';

const sampleFingerprint: ElementFingerprint = {
  tag: 'button',
  attrs: { name: 'save', type: 'button', 'aria-label': 'Guardar' },
  classes: ['btn', 'btn-primary'],
  path: ['div.modal-footer', 'div.modal-content'],
  scope: 'Registrar horas',
  inDialog: true,
  nth: 0,
  peers: 2,
};

const sampleImputation: ImputeRecipe = {
  steps: [
    {
      kind: 'click',
      target: {
        selector: 'button[data-testid="open-log"]',
        text: 'Log work',
        label: '',
        fingerprint: { ...sampleFingerprint, inDialog: false, scope: '', peers: 1 },
      },
    },
    {
      kind: 'fill',
      value: 'date',
      target: { selector: 'input[name="date"]', text: '', label: 'Fecha' },
    },
    {
      kind: 'fill',
      value: 'description',
      target: { selector: 'textarea[name="name"]', text: '', label: 'Descripción' },
    },
    {
      kind: 'fill',
      value: 'hours',
      target: { selector: 'input[name="unit_amount"]', text: '', label: 'Horas' },
    },
    {
      kind: 'choose',
      option: 'dev',
      optionText: 'Desarrollo',
      target: { selector: 'select[name="activity"]', text: '', label: 'Actividad' },
    },
    {
      kind: 'save',
      target: {
        selector: 'button[name="save"]',
        text: 'Guardar',
        label: '',
        fingerprint: sampleFingerprint,
      },
    },
  ],
  dateFormat: 'dmy',
  hoursFormat: 'clock',
  updatedAt: 1_700_000_000_000,
};

const sampleJiraSite: TaskSite = {
  origin: jiraOrigin,
  name: 'Jira',
  page: { path: ['browse', '*'], hash: [], query: [] },
  fields: {
    title: { selector: 'h1[data-testid="summary"]', label: 'Resumen' },
    code: { selector: 'a[data-testid="issue-key"]', label: 'Clave' },
    hours: { selector: '[data-testid="estimate"]', label: 'Estimación' },
  },
  imputation: sampleImputation,
  updatedAt: 1_700_000_000_000,
};

const syncButton: SyncTarget = {
  selector: 'button[name="favorite"]',
  text: 'Mis tareas',
  fingerprint: { ...sampleFingerprint, inDialog: false, scope: '', peers: 1 },
  fullPath: ['html.web', 'body', 'div.control', 'button.btn.btn-primary'],
};

const syncTaskLink: SyncTarget = {
  selector: '.card > a',
  text: 'Tarea de ejemplo',
  fingerprint: {
    tag: 'a',
    attrs: {},
    classes: ['task-link'],
    path: ['div.card'],
    scope: '',
    inDialog: false,
    nth: 0,
    peers: 1,
  },
  fullPath: ['html.web', 'body', 'main', 'div.card', 'a.task-link'],
};

const sampleAssigned: AssignedRecipe = {
  listUrl: `${odooOrigin}/odoo/my-tasks`,
  steps: [syncButton],
  taskLink: syncTaskLink,
  nextPage: syncButton,
};

const sampleClosed: ClosedRecipe = {
  status: syncButton,
  closedTexts: ['Hecho', 'Cerrada'],
};

test('export uses an explicit allowlist and never leaks sessions, cookies, tokens, credentials or personal data', () => {
  const secretMarkers = [
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.SECRET_JWT',
    'REFRESH_TOKEN_SECRET_999',
    'SESSION_COOKIE_ABC123',
    'MASTER_VAULT_PASSWORD_XYZ',
    'CREDENTIAL_SECRET_PASS_42',
    'persona.real@empresa.example',
    '11111111-2222-4333-8444-555555555555',
    'Parte privado de nómina',
    'Bearer TOP_SECRET_BEARER',
    'CSRF_LEAK_TOKEN',
    'EXTRA_PERSONAL_NOTE',
  ];

  // Raw chrome.storage.local dump mixing sensitive storage keys with poisoned recipe objects.
  const rawStorage: Record<string, unknown> = {
    'sb-proj-auth-token': {
      access_token: secretMarkers[0],
      refresh_token: secretMarkers[1],
      user: { id: secretMarkers[6], email: secretMarkers[5] },
    },
    chambapp_settings_v1: {
      backend: 'local',
      localOrigin: 'http://127.0.0.1:47800',
      odooOrigin,
      odooDateFormat: 'dmy',
      autoLockMinutes: 15,
    },
    chambapp_last_account: `nube:${secretMarkers[6]}`,
    chambapp_last_user: secretMarkers[6],
    chambapp_vault_key: secretMarkers[3],
    credentials_cache: [{ password: secretMarkers[4], email: secretMarkers[5] }],
    cookies: secretMarkers[2],
    chambapp_odoo_queue_v1: [
      {
        id: secretMarkers[6],
        request: { userId: secretMarkers[6], descripcion: secretMarkers[7] },
      },
    ],
    [TASK_SITES_KEY]: [
      {
        ...sampleJiraSite,
        // Poisoned extra keys at every nesting level:
        token: secretMarkers[0],
        cookie: secretMarkers[2],
        password: secretMarkers[4],
        email: secretMarkers[5],
        userId: secretMarkers[6],
        headers: { Authorization: secretMarkers[8] },
        page: { ...sampleJiraSite.page, secret: secretMarkers[3] },
        fields: {
          ...sampleJiraSite.fields,
          title: { ...sampleJiraSite.fields.title, cookie: secretMarkers[2] },
          passwordField: { selector: 'input[type="password"]', label: secretMarkers[4] },
        },
        imputation: {
          ...sampleImputation,
          session: secretMarkers[2],
          steps: sampleImputation.steps.map((step) => ({
            ...step,
            authToken: secretMarkers[0],
            target: {
              ...step.target,
              cookie: secretMarkers[2],
              ...(step.target.fingerprint
                ? {
                    fingerprint: {
                      ...step.target.fingerprint,
                      userEmail: secretMarkers[5],
                      attrs: {
                        ...step.target.fingerprint.attrs,
                        'data-token': secretMarkers[0],
                        authorization: secretMarkers[8],
                      },
                    },
                  }
                : {}),
            },
          })),
        },
      },
    ],
    [`${ODOO_SYNC_STORAGE_PREFIX}assigned:${odooOrigin}`]: {
      ...sampleAssigned,
      listUrl: `${odooOrigin}/odoo/my-tasks?debug=1&token=${secretMarkers[0]}&session_id=${secretMarkers[2]}#action=12&csrf_token=${secretMarkers[9]}&model=project.task`,
      cookie: secretMarkers[2],
      email: secretMarkers[5],
      taskLink: {
        ...syncTaskLink,
        secretNote: secretMarkers[10],
        fingerprint: {
          ...syncTaskLink.fingerprint,
          attrs: { 'data-secret': secretMarkers[3] },
          token: secretMarkers[0],
        },
      },
    },
    [`${ODOO_SYNC_STORAGE_PREFIX}closed:${odooOrigin}`]: {
      ...sampleClosed,
      password: secretMarkers[4],
      status: { ...syncButton, session: secretMarkers[2] },
    },
  };

  const now = new Date('2026-12-12T10:30:00.000Z');
  const bundle = exportRecipesFromStorage(rawStorage, now);
  const serialized = JSON.stringify(bundle);

  // 1. None of the sensitive values may appear anywhere in the exported JSON.
  for (const marker of secretMarkers) {
    assert.equal(serialized.includes(marker), false, `Found leaked value: ${marker}`);
  }

  // 2. Explicit allowlist check on every key at every nesting level.
  assert.deepEqual(Object.keys(bundle).sort(), ['exportado_en', 'formato', 'recetas', 'version']);
  assert.equal(bundle.formato, RECIPES_FORMAT);
  assert.equal(bundle.version, RECIPES_VERSION);
  assert.equal(bundle.exportado_en, '2026-12-12T10:30:00.000Z');
  assert.deepEqual(Object.keys(bundle.recetas).sort(), ['odooSync', 'taskSites']);

  const allowedFpKeys = new Set([
    'tag',
    'attrs',
    'classes',
    'path',
    'scope',
    'inDialog',
    'nth',
    'peers',
  ]);
  const allowedFpAttrs = new Set<string>([...FINGERPRINT_ATTRIBUTES, 'id']);
  const checkFp = (fp: ElementFingerprint) => {
    for (const key of Object.keys(fp))
      assert.ok(allowedFpKeys.has(key), `Unexpected fp key: ${key}`);
    for (const attr of Object.keys(fp.attrs))
      assert.ok(allowedFpAttrs.has(attr), `Unexpected fp attr: ${attr}`);
  };

  assert.equal(bundle.recetas.taskSites.length, 1);
  const exportedSite = bundle.recetas.taskSites[0]!;
  assert.deepEqual(Object.keys(exportedSite).sort(), [
    'fields',
    'imputation',
    'name',
    'origin',
    'page',
    'updatedAt',
  ]);
  assert.deepEqual(Object.keys(exportedSite.page).sort(), ['hash', 'path', 'query']);
  for (const fieldKey of Object.keys(exportedSite.fields)) {
    assert.ok(
      (FIELD_KEYS as readonly string[]).includes(fieldKey),
      `Unexpected field: ${fieldKey}`,
    );
    const pick = exportedSite.fields[fieldKey as keyof typeof exportedSite.fields]!;
    assert.deepEqual(Object.keys(pick).sort(), ['label', 'selector']);
  }
  assert.ok(exportedSite.imputation);
  assert.deepEqual(Object.keys(exportedSite.imputation).sort(), [
    'dateFormat',
    'hoursFormat',
    'steps',
    'updatedAt',
  ]);
  for (const step of exportedSite.imputation.steps) {
    const expectedStepKeys =
      step.kind === 'fill'
        ? ['kind', 'target', 'value']
        : step.kind === 'choose'
          ? ['kind', 'option', 'optionText', 'target']
          : ['kind', 'target'];
    assert.deepEqual(Object.keys(step).sort(), expectedStepKeys);
    const expectedTargetKeys = step.target.fingerprint
      ? ['fingerprint', 'label', 'selector', 'text']
      : ['label', 'selector', 'text'];
    assert.deepEqual(Object.keys(step.target).sort(), expectedTargetKeys);
    if (step.target.fingerprint) checkFp(step.target.fingerprint);
  }

  assert.equal(bundle.recetas.odooSync.length, 1);
  const exportedSync = bundle.recetas.odooSync[0]!;
  assert.deepEqual(Object.keys(exportedSync).sort(), ['assigned', 'closed', 'origin']);
  assert.ok(exportedSync.assigned);
  assert.deepEqual(Object.keys(exportedSync.assigned).sort(), [
    'listUrl',
    'nextPage',
    'steps',
    'taskLink',
  ]);
  assert.equal(
    exportedSync.assigned.listUrl,
    `${odooOrigin}/odoo/my-tasks?debug=1#action=12&model=project.task`,
  );
  for (const target of [
    ...exportedSync.assigned.steps,
    exportedSync.assigned.taskLink,
    exportedSync.assigned.nextPage!,
  ]) {
    assert.deepEqual(Object.keys(target).sort(), ['fingerprint', 'fullPath', 'selector', 'text']);
    checkFp(target.fingerprint);
  }
  assert.ok(exportedSync.closed);
  assert.deepEqual(Object.keys(exportedSync.closed).sort(), ['closedTexts', 'status']);
  assert.deepEqual(Object.keys(exportedSync.closed.status).sort(), [
    'fingerprint',
    'fullPath',
    'selector',
    'text',
  ]);
  checkFp(exportedSync.closed.status.fingerprint);

  assert.equal(recipesExportFilename(now), 'chambapp-recetas-2026-12-12.json');
  assert.deepEqual(summarizeRecipes(bundle.recetas), {
    taskSites: 1,
    imputations: 1,
    odooAssigned: 1,
    odooClosed: 1,
    total: 4,
  });
});

test('export and parsePortableRecipes round-trip all recipe types cleanly and strip extra keys on import', () => {
  const rawStorage: Record<string, unknown> = {
    [TASK_SITES_KEY]: [sampleJiraSite],
    [`${ODOO_SYNC_STORAGE_PREFIX}assigned:${odooOrigin}`]: sampleAssigned,
    [`${ODOO_SYNC_STORAGE_PREFIX}closed:${odooOrigin}`]: sampleClosed,
  };
  const bundle = exportRecipesFromStorage(rawStorage, new Date('2026-12-12T12:00:00.000Z'));
  // Add an unexpected key into the JSON before parsing to ensure import also allowlists.
  const tampered = JSON.stringify({
    ...bundle,
    extraSecret: 'SHOULD_BE_DROPPED',
    recetas: {
      ...bundle.recetas,
      taskSites: [{ ...bundle.recetas.taskSites[0], session: 'DROP_ME' }],
    },
  });
  const parsed = parsePortableRecipes(tampered);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.bundle, bundle);
  assert.equal(JSON.stringify(parsed.bundle).includes('DROP_ME'), false);
  assert.equal(JSON.stringify(parsed.bundle).includes('SHOULD_BE_DROPPED'), false);
});

test('parsePortableRecipes validates size, JSON, format, version and strict schema', () => {
  const validBundle = exportRecipesFromStorage(
    {
      [TASK_SITES_KEY]: [sampleJiraSite],
      [`${ODOO_SYNC_STORAGE_PREFIX}assigned:${odooOrigin}`]: sampleAssigned,
    },
    new Date('2026-12-12T12:00:00.000Z'),
  );

  assert.equal(parsePortableRecipes('x'.repeat(MAX_RECIPES_FILE_BYTES + 1)).ok, false);
  const tooLarge = parsePortableRecipes('x'.repeat(MAX_RECIPES_FILE_BYTES + 1));
  assert.equal(!tooLarge.ok && tooLarge.code, 'FILE_TOO_LARGE');

  const badJson = parsePortableRecipes('{broken');
  assert.equal(!badJson.ok && badJson.code, 'INVALID_JSON');

  const wrongFormat = parsePortableRecipes(JSON.stringify({ ...validBundle, formato: 'other' }));
  assert.equal(!wrongFormat.ok && wrongFormat.code, 'INVALID_FORMAT');

  const newerVersion = parsePortableRecipes(JSON.stringify({ ...validBundle, version: 2 }));
  assert.equal(!newerVersion.ok && newerVersion.code, 'NEWER_VERSION');
  assert.equal(!newerVersion.ok && newerVersion.detail, '2');

  const badVersion = parsePortableRecipes(JSON.stringify({ ...validBundle, version: 0 }));
  assert.equal(!badVersion.ok && badVersion.code, 'UNSUPPORTED_VERSION');

  const empty = parsePortableRecipes(
    JSON.stringify({ ...validBundle, recetas: { taskSites: [], odooSync: [] } }),
  );
  assert.equal(!empty.ok && empty.code, 'EMPTY_RECIPES');

  const schemaCases: unknown[] = [
    { ...validBundle, exportado_en: 'not-a-date' },
    { ...validBundle, recetas: null },
    { ...validBundle, recetas: { taskSites: 'nope', odooSync: [] } },
    // Duplicate TaskSite origin
    {
      ...validBundle,
      recetas: { taskSites: [sampleJiraSite, sampleJiraSite], odooSync: [] },
    },
    // Site with credentials in origin
    {
      ...validBundle,
      recetas: {
        taskSites: [{ ...sampleJiraSite, origin: 'https://user:pass@empresa.atlassian.net' }],
        odooSync: [],
      },
    },
    // Empty site (no fields and no imputation)
    {
      ...validBundle,
      recetas: {
        taskSites: [{ ...sampleJiraSite, fields: {}, imputation: undefined }],
        odooSync: [],
      },
    },
    // Corrupt imputation must fail schema instead of being silently dropped
    {
      ...validBundle,
      recetas: {
        taskSites: [
          {
            ...sampleJiraSite,
            imputation: {
              ...sampleImputation,
              steps: [{ kind: 'click', target: { selector: '' } }],
            },
          },
        ],
        odooSync: [],
      },
    },
    // Corrupt fingerprint inside imputation
    {
      ...validBundle,
      recetas: {
        taskSites: [
          {
            ...sampleJiraSite,
            imputation: {
              ...sampleImputation,
              steps: sampleImputation.steps.map((step, index) =>
                index === 0
                  ? { ...step, target: { ...step.target, fingerprint: { tag: '123' } } }
                  : step,
              ),
            },
          },
        ],
        odooSync: [],
      },
    },
    // Corrupt Odoo sync listUrl on another origin
    {
      ...validBundle,
      recetas: {
        taskSites: [],
        odooSync: [
          {
            origin: odooOrigin,
            assigned: { ...sampleAssigned, listUrl: 'https://evil.example/odoo/my-tasks' },
          },
        ],
      },
    },
    // Corrupt Odoo closed recipe (empty closedTexts)
    {
      ...validBundle,
      recetas: {
        taskSites: [],
        odooSync: [{ origin: odooOrigin, closed: { status: syncButton, closedTexts: [] } }],
      },
    },
  ];

  for (const invalid of schemaCases) {
    const result = parsePortableRecipes(JSON.stringify(invalid));
    assert.equal(result.ok, false, JSON.stringify(invalid).slice(0, 120));
    if (!result.ok) assert.equal(result.code, 'INVALID_SCHEMA');
  }
});

test('planRecipesImport and applyRecipesImport handle new, unchanged, partial merges and conflict choices safely', () => {
  const untouchedOrigin = 'https://redmine.example.com';
  const untouchedSite: TaskSite = {
    origin: untouchedOrigin,
    name: 'Redmine',
    page: { path: ['issues', '*'], hash: [], query: [] },
    fields: { title: { selector: 'h2', label: 'Asunto' } },
    updatedAt: 100,
  };

  const current: StoredRecipes = {
    taskSites: [
      untouchedSite,
      // Jira has existing fields (different from incoming) and NO imputation yet
      {
        origin: jiraOrigin,
        name: 'Jira local',
        page: { path: ['browse', '*'], hash: [], query: [] },
        fields: { title: { selector: 'h1.old', label: 'Título' } },
        updatedAt: 200,
      },
    ],
    odooSync: [
      {
        origin: odooOrigin,
        assigned: sampleAssigned, // Identical to incoming
        closed: { status: syncButton, closedTexts: ['Cerrada'] }, // Conflicts with incoming
      },
    ],
  };

  const incoming = exportRecipesFromStorage(
    {
      [TASK_SITES_KEY]: [sampleJiraSite],
      [`${ODOO_SYNC_STORAGE_PREFIX}assigned:${odooOrigin}`]: sampleAssigned,
      [`${ODOO_SYNC_STORAGE_PREFIX}closed:${odooOrigin}`]: sampleClosed,
    },
    new Date('2026-12-12T15:00:00.000Z'),
  );

  const plan = planRecipesImport(current, incoming);
  assert.equal(plan.newCount, 1); // Jira imputation is new (doesn't conflict with existing Jira fields!)
  assert.equal(plan.conflictCount, 2); // Jira fields + Odoo closed
  assert.equal(plan.unchangedCount, 1); // Odoo assigned is identical

  const byId = new Map(plan.items.map((item) => [item.id, item]));
  assert.equal(byId.get(recipeItemId('site-fields', jiraOrigin))?.status, 'conflict');
  assert.equal(byId.get(recipeItemId('site-imputation', jiraOrigin))?.status, 'new');
  assert.equal(byId.get(recipeItemId('odoo-assigned', odooOrigin))?.status, 'unchanged');
  assert.equal(byId.get(recipeItemId('odoo-closed', odooOrigin))?.status, 'conflict');

  // Keep Jira fields (conflict -> keep), replace Odoo closed (conflict -> replace).
  const applied = applyRecipesImport(
    current,
    incoming,
    {
      [recipeItemId('site-fields', jiraOrigin)]: 'keep',
      [recipeItemId('odoo-closed', odooOrigin)]: 'replace',
    },
    'keep',
    new Date('2026-12-12T16:00:00.000Z'),
  );
  assert.equal(applied.ok, true);
  if (!applied.ok) return;

  assert.deepEqual(applied.result, { added: 1, replaced: 1, kept: 1, unchanged: 1 });

  // Untouched Redmine site stays completely intact.
  const redmine = applied.next.taskSites.find((site) => site.origin === untouchedOrigin);
  assert.deepEqual(redmine, untouchedSite);

  // Jira kept its original fields AND received the new imputation recipe!
  const jira = applied.next.taskSites.find((site) => site.origin === jiraOrigin)!;
  assert.equal(jira.name, 'Jira local');
  assert.deepEqual(jira.fields, { title: { selector: 'h1.old', label: 'Título' } });
  assert.ok(jira.imputation);
  assert.equal(jira.imputation.steps.length, sampleImputation.steps.length);

  // Odoo assigned stayed unchanged; Odoo closed was replaced.
  const sync = applied.next.odooSync.find((entry) => entry.origin === odooOrigin)!;
  assert.deepEqual(sync.assigned, sampleAssigned);
  assert.deepEqual(sync.closed, sampleClosed);

  // Storage updates touch ONLY TASK_SITES_KEY and the replaced Odoo closed key.
  const updates = recipesStorageUpdates(current, applied.next);
  assert.deepEqual(Object.keys(updates).sort(), [
    `${ODOO_SYNC_STORAGE_PREFIX}closed:${odooOrigin}`,
    TASK_SITES_KEY,
  ]);
});

test('applyRecipesImport defaults unresolved conflicts to keep and enforces MAX_TASK_SITES', () => {
  const existingSites: TaskSite[] = Array.from({ length: MAX_TASK_SITES }, (_, index) => ({
    origin: `https://site-${index}.example.com`,
    name: `Site ${index}`,
    page: { path: ['task', '*'], hash: [], query: [] },
    fields: { title: { selector: 'h1', label: 'Title' } },
    updatedAt: 10,
  }));

  const incomingExtra = exportRecipesFromStorage(
    { [TASK_SITES_KEY]: [sampleJiraSite] },
    new Date('2026-12-12T15:00:00.000Z'),
  );
  const overflow = applyRecipesImport({ taskSites: existingSites, odooSync: [] }, incomingExtra);
  assert.equal(overflow.ok, false);
  if (!overflow.ok) assert.equal(overflow.code, 'TOO_MANY_SITES');

  // Unresolved conflict on an existing site defaults safely to 'keep'.
  const conflicting = exportRecipesFromStorage(
    {
      [TASK_SITES_KEY]: [
        {
          ...existingSites[0]!,
          name: 'Updated Name',
          fields: { title: { selector: 'h2', label: 'New' } },
        },
      ],
    },
    new Date('2026-12-12T15:00:00.000Z'),
  );
  const kept = applyRecipesImport({ taskSites: existingSites, odooSync: [] }, conflicting, {});
  assert.equal(kept.ok, true);
  if (!kept.ok) return;
  assert.deepEqual(kept.result, { added: 0, replaced: 0, kept: 1, unchanged: 0 });
  assert.equal(kept.next.taskSites[0]!.name, 'Site 0');
  assert.deepEqual(
    recipesStorageUpdates({ taskSites: existingSites, odooSync: [] }, kept.next),
    {},
  );
});
