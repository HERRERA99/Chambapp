begin;

-- Breaks (supabase/migrations/20261202120000_breaks_personal_hours_task_notes.sql)
-- are part of the user's data: backups export and restore them. They only depend on
-- the profile, so they go right after it in insert order.
create or replace function chambapp_local.tablas_copia() returns text[]
language sql immutable set search_path = '' as $$
  select array[
    'public.perfiles', 'public.configuraciones_semanales', 'public.dias_configuracion_semanal',
    'public.jornadas', 'public.proyectos', 'public.tareas', 'public.imputaciones_odoo',
    'public.partes_horas', 'public.fichajes', 'public.ausencias', 'public.descansos', 'public.bovedas',
    'public.notas', 'public.nota_proyectos', 'public.nota_tareas', 'public.credenciales'
  ]
$$;
revoke all on function chambapp_local.tablas_copia() from public, anon, authenticated;

commit;
