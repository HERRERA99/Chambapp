import type { AnalyticAccount } from '../../../src/domain/odoo.ts';

/**
 * Injected into the Odoo tab with executeScript: keep it self-contained.
 * A missing key means the account could not be read. Only an explicit false
 * from Odoo may clear an account saved by a previous synchronization.
 */
export async function readOdooAccounts(origin: string, ids: number[]) {
  const result: Record<number, AnalyticAccount> = {};
  if (location.origin !== origin || !ids.length) return result;
  type Row = { id: number; [field: string]: unknown };
  const signal = AbortSignal.timeout(8000);
  async function read(model: string, records: number[], fields: string[]) {
    if (!records.length) return [];
    const response = await fetch(`${origin}/web/dataset/call_kw/${model}/read`, {
      method: 'POST',
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'error',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        method: 'call',
        id: 1,
        params: { model, method: 'read', args: [records], kwargs: { fields } },
      }),
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data?.result) ? (data.result as Row[]) : [];
  }
  const relationId = (value: unknown) =>
    Array.isArray(value) && Number.isSafeInteger(value[0]) && value[0] > 0
      ? Number(value[0])
      : null;
  const related = (rows: Row[], field: string) => [
    ...new Set(rows.flatMap((row) => relationId(row[field]) ?? [])),
  ];
  const clean = (value: unknown, length: number) =>
    typeof value === 'string' ? [...value.trim()].slice(0, length).join('') || null : null;
  try {
    const tasks = await read('project.task', ids, ['project_id']);
    const projectIds = related(tasks, 'project_id');
    let field = 'analytic_account_id';
    let projects = await read('project.project', projectIds, [field]);
    if (!projects.length && projectIds.length) {
      // Odoo 18 renamed the relation.
      field = 'account_id';
      projects = await read('project.project', projectIds, [field]);
    }
    const byProject = new Map(projects.map((row) => [row.id, row[field]]));
    const accounts = await read('account.analytic.account', related(projects, field), [
      'name',
      'code',
    ]).catch(() => []);
    const byAccount = new Map(accounts.map((row) => [row.id, row]));
    for (const task of tasks) {
      const projectId = relationId(task.project_id);
      const ref = projectId ? byProject.get(projectId) : undefined;
      if (ref === false || task.project_id === false) {
        result[task.id] = { cuenta_analitica: null, codigo_cuenta_analitica: null };
        continue;
      }
      const accountId = relationId(ref);
      if (!accountId || !Array.isArray(ref)) continue;
      const account = byAccount.get(accountId);
      // The many2one label remains readable with limited permissions.
      const label = clean(ref[1], 400);
      const match = label?.match(/^\[([^\]]+)\]\s*(.+)$/);
      const name = clean(account?.name, 300) ?? clean(match?.[2] ?? label, 300);
      if (name)
        result[task.id] = {
          cuenta_analitica: name,
          codigo_cuenta_analitica: clean(account ? account.code : match?.[1], 100),
        };
    }
  } catch {
    // An unavailable session or optional field must not block a DOM import.
  }
  return result;
}
