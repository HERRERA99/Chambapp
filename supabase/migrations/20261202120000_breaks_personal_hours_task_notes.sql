begin;

-- Plan 14: breaks (descansos), personal-matter hours (asuntos propios) and plain
-- temporary notes on tasks.

-- Breaks ----------------------------------------------------------------------
-- A break is a pause the user places anywhere in the day. It always wins over task
-- time: the client cuts the entries it touches before saving it (src/domain/overlap.ts).
-- Breaks do not belong to a workday row: they are plain intervals of the user.
create table public.descansos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references public.perfiles(id) on delete cascade,
  inicio_en timestamptz not null,
  fin_en timestamptz not null,
  nota text check (nota is null or length(nota) <= 200),
  creado_en timestamptz not null default clock_timestamp(),
  actualizado_en timestamptz not null default clock_timestamp(),
  version bigint not null default 1 check (version > 0),
  check (fin_en > inicio_en),
  check (fin_en - inicio_en <= interval '24 hours')
);
create index descansos_usuario_inicio on public.descansos(usuario_id, inicio_en);
alter table public.descansos enable row level security;
revoke all on public.descansos from public, anon, authenticated;
grant select on public.descansos to authenticated;
create policy lectura_propia on public.descansos for select to authenticated
  using ((select auth.uid()) = usuario_id);
-- Two breaks never overlap.
alter table public.descansos add constraint descansos_sin_solape
  exclude using gist (usuario_id extensions.gist_uuid_ops with =, tstzrange(inicio_en, fin_en, '[)') with &&);
comment on table public.descansos is
  'Breaks placed by the user; they take priority over task entries. Written only through chambapp_descansos.';

