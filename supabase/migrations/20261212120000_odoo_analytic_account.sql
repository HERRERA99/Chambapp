begin;

-- One local project can contain tasks from different Odoo projects.
alter table public.tareas
  add column cuenta_analitica text,
  add column codigo_cuenta_analitica text,
  add constraint tareas_cuenta_analitica_formato check (
    (cuenta_analitica is null or (length(cuenta_analitica) <= 300 and cuenta_analitica ~ '[^[:space:]]'))
    and (codigo_cuenta_analitica is null or (cuenta_analitica is not null
      and length(codigo_cuenta_analitica) <= 100 and codigo_cuenta_analitica ~ '[^[:space:]]'))
  );

-- Keep ownership, locks, version checks and grants of the original RPCs. Since
-- 20261211120000 the full command set lives in operar_odoo, behind the operar wrapper.
create or replace function chambapp_private.operar_odoo(p_accion text, p_datos jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid(); perfil public.perfiles; tarea public.tareas;
  fichaje public.fichajes; jornada public.jornadas;
  op chambapp_private.operaciones_fichajes;
  entidad uuid; esperado bigint; ahora timestamptz; ini timestamptz; fin timestamptz;
  zona text; fecha_destino date; respuesta jsonb;
begin
  if u is null then raise exception 'SESION_REQUERIDA' using errcode = '42501'; end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' then raise exception 'DATOS_INVALIDOS'; end if;
  select * into perfil from public.perfiles where id = u for update;
  if not found then raise exception 'PERFIL_NO_DISPONIBLE' using errcode = '42501'; end if;
  ahora := clock_timestamp();

  if p_accion in ('fichar_entrada','fichar_salida','crear_fichaje','editar_fichaje','eliminar_fichaje') then
    entidad := (p_datos ->> 'id')::uuid;
    if entidad is null then raise exception 'FICHAJE_ID_REQUERIDO'; end if;
    if p_accion in ('fichar_entrada','crear_fichaje') then esperado := 0;
    else
      esperado := (p_datos ->> 'version')::bigint;
      if esperado is null or esperado < 1 then raise exception 'CONFLICTO_VERSION'; end if;
    end if;
    select * into op from chambapp_private.operaciones_fichajes
      where usuario_id = u and fichaje_id = entidad and tipo = p_accion and version_solicitada = esperado;
    if found then
      if op.parametros <> p_datos then
        if esperado = 0 then raise exception 'FICHAJE_ID_REUTILIZADO'; end if;
        raise exception 'CONFLICTO_VERSION';
      end if;
      return op.resultado;
    end if;

    if p_accion in ('fichar_entrada','crear_fichaje') then
      if exists(select 1 from public.fichajes where id = entidad) then
        raise exception 'FICHAJE_ID_REUTILIZADO'; end if;
      if p_accion = 'fichar_entrada' then ini := ahora; fin := null;
      else
        ini := chambapp_private.instante_fichaje(p_datos ->> 'inicio_en');
        fin := chambapp_private.instante_fichaje(p_datos ->> 'fin_en');
        if ini is null then raise exception 'ENTRADA_REQUERIDA'; end if;
      end if;
      jornada := chambapp_private.obtener_jornada(u,(ini at time zone perfil.zona_horaria)::date,perfil.zona_horaria);
      insert into public.fichajes(id,usuario_id,jornada_id,inicio_en,fin_en)
        values(entidad,u,jornada.id,ini,fin) returning * into fichaje;
    else
      select * into fichaje from public.fichajes where id = entidad and usuario_id = u;
      if not found then raise exception 'FICHAJE_NO_DISPONIBLE'; end if;
      if fichaje.eliminado_en is not null then
        if p_accion = 'eliminar_fichaje' then return to_jsonb(fichaje); end if;
        raise exception 'FICHAJE_NO_DISPONIBLE'; end if;
      if esperado is distinct from fichaje.version then raise exception 'CONFLICTO_VERSION'; end if;
      if p_accion = 'fichar_salida' then
        if fichaje.fin_en is null then
          update public.fichajes set fin_en = greatest(ahora,inicio_en + interval '1 microsecond')
            where id = entidad returning * into fichaje;
        end if;
      elsif p_accion = 'eliminar_fichaje' then
        update public.fichajes set eliminado_en = ahora where id = entidad returning * into fichaje;
      else
        ini := case when p_datos ? 'inicio_en' then chambapp_private.instante_fichaje(p_datos ->> 'inicio_en') else fichaje.inicio_en end;
        fin := case when p_datos ? 'fin_en' then chambapp_private.instante_fichaje(p_datos ->> 'fin_en') else fichaje.fin_en end;
        if ini is null then raise exception 'ENTRADA_REQUERIDA'; end if;
        select * into jornada from public.jornadas where id = fichaje.jornada_id and usuario_id = u;
        zona := jornada.zona_horaria; fecha_destino := (ini at time zone zona)::date;
        if fecha_destino <> jornada.fecha then
          jornada := chambapp_private.obtener_jornada(u,fecha_destino,zona);
          if jornada.zona_horaria <> zona and coalesce(p_datos ->> 'confirmar_zona','') <> jornada.zona_horaria then
            raise exception 'CONFIRMAR_CAMBIO_ZONA:%', jornada.zona_horaria; end if;
        end if;
        update public.fichajes set inicio_en = ini, fin_en = fin, jornada_id = jornada.id
          where id = entidad returning * into fichaje;
      end if;
    end if;
    respuesta := to_jsonb(fichaje);
    insert into chambapp_private.operaciones_fichajes(usuario_id,fichaje_id,tipo,version_solicitada,parametros,resultado)
      values(u,entidad,p_accion,esperado,p_datos,respuesta);
    return respuesta;
  end if;

  case p_accion
  when 'crear_tarea' then
    insert into public.tareas(usuario_id,proyecto_id,titulo,descripcion,estado,estimacion_minutos,odoo_id,odoo_url,
        cuenta_analitica,codigo_cuenta_analitica)
      values(u,(p_datos ->> 'proyecto_id')::uuid,p_datos ->> 'titulo',p_datos ->> 'descripcion',
        coalesce(p_datos ->> 'estado','pendiente'),(p_datos ->> 'estimacion_minutos')::integer,
        p_datos ->> 'odoo_id',p_datos ->> 'odoo_url',
        p_datos ->> 'cuenta_analitica',p_datos ->> 'codigo_cuenta_analitica') returning * into tarea;
    return to_jsonb(tarea);
  when 'editar_tarea' then
    select * into tarea from public.tareas where id = (p_datos ->> 'id')::uuid and usuario_id = u;
    if not found or tarea.eliminado_en is not null then raise exception 'TAREA_NO_DISPONIBLE'; end if;
    if (p_datos ->> 'version')::bigint is distinct from tarea.version then raise exception 'CONFLICTO_VERSION'; end if;
    -- Discard the previous account if the task is linked to another Odoo record.
    if p_datos ? 'cuenta_analitica'
       or (p_datos ? 'odoo_url' and p_datos ->> 'odoo_url' is distinct from tarea.odoo_url)
       or (p_datos ? 'odoo_id' and p_datos ->> 'odoo_id' is distinct from tarea.odoo_id) then
      tarea.cuenta_analitica := p_datos ->> 'cuenta_analitica';
      tarea.codigo_cuenta_analitica := p_datos ->> 'codigo_cuenta_analitica';
    end if;
    update public.tareas set
      cuenta_analitica = tarea.cuenta_analitica,
      codigo_cuenta_analitica = tarea.codigo_cuenta_analitica,
      titulo = case when p_datos ? 'titulo' then p_datos ->> 'titulo' else titulo end,
      descripcion = case when p_datos ? 'descripcion' then p_datos ->> 'descripcion' else descripcion end,
      estado = case when p_datos ? 'estado' then p_datos ->> 'estado' else estado end,
      estimacion_minutos = case when p_datos ? 'estimacion_minutos' then (p_datos ->> 'estimacion_minutos')::integer else estimacion_minutos end,
      proyecto_id = case when p_datos ? 'proyecto_id' then (p_datos ->> 'proyecto_id')::uuid else proyecto_id end,
      odoo_id = case when p_datos ? 'odoo_id' then p_datos ->> 'odoo_id' else odoo_id end,
      odoo_url = case when p_datos ? 'odoo_url' then p_datos ->> 'odoo_url' else odoo_url end,
      archivado_en = case when p_datos ? 'archivado' then case when (p_datos ->> 'archivado')::boolean
        then coalesce(archivado_en,ahora) else null end else archivado_en end
      where id = tarea.id returning * into tarea;
    return to_jsonb(tarea);
  else return chambapp_private.operar_legacy(p_accion,p_datos);
  end case;
end $$;

create or replace function chambapp_private.traspasos(p_accion text, p_datos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := auth.uid();
  traspaso uuid;
  previo chambapp_private.traspasos;
  proyecto jsonb;
  pid uuid;
  fila jsonb;
  jornada public.jornadas;
  ids uuid[];
  n_tareas integer;
  n_partes integer;
  grupo record;
  nueva uuid;
  ahora timestamptz := clock_timestamp();
  respuesta jsonb;
begin
  perform chambapp_private.bloquear_perfil(u);
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' or
     not chambapp_private.es_uuid(p_datos->'traspaso_id') then
    raise exception 'TRASPASO_DATOS_INVALIDOS';
  end if;
  traspaso := (p_datos->>'traspaso_id')::uuid;
  select * into previo from chambapp_private.traspasos where usuario_id = u and id = traspaso;
  if found then
    if previo.tipo <> p_accion or previo.parametros <> p_datos then
      raise exception 'TRASPASO_ID_REUTILIZADO'; end if;
    return previo.resultado;
  end if;

  if p_accion = 'importar_proyecto' then
    proyecto := p_datos->'proyecto';
    if jsonb_typeof(proyecto) is distinct from 'object' or not chambapp_private.es_uuid(proyecto->'id') or
       jsonb_typeof(p_datos->'tareas') is distinct from 'array' or
       jsonb_typeof(p_datos->'partes') is distinct from 'array' or
       jsonb_array_length(p_datos->'tareas') > 10000 or jsonb_array_length(p_datos->'partes') > 200000 or
       exists(select 1 from jsonb_array_elements(p_datos->'tareas') e
         where not chambapp_private.es_uuid(e->'id') or (e->>'proyecto_id') is distinct from (proyecto->>'id')) or
       exists(select 1 from jsonb_array_elements(p_datos->'partes') e
         where not chambapp_private.es_uuid(e->'id') or not chambapp_private.es_uuid(e->'tarea_id') or
           (e->'imputacion_odoo_id' is not null and jsonb_typeof(e->'imputacion_odoo_id') <> 'null'
             and not chambapp_private.es_uuid(e->'imputacion_odoo_id')) or
           (e->>'fecha') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(e->>'zona_horaria','') = '') or
       exists(select 1 from jsonb_array_elements(p_datos->'partes') e
         where not exists(select 1 from jsonb_array_elements(p_datos->'tareas') t where t->>'id' = e->>'tarea_id')) then
      raise exception 'TRASPASO_DATOS_INVALIDOS';
    end if;
    pid := (proyecto->>'id')::uuid;
    if exists(select 1 from jsonb_array_elements(p_datos->'partes') e where e->'fin_en' is null or
         jsonb_typeof(e->'fin_en') = 'null') then
      raise exception 'DETENER_O_DESCARTAR_ACTIVO';
    end if;
    -- Every id must be new here (of any account): a record lives in one place only.
    select array_agg(x) into ids from (
      select pid x
      union all select (e->>'id')::uuid from jsonb_array_elements(p_datos->'tareas') e
      union all select (e->>'id')::uuid from jsonb_array_elements(p_datos->'partes') e
      union all select distinct (e->>'imputacion_odoo_id')::uuid from jsonb_array_elements(p_datos->'partes') e
        where jsonb_typeof(e->'imputacion_odoo_id') = 'string') s;
    if (select count(*) from unnest(ids)) <> (select count(distinct x) from unnest(ids) x) or
       exists(select 1 from public.proyectos where id = any(ids)) or
       exists(select 1 from public.tareas where id = any(ids)) or
       exists(select 1 from public.partes_horas where id = any(ids)) or
       exists(select 1 from public.imputaciones_odoo where id = any(ids)) then
      raise exception 'TRASPASO_ID_EXISTENTE';
    end if;

    -- Inserted unarchived; archived ones are archived at the end (the triggers refuse
    -- new children under an archived parent).
    insert into public.proyectos(id, usuario_id, nombre, descripcion, cliente, presupuesto_minutos)
      values(pid, u, proyecto->>'nombre', proyecto->>'descripcion', proyecto->>'cliente',
        (proyecto->>'presupuesto_minutos')::integer);
    insert into public.tareas(id, usuario_id, proyecto_id, titulo, descripcion, estado, estimacion_minutos,
        odoo_id, odoo_url, cuenta_analitica, codigo_cuenta_analitica)
      select (e->>'id')::uuid, u, pid, e->>'titulo', e->>'descripcion', coalesce(e->>'estado','pendiente'),
        (e->>'estimacion_minutos')::integer, e->>'odoo_id', e->>'odoo_url',
        e->>'cuenta_analitica', e->>'codigo_cuenta_analitica'
      from jsonb_array_elements(p_datos->'tareas') e;
    for fila in select value from jsonb_array_elements(p_datos->'partes') loop
      jornada := chambapp_private.obtener_jornada(u, (fila->>'fecha')::date, fila->>'zona_horaria');
      insert into public.partes_horas(id, usuario_id, jornada_id, tarea_id, inicio_en, fin_en,
          intervalo_redondeo_minutos, descripcion)
        values((fila->>'id')::uuid, u, jornada.id, (fila->>'tarea_id')::uuid, (fila->>'inicio_en')::timestamptz,
          (fila->>'fin_en')::timestamptz, (fila->>'intervalo_redondeo_minutos')::smallint, fila->>'descripcion');
    end loop;
    -- Imputations keep their id; one imputation groups entries of one task and day.
    for grupo in
      select (e->>'imputacion_odoo_id')::uuid imputacion, array_agg((e->>'id')::uuid) partes
      from jsonb_array_elements(p_datos->'partes') e
      where jsonb_typeof(e->'imputacion_odoo_id') = 'string' group by 1
    loop
      if (select count(distinct (h.tarea_id, h.jornada_id)) from public.partes_horas h
          where h.id = any(grupo.partes)) <> 1 then
        raise exception 'PARTES_DE_DISTINTO_GRUPO';
      end if;
      insert into public.imputaciones_odoo(id, usuario_id, tarea_id, jornada_id)
        select grupo.imputacion, u, h.tarea_id, h.jornada_id from public.partes_horas h
        where h.id = grupo.partes[1];
      update public.partes_horas set imputacion_odoo_id = grupo.imputacion where id = any(grupo.partes);
    end loop;
    update public.tareas set archivado_en = ahora
      where proyecto_id = pid and usuario_id = u and id in (
        select (e->>'id')::uuid from jsonb_array_elements(p_datos->'tareas') e
        where coalesce((e->>'archivado')::boolean, false));
    if coalesce((proyecto->>'archivado')::boolean, false) then
      update public.proyectos set archivado_en = ahora where id = pid;
    end if;
    select count(*) into n_tareas from public.tareas where proyecto_id = pid;
    select count(*) into n_partes from public.partes_horas h join public.tareas t on t.id = h.tarea_id
      where t.proyecto_id = pid;
    respuesta := jsonb_build_object('proyecto_id', pid, 'tareas', n_tareas, 'partes', n_partes);

  elsif p_accion = 'purgar_proyecto' then
    if not chambapp_private.es_uuid(p_datos->'proyecto_id') or
       (p_datos->>'confirmar') is distinct from 'true' then
      raise exception 'TRASPASO_DATOS_INVALIDOS';
    end if;
    pid := (p_datos->>'proyecto_id')::uuid;
    perform 1 from public.proyectos where id = pid and usuario_id = u for update;
    if not found then raise exception 'PROYECTO_NO_DISPONIBLE'; end if;
    if exists(select 1 from public.partes_horas h join public.tareas t on t.id = h.tarea_id
        where t.proyecto_id = pid and h.usuario_id = u and h.fin_en is null and h.eliminado_en is null) then
      raise exception 'DETENER_O_DESCARTAR_ACTIVO';
    end if;
    -- Physically removed (tombstones included): the project now lives in the browser.
    -- Notes and credentials keep the same ids and stay linked.
    delete from chambapp_private.operaciones_cronometro o using public.partes_horas h, public.tareas t
      where o.parte_id = h.id and h.tarea_id = t.id and t.proyecto_id = pid and o.usuario_id = u;
    delete from public.partes_horas h using public.tareas t
      where h.tarea_id = t.id and t.proyecto_id = pid and h.usuario_id = u;
    delete from public.imputaciones_odoo i using public.tareas t
      where i.tarea_id = t.id and t.proyecto_id = pid and i.usuario_id = u;
    delete from public.tareas where proyecto_id = pid and usuario_id = u;
    delete from public.proyectos where id = pid and usuario_id = u;
    respuesta := jsonb_build_object('proyecto_id', pid, 'purgado', true);
  else
    raise exception 'ACCION_NO_ADMITIDA';
  end if;

  insert into chambapp_private.traspasos(usuario_id, id, tipo, proyecto_id, parametros, resultado)
    values(u, traspaso, p_accion, pid, p_datos, respuesta);
  return respuesta;
end;
$$;

commit;
