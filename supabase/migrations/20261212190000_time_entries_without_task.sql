begin;

-- Entries without task («partes sin tarea»): hours registered before the Odoo task
-- exists, with a description, and assigned to a task later. They belong to no project
-- and cannot be logged in Odoo until they have a task. Existing rows keep their task.
alter table public.partes_horas alter column tarea_id drop not null;
alter table public.partes_horas
  add constraint partes_sin_tarea_descripcion check (
    tarea_id is not null or (descripcion is not null and descripcion ~ '[^[:space:]]')),
  -- The composite imputation key is not checked while tarea_id is null (MATCH SIMPLE).
  add constraint partes_horas_imputado_con_tarea check (
    imputacion_odoo_id is null or tarea_id is not null);
comment on column public.partes_horas.tarea_id is
  'Task of the entry; null for an entry without task, which needs a description and cannot be imputed.';

-- Same function as the initial migration; an entry without task skips the task checks.
create or replace function chambapp_private.validar_fila() returns trigger
language plpgsql set search_path = '' as $$
declare u uuid; zona text; padre record;
begin
  if tg_table_name = 'perfiles' then u := new.id; else u := new.usuario_id; end if;
  perform 1 from public.perfiles where id = u for update;
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.creado_en <> old.creado_en then raise exception 'IDENTIDAD_INMUTABLE'; end if;
    if tg_table_name <> 'perfiles' then
      if new.usuario_id <> old.usuario_id then raise exception 'IDENTIDAD_INMUTABLE'; end if;
    end if;
    new.version := old.version + 1;
    new.actualizado_en := clock_timestamp();
    if tg_table_name in ('proyectos','tareas','partes_horas') then
      if old.eliminado_en is not null then raise exception 'REGISTRO_ELIMINADO'; end if;
    end if;
  else
    new.version := 1;
    new.creado_en := clock_timestamp(); new.actualizado_en := new.creado_en;
  end if;
  if tg_table_name in ('perfiles','jornadas') then
    if not exists(select 1 from pg_catalog.pg_timezone_names where name = new.zona_horaria) then
      raise exception 'ZONA_HORARIA_INVALIDA'; end if;
  end if;
  if tg_table_name = 'jornadas' and tg_op = 'UPDATE' then
    if new.fecha <> old.fecha or new.zona_horaria <> old.zona_horaria or
       new.configuracion_id is distinct from old.configuracion_id then
      raise exception 'HISTORIAL_JORNADA_INMUTABLE'; end if;
  end if;
  if tg_table_name = 'tareas' then
    select p.* into padre from public.proyectos p where p.id = new.proyecto_id and p.usuario_id = u;
    if not found then raise exception 'PROYECTO_NO_DISPONIBLE'; end if;
    if new.eliminado_en is null and (padre.eliminado_en is not null or
       (padre.archivado_en is not null and (tg_op = 'INSERT' or new.proyecto_id <> old.proyecto_id))) then
      raise exception 'PROYECTO_NO_DISPONIBLE'; end if;
  end if;
  if tg_table_name = 'partes_horas' then
   if new.eliminado_en is null then
    if new.tarea_id is not null then
      select t.eliminado_en, t.archivado_en, p.eliminado_en as proyecto_eliminado,
        p.archivado_en as proyecto_archivado into padre from public.tareas t
        join public.proyectos p on p.id = t.proyecto_id
        where t.id = new.tarea_id and t.usuario_id = u;
      if not found then raise exception 'TAREA_NO_DISPONIBLE'; end if;
      if padre.eliminado_en is not null or padre.proyecto_eliminado is not null or
         ((tg_op = 'INSERT' or new.tarea_id is distinct from old.tarea_id) and
         (padre.archivado_en is not null or padre.proyecto_archivado is not null)) then
        raise exception 'TAREA_NO_DISPONIBLE'; end if;
    end if;
    -- A manual entry may end later (a meeting already under way); never start later.
    if new.inicio_en > clock_timestamp() then
      raise exception 'INTERVALO_REAL_FUTURO'; end if;
    if tg_op = 'UPDATE' and old.fin_en is not null and new.fin_en is null then
      raise exception 'NO_REABRIR_PARTE'; end if;
    select j.zona_horaria into zona from public.jornadas j where j.id = new.jornada_id and j.usuario_id = u;
    if not found then raise exception 'JORNADA_NO_DISPONIBLE'; end if;
   end if;
  end if;
  return new;
