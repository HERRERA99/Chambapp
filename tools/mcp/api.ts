// Client of the local edition's API for the MCP server: nginx → PostgREST at
// 127.0.0.1:<port>/rest/v1 from this PC (stdio), or PostgREST directly inside Docker.
// Same requests the app makes: reads from the tables and views, writes through the
// command RPCs, which validate ownership, versions and overlaps in the database.
import type { CommandAction, Json, WorkspaceData } from '../../src/domain/models.ts';
import { rpcForAction } from '../../src/lib/supabase/commandValidation.ts';
import { readableError } from '../../src/lib/supabase/errors.ts';
import { GENERATION_HEADER } from '../../src/lib/localUser.ts';

/** Commands the MCP may run: everything except the encrypted vault (notes, passwords). */
const VAULT_ACTIONS = new Set<CommandAction>([
  'guardar_nota',
  'eliminar_nota',
  'crear_boveda',
  'cambiar_clave',
  'restablecer_boveda',
  'guardar_credencial',
  'eliminar_credencial',
]);

export class ChambappError extends Error {
  readonly code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'ChambappError';
    this.code = code;
  }
}

/**
 * Base of the API. CHAMBAPP_API_URL (set only by docker-compose.yml) is PostgREST inside
 * the Docker network; otherwise the app's port on this PC (CHAMBAPP_URL or CHAMBAPP_PORT).
 */
export function apiBase() {
  if (process.env.CHAMBAPP_API_URL) return process.env.CHAMBAPP_API_URL.replace(/\/+$/, '');
  const raw = process.env.CHAMBAPP_URL ?? `http://127.0.0.1:${process.env.CHAMBAPP_PORT ?? 47800}`;
  const url = new URL(raw);
  // Only this PC: the local edition never listens anywhere else.
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    throw new Error('CHAMBAPP_URL debe apuntar a 127.0.0.1 o localhost.');
  return `${url.origin}/rest/v1`;
}

const base = apiBase();

async function request(path: string, init: RequestInit = {}, timeout = 20_000) {
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      // No Origin header: nginx accepts requests that do not come from a web page.
      headers: { Accept: 'application/json', ...init.headers },
      signal: AbortSignal.timeout(timeout),
    });
  } catch (cause) {
    throw new ChambappError(
      `No se puede conectar con la API de Chambapp local (${base}). Comprueba que Docker está en marcha.${cause instanceof Error && cause.cause instanceof Error ? ` (${cause.cause.message})` : ''}`,
    );
  }
  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    const error = (body && typeof body === 'object' ? body : { message: text }) as {
      code?: string;
      message?: string;
    };
    throw new ChambappError(readableError(error), error.message ?? error.code);
  }
  return body;
}

/** Every row of a table or view (PostgREST returns at most 1000 per request). */
export async function readAll<T>(table: string, query: string): Promise<T[]> {
  const rows: T[] = [];
  const page = 1000;
  for (let offset = 0; ; offset += page) {
    const data = (await request(`/${table}?${query}&limit=${page}&offset=${offset}`)) as T[];
    rows.push(...data);
    if (data.length < page) return rows;
  }
}

/** Current data generation: writes must carry it (it changes when a backup is restored). */
async function generation() {
  const state = (await request('/rpc/chambapp_copia_estado', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  })) as { generacion?: unknown } | null;
  if (typeof state?.generacion !== 'string')
    throw new ChambappError('La base de datos local no ha devuelto su estado.');
  return state.generacion;
}

/** Runs one command through its RPC, like the app does. */
export async function command<T = Record<string, Json>>(
  action: CommandAction,
  payload: Record<string, Json | undefined> = {},
): Promise<T> {
  if (VAULT_ACTIONS.has(action))
    throw new ChambappError('Las notas cifradas y las contraseñas solo se gestionan desde la app.');
  const data = await request(`/rpc/${rpcForAction(action)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', [GENERATION_HEADER]: await generation() },
    body: JSON.stringify({ p_accion: action, p_datos: payload }),
  });
  if (
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    'ok' in data &&
    data.ok === false
  ) {
    const code = String((data as { codigo?: unknown }).codigo ?? 'Operación rechazada.');
    throw new ChambappError(readableError(code), code);
  }
  return data as T;
}

/** Everything the app loads, except notes (encrypted) and credentials. */
export async function loadWorkspace(): Promise<WorkspaceData> {
  const [
    profiles,
    projects,
    tasks,
    entries,
    configurations,
    days,
    jornadas,
    fichajes,
    absences,
    breaks,
    clock,
  ] = await Promise.all([
    readAll<WorkspaceData['profile']>('perfiles', 'select=*'),
    readAll<WorkspaceData['projects'][number]>(
      'proyectos',
      'select=*&eliminado_en=is.null&order=creado_en.desc,id',
    ),
    readAll<WorkspaceData['tasks'][number]>(
      'tareas',
      'select=*&eliminado_en=is.null&order=creado_en.desc,id',
    ),
    readAll<WorkspaceData['entries'][number]>('partes_detalle', 'select=*&order=inicio_en.desc,id'),
    readAll<WorkspaceData['configurations'][number]>(
      'configuraciones_semanales',
      'select=*&order=vigente_desde.desc,id',
    ),
    readAll<WorkspaceData['days'][number]>(
      'dias_configuracion_semanal',
      'select=*&order=configuracion_id,dia_semana',
    ),
    readAll<WorkspaceData['jornadas'][number]>('jornadas', 'select=*&order=fecha.desc,id'),
    readAll<WorkspaceData['fichajes'][number]>(
      'fichajes_detalle',
      'select=*&order=inicio_en.desc,id',
    ),
    readAll<WorkspaceData['absences'][number]>('ausencias', 'select=*&order=inicio,id'),
    readAll<WorkspaceData['breaks'][number]>('descansos', 'select=*&order=inicio_en,id').catch(
      () => [],
    ),
    command<{ hora_servidor: string }>('consultar_cronometro'),
  ]);
  const profile = profiles[0];
  if (!profile) throw new ChambappError('Chambapp local aún no tiene perfil. Ábrela una vez.');
  return {
    profile,
    projects,
    tasks,
    notes: [],
    entries: entries.filter((entry) => !entry.eliminado_en),
    configurations,
    days,
    jornadas,
    fichajes: fichajes.filter((record) => !record.eliminado_en),
    absences,
    breaks,
    serverTime: clock.hora_servidor,
    receivedAt: Date.now(),
  };
}
