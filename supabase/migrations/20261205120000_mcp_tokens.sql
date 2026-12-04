begin;

-- Plan 15: personal tokens for the cloud MCP server (api/mcp.ts), so an assistant such as
-- GitHub Copilot can act as the user. Only the SHA-256 of a token is stored: the token
-- itself is returned once, when it is created. The endpoint resolves a token to its user
-- with the service role and then calls PostgREST as that user, so RLS and the command
-- RPCs apply exactly as in the app.
create table public.tokens_mcp (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 1 and 60),
  hash text not null unique check (hash ~ '^[0-9a-f]{64}$'),
  prefijo text not null check (prefijo ~ '^chb_[0-9a-f]{8}$'),
  creado_en timestamptz not null default clock_timestamp(),
  ultimo_uso_en timestamptz,
  revocado_en timestamptz
);
create index tokens_mcp_usuario on public.tokens_mcp(usuario_id, creado_en desc);
alter table public.tokens_mcp enable row level security;
revoke all on public.tokens_mcp from public, anon, authenticated;
-- The hash is never readable through the API, not even by its owner.
grant select (id, usuario_id, nombre, prefijo, creado_en, ultimo_uso_en, revocado_en)
  on public.tokens_mcp to authenticated;
create policy lectura_propia on public.tokens_mcp for select to authenticated
  using ((select auth.uid()) = usuario_id);
comment on table public.tokens_mcp is
  'Personal tokens of the cloud MCP server (only their SHA-256). Written only through chambapp_crear_token_mcp / chambapp_revocar_token_mcp.';

create function chambapp_private.crear_token_mcp(p_nombre text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  token text;
  fila public.tokens_mcp;
begin
  if u is null then raise exception 'SESION_REQUERIDA' using errcode = '42501'; end if;
  perform chambapp_private.bloquear_perfil(u);
  if p_nombre is null or length(btrim(p_nombre)) not between 1 and 60 then
    raise exception 'NOMBRE_TOKEN_INVALIDO';
  end if;
  if (select count(*) from public.tokens_mcp t where t.usuario_id = u and t.revocado_en is null) >= 10 then
    raise exception 'DEMASIADOS_TOKENS_MCP';
  end if;
  -- 244 random bits from pg_strong_random (two version-4 UUIDs), without pgcrypto.
  token := 'chb_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.tokens_mcp(usuario_id, nombre, hash, prefijo)
    values (u, btrim(p_nombre), encode(sha256(convert_to(token, 'UTF8')), 'hex'), left(token, 12))
    returning * into fila;
  return jsonb_build_object('id', fila.id, 'nombre', fila.nombre, 'prefijo', fila.prefijo,
    'creado_en', fila.creado_en, 'token', token);
end $$;
revoke all on function chambapp_private.crear_token_mcp(text) from public, anon, authenticated;
grant execute on function chambapp_private.crear_token_mcp(text) to authenticated;

create function chambapp_private.revocar_token_mcp(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  fila public.tokens_mcp;
begin
  if u is null then raise exception 'SESION_REQUERIDA' using errcode = '42501'; end if;
  update public.tokens_mcp t set revocado_en = clock_timestamp()
    where t.id = p_id and t.usuario_id = u and t.revocado_en is null
    returning * into fila;
  if not found then raise exception 'TOKEN_MCP_NO_DISPONIBLE'; end if;
  return jsonb_build_object('id', fila.id, 'revocado_en', fila.revocado_en);
end $$;
revoke all on function chambapp_private.revocar_token_mcp(uuid) from public, anon, authenticated;
grant execute on function chambapp_private.revocar_token_mcp(uuid) to authenticated;

create function public.chambapp_crear_token_mcp(p_nombre text)
returns jsonb language sql security invoker set search_path = '' as $$
  select chambapp_private.crear_token_mcp(p_nombre);
$$;
revoke all on function public.chambapp_crear_token_mcp(text) from public, anon, authenticated;
grant execute on function public.chambapp_crear_token_mcp(text) to authenticated;

create function public.chambapp_revocar_token_mcp(p_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select chambapp_private.revocar_token_mcp(p_id);
$$;
revoke all on function public.chambapp_revocar_token_mcp(uuid) from public, anon, authenticated;
grant execute on function public.chambapp_revocar_token_mcp(uuid) to authenticated;

-- Token → user, for the MCP endpoint only (service role). Records the last use at most
-- once a minute. Neither anon nor authenticated may call it.
create function chambapp_private.mcp_resolver_token(p_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  fila public.tokens_mcp;
begin
  select * into fila from public.tokens_mcp t where t.hash = p_hash and t.revocado_en is null;
  if not found then return null; end if;
  if fila.ultimo_uso_en is null or fila.ultimo_uso_en < clock_timestamp() - interval '1 minute' then
    update public.tokens_mcp set ultimo_uso_en = clock_timestamp() where id = fila.id;
  end if;
  return fila.usuario_id;
end $$;
revoke all on function chambapp_private.mcp_resolver_token(text) from public, anon, authenticated;

create function public.chambapp_mcp_resolver_token(p_hash text)
returns uuid language sql security invoker set search_path = '' as $$
  select chambapp_private.mcp_resolver_token(p_hash);
$$;
revoke all on function public.chambapp_mcp_resolver_token(text) from public, anon, authenticated;
-- Supabase has service_role; the local edition and the database tests may not.
do $$
begin
  if exists (select from pg_roles where rolname = 'service_role') then
    grant usage on schema chambapp_private to service_role;
    grant execute on function chambapp_private.mcp_resolver_token(text) to service_role;
    grant execute on function public.chambapp_mcp_resolver_token(text) to service_role;
  end if;
end $$;

commit;
