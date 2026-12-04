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

const fail = (error: { message: string; code?: string }) =>
  new DataError(readableError(error), false, error.code, error.message);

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