end $$;

-- Same function as odoo_imputations; an imputation always needs the entry's task.
create or replace function chambapp_private.sincronizar_imputacion_odoo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nueva uuid;
begin
  -- Explicit assignment (chambapp_imputaciones) wins.
  if (tg_op = 'UPDATE' and new.imputacion_odoo_id is distinct from old.imputacion_odoo_id) or
     (tg_op = 'INSERT' and new.imputacion_odoo_id is not null) then
    new.imputado_en_odoo := new.imputacion_odoo_id is not null;
    return new;
  end if;
  -- Legacy mark switched on.
  if new.imputado_en_odoo and (tg_op = 'INSERT' or not old.imputado_en_odoo) then
    if new.tarea_id is null then raise exception 'PARTE_SIN_TAREA'; end if;
    insert into public.imputaciones_odoo(usuario_id, tarea_id, jornada_id)
      values(new.usuario_id, new.tarea_id, new.jornada_id) returning id into nueva;
    new.imputacion_odoo_id := nueva;
    return new;
  end if;
  if tg_op = 'INSERT' then return new; end if;
  -- Legacy mark switched off.
  if not new.imputado_en_odoo and old.imputado_en_odoo then
    new.imputacion_odoo_id := null;
    return new;
  end if;
  -- A marked entry moved to another task or day keeps its mark in a new imputation of its own.
  if new.imputacion_odoo_id is not null and
     (new.tarea_id is distinct from old.tarea_id or new.jornada_id <> old.jornada_id) then
    if new.tarea_id is null then raise exception 'PARTE_SIN_TAREA'; end if;
    insert into public.imputaciones_odoo(usuario_id, tarea_id, jornada_id)
      values(new.usuario_id, new.tarea_id, new.jornada_id) returning id into nueva;
    new.imputacion_odoo_id := nueva;
  end if;
  return new;
end $$;
revoke all on function chambapp_private.sincronizar_imputacion_odoo() from public, anon, authenticated;

