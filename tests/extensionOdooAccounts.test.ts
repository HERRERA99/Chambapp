import assert from 'node:assert/strict';
import test from 'node:test';
import { readOdooAccounts } from '../extension/src/shared/odooAccounts.ts';
import { needsAccountUpdate } from '../extension/src/shared/odooSync.ts';
import { isLocalOperation } from '../src/features/extension/protocol.ts';

const origin = 'https://empresa.odoo.com';
const account = { cuenta_analitica: 'Interna', codigo_cuenta_analitica: 'INT' };
const empty = { cuenta_analitica: null, codigo_cuenta_analitica: null };
const link = { origin, recordId: 7, url: origin + '/odoo/project.task/7' };

test('reads only project and analytic fields in batches in the configured Odoo tab', async (t) => {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL(origin) });
  t.after(() => Reflect.deleteProperty(globalThis, 'location'));
  const calls: unknown[] = [];
  const responses = [
    {
      result: [
        { id: 7, project_id: [1, 'Equipo'] },
        { id: 8, project_id: [1, 'Equipo'] },
        { id: 9, project_id: [2, 'Otro'] },
        { id: 10, project_id: [3, 'Sin cuenta'] },
        { id: 11, project_id: [4, 'Sin permiso'] },
      ],
    },
    { error: { message: 'Invalid field' } },
    {
      result: [
        { id: 1, account_id: [20, '[INT] Interna'] },
        { id: 2, account_id: [21, 'Servicios'] },
        { id: 3, account_id: false },
      ],
    },
    {
      result: [
        { id: 21, name: 'Servicios', code: false },
        { id: 20, name: ' Interna ', code: 'INT' },
      ],
    },
  ];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const { params } = JSON.parse(String(init.body));
    assert.equal(url, origin + '/web/dataset/call_kw/' + params.model + '/read');
    assert.equal(init.credentials, 'same-origin');
    assert.equal(params.method, 'read');
    calls.push([params.model, params.args[0], params.kwargs.fields]);
    return Response.json(responses.shift());
  });
  assert.deepEqual(await readOdooAccounts('https://otro.example', [7]), {});
  assert.equal(calls.length, 0);
  assert.deepEqual(await readOdooAccounts(origin, [7, 8, 9, 10, 11]), {
    7: account,
    8: account,
    9: { cuenta_analitica: 'Servicios', codigo_cuenta_analitica: null },
    10: empty,
  });
  assert.deepEqual(calls, [
    ['project.task', [7, 8, 9, 10, 11], ['project_id']],
    ['project.project', [1, 2, 3, 4], ['analytic_account_id']],
    ['project.project', [1, 2, 3, 4], ['account_id']],
    ['account.analytic.account', [20, 21], ['name', 'code']],
  ]);
});

test('uses the project relation label if account details are restricted and tolerates failed reads', async (t) => {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL(origin) });
  t.after(() => Reflect.deleteProperty(globalThis, 'location'));
  const responses = [
    [{ id: 7, project_id: [2, 'Equipo'] }],
    [{ id: 2, analytic_account_id: [5, '[INT] Interna'] }],
  ];
  t.mock.method(globalThis, 'fetch', async () => {
    if (!responses.length) throw Error('offline');
    return Response.json({ result: responses.shift() });
  });
  assert.deepEqual(await readOdooAccounts(origin, [7]), { 7: account });
  assert.deepEqual(await readOdooAccounts(origin, [7]), {});
});

test('refreshes only linked tasks when Odoo has supplied a different account or explicit removal', () => {
  const task = { odoo_url: link.url, odoo_id: 'T7' };
  const existing = { ...task, ...account };
  assert.ok(needsAccountUpdate(task, link, account));
  assert.ok(needsAccountUpdate({ ...task, odoo_url: null }, link, account));
  assert.ok(needsAccountUpdate(existing, link, empty));
  assert.ok(!needsAccountUpdate(task, link, empty));
  assert.ok(!needsAccountUpdate(existing, link, undefined));
  assert.ok(!needsAccountUpdate(existing, link, account));
  assert.ok(
    !needsAccountUpdate(
      { ...task, odoo_url: 'https://otro.example/odoo/project.task/7' },
      link,
      account,
    ),
  );
});

test('local bridge accepts explicit removal and rejects orphan codes or malformed names', () => {
  const op = {
    kind: 'cuenta-tarea-odoo',
    version: 1,
    taskId: '20000000-0000-4000-8000-000000000001',
  };
  assert.ok(isLocalOperation({ ...op, ...account }));
  assert.ok(isLocalOperation({ ...op, ...empty }));
  assert.ok(!isLocalOperation(op));
  for (const name of [null, ' ', 'x'.repeat(301), 42]) {
    assert.ok(!isLocalOperation({ ...op, ...account, cuenta_analitica: name }));
  }
});
