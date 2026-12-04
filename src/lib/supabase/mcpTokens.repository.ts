// Personal tokens of the cloud MCP server (supabase/migrations/…_mcp_tokens.sql).
import { getSupabase } from './client';
import { DataError, readableError } from './errors';

export type McpToken = {
  id: string;
  nombre: string;
  prefijo: string;
  creado_en: string;
  ultimo_uso_en: string | null;
  revocado_en: string | null;
};

export type CreatedMcpToken = McpToken & { token: string };

// Kept here, not in errors.ts: that map is also bundled into the browser extension.
const TOKEN_ERRORS: Record<string, string> = {
  NOMBRE_TOKEN_INVALIDO: 'Pon un nombre al token (hasta 60 caracteres).',
  DEMASIADOS_TOKENS_MCP: 'Ya tienes 10 tokens activos. Revoca alguno antes de crear otro.',
  TOKEN_MCP_NO_DISPONIBLE: 'Ese token ya no existe o ya estaba revocado.',
};

const fail = (error: { message: string; code?: string }) =>
  new DataError(
    TOKEN_ERRORS[error.message] ?? readableError(error),
    false,
    error.code,
    error.message,
  );

export async function listMcpTokens(): Promise<McpToken[]> {
  const { data, error } = await getSupabase()
    .from('tokens_mcp')
    .select('id,nombre,prefijo,creado_en,ultimo_uso_en,revocado_en')
    .order('creado_en', { ascending: false });
  if (error) throw fail(error);
  return data ?? [];
}

/** Creates a token: the returned `token` is the only time it can be read. */
export async function createMcpToken(name: string): Promise<CreatedMcpToken> {
  const { data, error } = await getSupabase().rpc('chambapp_crear_token_mcp', { p_nombre: name });
  if (error) throw fail(error);
  return data as unknown as CreatedMcpToken;
}

export async function revokeMcpToken(id: string) {
  const { error } = await getSupabase().rpc('chambapp_revocar_token_mcp', { p_id: id });
  if (error) throw fail(error);
}