-- Same RPC as odoo_imputations; entries without task are refused with their own code.
create or replace function chambapp_private.imputaciones(p_accion text, p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  n integer;
  ids uuid[];
  grupos integer;
  fila public.imputaciones_odoo;
  partes jsonb;
begin
  perform chambapp_private.bloquear_perfil(u);
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'DATOS_INVALIDOS'; end if;

  if p_accion = 'imputar_partes' then
    if jsonb_typeof(p_datos->'partes') is distinct from 'array' then
      raise exception 'IMPUTACION_DATOS_INVALIDOS'; end if;
    n := jsonb_array_length(p_datos->'partes');
    if n < 1 or n > 1000 or exists(
      select 1 from jsonb_array_elements(p_datos->'partes') e
      where jsonb_typeof(e) <> 'object' or not chambapp_private.es_uuid(e->'id') or
        jsonb_typeof(e->'version') is distinct from 'number' or
        (e->>'version') !~ '^[1-9][0-9]{0,17}$') then
      raise exception 'IMPUTACION_DATOS_INVALIDOS'; end if;
    select array_agg(distinct (e->>'id')::uuid) into ids from jsonb_array_elements(p_datos->'partes') e;
    if cardinality(ids) <> n then raise exception 'IMPUTACION_DATOS_INVALIDOS'; end if;

    -- One lock order (by id) for concurrent requests on the same entries.
    perform 1 from public.partes_horas h where h.usuario_id = u and h.id = any(ids) order by h.id for update;
    if (select count(*) from public.partes_horas h
        where h.usuario_id = u and h.id = any(ids) and h.eliminado_en is null) <> n then
      raise exception 'PARTE_NO_DISPONIBLE'; end if;
    if exists(select 1 from jsonb_array_elements(p_datos->'partes') e
        join public.partes_horas h on h.id = (e->>'id')::uuid
        where h.version <> (e->>'version')::bigint) then
      raise exception 'CONFLICTO_VERSION'; end if;
    if exists(select 1 from public.partes_horas h where h.id = any(ids) and h.fin_en is null) then
      raise exception 'PARTE_EN_CURSO'; end if;
    if exists(select 1 from public.partes_horas h where h.id = any(ids) and h.imputacion_odoo_id is not null) then
      raise exception 'PARTE_YA_IMPUTADO'; end if;
    if exists(select 1 from public.partes_horas h where h.id = any(ids) and h.tarea_id is null) then
      raise exception 'PARTE_SIN_TAREA'; end if;
    select count(distinct (h.tarea_id, h.jornada_id)) into grupos
      from public.partes_horas h where h.id = any(ids);
    if grupos <> 1 then raise exception 'PARTES_DE_DISTINTO_GRUPO'; end if;

    insert into public.imputaciones_odoo(usuario_id, tarea_id, jornada_id)
      select u, h.tarea_id, h.jornada_id from public.partes_horas h where h.id = ids[1]
      returning * into fila;
    update public.partes_horas set imputacion_odoo_id = fila.id where id = any(ids);
    select jsonb_agg(jsonb_build_object('id', h.id, 'version', h.version,
        'imputacion_odoo_id', h.imputacion_odoo_id, 'imputado_en_odoo', h.imputado_en_odoo)
        order by h.inicio_en, h.id) into partes
      from public.partes_horas h where h.id = any(ids);
    return jsonb_build_object('id', fila.id, 'tarea_id', fila.tarea_id, 'jornada_id', fila.jornada_id,
      'estado', fila.estado, 'partes', partes);
  end if;

  if p_accion = 'deshacer_imputacion' then
    if not chambapp_private.es_uuid(p_datos->'id') then raise exception 'IMPUTACION_DATOS_INVALIDOS'; end if;
    select * into fila from public.imputaciones_odoo
      where id = (p_datos->>'id')::uuid and usuario_id = u for update;
    if not found then raise exception 'IMPUTACION_NO_DISPONIBLE'; end if;
    -- Tombstones keep their reference (they cannot be updated); the cleanup trigger
    -- removes the imputation once nothing refers to it.
    with liberados as (
      update public.partes_horas set imputacion_odoo_id = null
        where usuario_id = u and imputacion_odoo_id = fila.id and eliminado_en is null
        returning id, version, inicio_en, imputacion_odoo_id, imputado_en_odoo)
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'version', l.version,
        'imputacion_odoo_id', l.imputacion_odoo_id, 'imputado_en_odoo', l.imputado_en_odoo)
        order by l.inicio_en, l.id), '[]'::jsonb) into partes from liberados l;
    return jsonb_build_object('id', fila.id, 'partes', partes);
  end if;

  raise exception 'ACCION_NO_ADMITIDA';
end;
$$;
revoke all on function chambapp_private.imputaciones(text,jsonb) from public, anon, authenticated;
grant execute on function chambapp_private.imputaciones(text,jsonb) to authenticated;

-- Same columns and order; entries without task show with no project nor Odoo data.
create or replace view public.partes_detalle with (security_invoker = true) as
select h.id, h.usuario_id, h.jornada_id, h.tarea_id, h.inicio_en, h.fin_en,
  h.intervalo_redondeo_minutos, h.modo_redondeo, h.descripcion, h.eliminado_en,
  h.creado_en, h.actualizado_en, h.version,
  t.proyecto_id, j.fecha, j.zona_horaria,
  h.inicio_en as inicio_imputado_en, h.fin_en as fin_imputado_en,
  extract(epoch from h.fin_en - h.inicio_en) as duracion_real_segundos,
  chambapp_private.redondear_duracion_superior(
    extract(epoch from h.fin_en - h.inicio_en), h.intervalo_redondeo_minutos::integer)
    as duracion_imputada_segundos, t.odoo_id, t.odoo_url, h.imputado_en_odoo,
  h.imputacion_odoo_id
from public.partes_horas h left join public.tareas t on t.id = h.tarea_id
join public.jornadas j on j.id = h.jornada_id
where h.eliminado_en is null and (h.tarea_id is null or t.eliminado_en is null);

notify pgrst, 'reload schema';
commit;