create function chambapp_private.descansos(p_accion text, p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  fila public.descansos;
  ini timestamptz;
  fin timestamptz;
begin
  if u is null then raise exception 'SESION_REQUERIDA' using errcode = '42501'; end if;
  perform chambapp_private.bloquear_perfil(u);
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'DATOS_INVALIDOS'; end if;
  if p_accion = 'guardar_descanso' then
    ini := (p_datos->>'inicio_en')::timestamptz;
    fin := (p_datos->>'fin_en')::timestamptz;
    if ini is null or fin is null or fin <= ini then raise exception 'FECHA_INICIO_INVALIDA'; end if;
    if fin - ini > interval '24 hours' then raise exception 'DESCANSO_DEMASIADO_LARGO'; end if;
    if exists(select 1 from public.descansos d where d.usuario_id = u
        and d.id is distinct from (p_datos->>'id')::uuid
        and tstzrange(d.inicio_en, d.fin_en, '[)') && tstzrange(ini, fin, '[)')) then
      raise exception 'DESCANSOS_SOLAPADOS'; end if;
    if p_datos ? 'version' then
      select * into fila from public.descansos where id = (p_datos->>'id')::uuid and usuario_id = u for update;
      if not found then raise exception 'DESCANSO_NO_DISPONIBLE'; end if;
      if fila.version is distinct from (p_datos->>'version')::bigint then raise exception 'CONFLICTO_VERSION'; end if;
      update public.descansos set inicio_en = ini, fin_en = fin, nota = nullif(btrim(p_datos->>'nota'), ''),
        version = fila.version + 1, actualizado_en = clock_timestamp()
        where id = fila.id returning * into fila;
    else
      insert into public.descansos(id, usuario_id, inicio_en, fin_en, nota)
      values (coalesce((p_datos->>'id')::uuid, gen_random_uuid()), u, ini, fin, nullif(btrim(p_datos->>'nota'), ''))
      on conflict (id) do nothing returning * into fila;
      if fila.id is null then
        -- Retried request: same id, same content.
        select * into fila from public.descansos where id = (p_datos->>'id')::uuid and usuario_id = u;
        if not found or fila.inicio_en <> ini or fila.fin_en <> fin then raise exception 'OPERACION_ID_REUTILIZADO'; end if;
      end if;
    end if;
    return to_jsonb(fila);
  elsif p_accion = 'eliminar_descanso' then
    delete from public.descansos where id = (p_datos->>'id')::uuid and usuario_id = u
      and version = (p_datos->>'version')::bigint returning * into fila;
    if not found then raise exception 'CONFLICTO_VERSION'; end if;
    return to_jsonb(fila);
  end if;
  raise exception 'ACCION_NO_ADMITIDA';
end;
$$;
revoke all on function chambapp_private.descansos(text,jsonb) from public, anon, authenticated;
grant execute on function chambapp_private.descansos(text,jsonb) to authenticated;
create function public.chambapp_descansos(p_accion text, p_datos jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select chambapp_private.descansos(p_accion, p_datos);
$$;
revoke all on function public.chambapp_descansos(text,jsonb) from public, anon, authenticated;
grant execute on function public.chambapp_descansos(text,jsonb) to authenticated;

-- Personal-matter hours -------------------------------------------------------
-- An «asuntos propios» absence is one day with a number of minutes; it lowers that
-- day's target by those minutes (holidays and vacation still cancel the whole day).
alter table public.ausencias add column minutos integer;
alter table public.ausencias drop constraint ausencias_tipo_check;
alter table public.ausencias add constraint ausencias_tipo_check
  check (tipo in ('festivo','vacaciones','asuntos_propios'));
alter table public.ausencias add constraint ausencias_minutos_coherentes check (
  (tipo = 'asuntos_propios' and inicio = fin and minutos is not null and minutos between 1 and 1440)
  or (tipo <> 'asuntos_propios' and minutos is null));
comment on column public.ausencias.minutos is
  'Only for asuntos_propios: minutes taken that day, subtracted from the day target.';

create or replace function public.chambapp_calendario(p_accion text, p_datos jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  u uuid := auth.uid();
  fila public.ausencias;
  dato jsonb;
  alcance text;
  anio integer;
  cantidad integer := 0;
  minutos_pedidos integer;
begin
  if u is null then raise exception 'SESION_REQUERIDA' using errcode = '42501'; end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'DATOS_INVALIDOS'; end if;
  -- Serializes imports and manual edits for the same account without privileged access.
  perform pg_advisory_xact_lock(hashtextextended(u::text, 0));
  if p_accion = 'guardar_ausencia' then
    minutos_pedidos := case when p_datos->>'tipo' = 'asuntos_propios' then (p_datos->>'minutos')::integer end;
    if p_datos->>'tipo' = 'asuntos_propios' and minutos_pedidos is null then
      raise exception 'MINUTOS_REQUERIDOS'; end if;
    if p_datos ? 'version' then
      select * into fila from public.ausencias where id = (p_datos->>'id')::uuid and usuario_id = u for update;
      if not found then raise exception 'Ausencia no disponible'; end if;
      if fila.version is distinct from (p_datos->>'version')::bigint then raise exception 'CONFLICTO_VERSION'; end if;
      update public.ausencias set titulo = btrim(p_datos->>'titulo'), tipo = p_datos->>'tipo',
        inicio = (p_datos->>'inicio')::date, fin = (p_datos->>'fin')::date, minutos = minutos_pedidos,
        fuente = 'manual', ambito = null where id = fila.id returning * into fila;
    else
      insert into public.ausencias(id, usuario_id, titulo, tipo, inicio, fin, minutos)
      values ((p_datos->>'id')::uuid, u, btrim(p_datos->>'titulo'), p_datos->>'tipo',
        (p_datos->>'inicio')::date, (p_datos->>'fin')::date, minutos_pedidos)
      on conflict (id) do nothing returning * into fila;
      if fila.id is null then
        select * into fila from public.ausencias where id = (p_datos->>'id')::uuid and usuario_id = u;
        if not found or fila.titulo is distinct from btrim(p_datos->>'titulo') or
          fila.tipo is distinct from p_datos->>'tipo' or fila.inicio is distinct from (p_datos->>'inicio')::date or
          fila.fin is distinct from (p_datos->>'fin')::date or fila.minutos is distinct from minutos_pedidos
          then raise exception 'OPERACION_ID_REUTILIZADO'; end if;
      end if;
    end if;
    return to_jsonb(fila);
  elsif p_accion = 'eliminar_ausencia' then
    delete from public.ausencias where id = (p_datos->>'id')::uuid and usuario_id = u
      and version = (p_datos->>'version')::bigint returning * into fila;
    if not found then raise exception 'CONFLICTO_VERSION'; end if;
    return to_jsonb(fila);
  elsif p_accion = 'sincronizar_festivos' then
    alcance := p_datos->>'ambito';
    anio := (p_datos->>'anio')::integer;
    if alcance is null or alcance !~ '^[A-Z]{2}(:[A-Z0-9-]{1,12})?$' or anio is null or anio not between 1900 and 2100 or
      jsonb_typeof(p_datos->'festivos') is distinct from 'array' then raise exception 'DATOS_INVALIDOS'; end if;
    if jsonb_array_length(p_datos->'festivos') > 100 then raise exception 'DATOS_INVALIDOS'; end if;
    for dato in select value from jsonb_array_elements(p_datos->'festivos') loop
      if extract(year from (dato->>'fecha')::date) is distinct from anio then raise exception 'DATOS_INVALIDOS'; end if;
      insert into public.ausencias(usuario_id, titulo, tipo, inicio, fin, fuente, ambito)
      values (u, btrim(dato->>'titulo'), 'festivo', (dato->>'fecha')::date, (dato->>'fecha')::date, 'nager', alcance)
      on conflict (usuario_id, ambito, inicio) do update set titulo = excluded.titulo;
      cantidad := cantidad + 1;
    end loop;
    return jsonb_build_object('sincronizados', cantidad);
  end if;
  raise exception 'ACCION_NO_ADMITIDA';
end;
$$;
revoke all on function public.chambapp_calendario(text,jsonb) from public, anon, authenticated;
grant execute on function public.chambapp_calendario(text,jsonb) to authenticated;

-- Day target after absences: a whole-day absence cancels it; personal hours subtract.
create or replace view public.resumen_jornadas with (security_invoker = true) as
with objetivo as (
  select j.id, greatest(0, (case
    when exists(select 1 from public.ausencias a where a.usuario_id = j.usuario_id
      and a.tipo <> 'asuntos_propios' and j.fecha between a.inicio and a.fin) then 0
    else j.minutos_objetivo - coalesce((select sum(a.minutos) from public.ausencias a
      where a.usuario_id = j.usuario_id and a.tipo = 'asuntos_propios' and a.inicio = j.fecha), 0)
  end)::integer) as minutos
  from public.jornadas j
)
select j.id as jornada_id, j.usuario_id, j.fecha, j.zona_horaria,
  o.minutos as minutos_objetivo,
  coalesce(sum(d.duracion_real_segundos),0) as segundos_reales,
  coalesce(sum(d.duracion_imputada_segundos),0) as segundos_imputados,
  coalesce(sum(d.duracion_imputada_segundos),0) - o.minutos * 60 as saldo_segundos,
  count(d.id) filter(where d.fin_en is null) as partes_en_curso
from public.jornadas j join objetivo o on o.id = j.id
left join public.partes_detalle d on d.jornada_id = j.id group by j.id, o.minutos;

-- Temporary notes on tasks ------------------------------------------------------
-- Plain text (never encrypted), kept on the task itself: quick development notes.
alter table public.tareas add column notas_temporales jsonb not null default '[]'
  constraint tareas_notas_temporales_formato check (
    jsonb_typeof(notas_temporales) = 'array' and jsonb_array_length(notas_temporales) <= 200);
comment on column public.tareas.notas_temporales is
  'Plain-text temporary notes: [{id, texto, creado_en, hecha}]. Not encrypted.';

create function chambapp_private.notas_tarea(p_accion text, p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  tarea public.tareas;
  notas jsonb := p_datos->'notas';
begin
  if u is null then raise exception 'SESION_REQUERIDA' using errcode = '42501'; end if;
  perform chambapp_private.bloquear_perfil(u);
  if p_accion is distinct from 'guardar_notas_tarea' then raise exception 'ACCION_NO_ADMITIDA'; end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' or jsonb_typeof(notas) is distinct from 'array'
    or jsonb_array_length(notas) > 200 or exists(
      select 1 from jsonb_array_elements(notas) e
      where jsonb_typeof(e) <> 'object' or jsonb_typeof(e->'id') is distinct from 'string'
        or jsonb_typeof(e->'texto') is distinct from 'string'
        or length(e->>'texto') not between 1 and 4000
        or jsonb_typeof(e->'creado_en') is distinct from 'string'
        or (e ? 'hecha' and jsonb_typeof(e->'hecha') <> 'boolean'))
    then raise exception 'DATOS_INVALIDOS'; end if;
  select * into tarea from public.tareas where id = (p_datos->>'id')::uuid and usuario_id = u for update;
  if not found or tarea.eliminado_en is not null then raise exception 'TAREA_NO_DISPONIBLE'; end if;
  if tarea.version is distinct from (p_datos->>'version')::bigint then raise exception 'CONFLICTO_VERSION'; end if;
  update public.tareas set notas_temporales = notas where id = tarea.id returning * into tarea;
  return to_jsonb(tarea);
end;
$$;
revoke all on function chambapp_private.notas_tarea(text,jsonb) from public, anon, authenticated;
grant execute on function chambapp_private.notas_tarea(text,jsonb) to authenticated;
create function public.chambapp_notas_tarea(p_accion text, p_datos jsonb default '{}')
returns jsonb language sql security invoker set search_path = '' as $$
  select chambapp_private.notas_tarea(p_accion, p_datos);
$$;
revoke all on function public.chambapp_notas_tarea(text,jsonb) from public, anon, authenticated;
grant execute on function public.chambapp_notas_tarea(text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
