-- Task owner and Odoo assignees; entries that end in the future; a new timer ends an
-- entry typed in advance. A running timer yielding to other entries and breaks is
-- planned by the clients (domain/overlap.ts) with the existing commands.
begin;

-- Who does the task: null is the signed-in user, otherwise another person's name.
-- `asignados` are the names in Odoo's «Asignado a» (user_ids), one or several.
create function chambapp_private.asignados_validos(p text[]) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and cardinality(p) <= 20 and not exists(
    select 1 from unnest(p) as nombre
    where nombre is null or nombre <> btrim(nombre) or length(nombre) not between 1 and 120)
    and cardinality(p) = (select count(distinct nombre) from unnest(p) as nombre);
$$;
revoke all on function chambapp_private.asignados_validos(text[]) from public, anon, authenticated;

alter table public.tareas
  add column responsable text
    constraint tareas_responsable_formato check (
      responsable is null or (responsable = btrim(responsable) and length(responsable) between 1 and 120)),
  add column asignados text[] not null default '{}'
    constraint tareas_asignados_formato check (chambapp_private.asignados_validos(asignados));
comment on column public.tareas.responsable is
  'Who does the task: null for the user, otherwise another person''s name (time logged for someone else).';
comment on column public.tareas.asignados is
  'Names of the people the task is assigned to in Odoo (user_ids), in Odoo''s order.';

-- Entries may end in the future; they still never start in the future.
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
    select t.eliminado_en, t.archivado_en, p.eliminado_en as proyecto_eliminado,
      p.archivado_en as proyecto_archivado into padre from public.tareas t
      join public.proyectos p on p.id = t.proyecto_id
      where t.id = new.tarea_id and t.usuario_id = u;
    if not found then raise exception 'TAREA_NO_DISPONIBLE'; end if;
    if padre.eliminado_en is not null or padre.proyecto_eliminado is not null or
       ((tg_op = 'INSERT' or new.tarea_id <> old.tarea_id) and
       (padre.archivado_en is not null or padre.proyecto_archivado is not null)) then
      raise exception 'TAREA_NO_DISPONIBLE'; end if;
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

alter function chambapp_private.operar(text,jsonb) rename to operar_odoo;
revoke execute on function chambapp_private.operar_odoo(text,jsonb) from public, anon, authenticated;

create function chambapp_private.operar(p_accion text, p_datos jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid(); tarea public.tareas; respuesta jsonb; ini timestamptz; ahora timestamptz;
begin
  if u is null then raise exception 'SESION_REQUERIDA' using errcode = '42501'; end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'DATOS_INVALIDOS'; end if;

  if p_accion = 'iniciar' then
    -- Same first lock as every write. A new timer ends an entry that was going to last
    -- past its start (typed in advance): the user is doing something else after all.
    perform 1 from public.perfiles where id = u for update;
    ahora := clock_timestamp();
    if chambapp_private.es_uuid(p_datos -> 'operacion_id') and
       not exists(select 1 from chambapp_private.operaciones_cronometro
         where usuario_id = u and id = (p_datos ->> 'operacion_id')::uuid) and
       not exists(select 1 from public.partes_horas
         where usuario_id = u and fin_en is null and eliminado_en is null) then
      ini := case when p_datos ? 'inicio_en'
        then chambapp_private.instante_fichaje(p_datos ->> 'inicio_en') else ahora end;
      if ini is not null and ini <= ahora then
        update public.partes_horas set fin_en = ini
          where usuario_id = u and eliminado_en is null and fin_en > ahora and inicio_en < ini
            and imputacion_odoo_id is null;
      end if;
    end if;
    return chambapp_private.operar_odoo(p_accion, p_datos);
  end if;

  if p_accion in ('crear_tarea','editar_tarea') and (p_datos ? 'responsable' or p_datos ? 'asignados') then
    if p_datos ? 'responsable' and jsonb_typeof(p_datos -> 'responsable') not in ('string','null') then
      raise exception 'RESPONSABLE_INVALIDO'; end if;
    if p_datos ? 'asignados' and (jsonb_typeof(p_datos -> 'asignados') is distinct from 'array' or
       jsonb_array_length(p_datos -> 'asignados') > 20 or
       exists(select 1 from jsonb_array_elements(p_datos -> 'asignados') e where jsonb_typeof(e) <> 'string')) then
      raise exception 'ASIGNADOS_INVALIDOS'; end if;
    -- The rest of the task goes through the usual checks (version, project, Odoo link).
    respuesta := chambapp_private.operar_odoo(p_accion, p_datos - 'responsable' - 'asignados');
    update public.tareas set
      responsable = case when p_datos ? 'responsable'
        then nullif(regexp_replace(btrim(p_datos ->> 'responsable'), '\s+', ' ', 'g'), '') else responsable end,
      asignados = case when p_datos ? 'asignados' then array(
        select nombre from (
          select distinct on (nombre) nombre, posicion from (
            select regexp_replace(btrim(valor), '\s+', ' ', 'g') nombre, posicion
            from jsonb_array_elements_text(p_datos -> 'asignados') with ordinality as e(valor, posicion)) limpios
          where nombre <> '' order by nombre, posicion) unicos
        order by posicion) else asignados end
      where id = (respuesta ->> 'id')::uuid and usuario_id = u returning * into tarea;
    return to_jsonb(tarea);
  end if;

  return chambapp_private.operar_odoo(p_accion, p_datos);
end $$;
revoke execute on function chambapp_private.operar(text,jsonb) from public, anon, authenticated;
grant execute on function chambapp_private.operar(text,jsonb) to authenticated;

create or replace function public.chambapp_operar(p_accion text, p_datos jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select chambapp_private.operar(p_accion,p_datos);
$$;
revoke execute on function public.chambapp_operar(text,jsonb) from public, anon, authenticated;
grant execute on function public.chambapp_operar(text,jsonb) to authenticated;

comment on function chambapp_private.operar(text,jsonb) is
  'Task owner/assignees and timer start over operar_odoo; everything else is delegated unchanged.';
notify pgrst, 'reload schema';
commit;
