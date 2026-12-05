begin;

-- The cloud MCP tokens (supabase/migrations/20261205120000_mcp_tokens.sql) are for the
-- cloud edition only: Chambapp local serves its MCP at 127.0.0.1/mcp without tokens.
drop function public.chambapp_mcp_resolver_token(text);
drop function chambapp_private.mcp_resolver_token(text);
drop function public.chambapp_revocar_token_mcp(uuid);
drop function public.chambapp_crear_token_mcp(text);
drop function chambapp_private.revocar_token_mcp(uuid);
drop function chambapp_private.crear_token_mcp(text);
drop table public.tokens_mcp;

commit;
