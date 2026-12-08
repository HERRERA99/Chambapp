import { pasos } from '../lib/pasos.mjs';

// Estados que la API no deja crear y que se siembran por SQL en la pila Docker (por eso
// `requiere: ['sql']`: no se puede reproducir contra un servidor sin Docker). Cada caso documenta
// su fixture. Al terminar, el siguiente escenario restaura el perfil con la importación de limpieza.
export default {
  nombre: 'd05-errores-sql-fixtures',
  categoria: 'd',
  descripcion:
    'PERFIL_NO_DISPONIBLE (42501): se borra el perfil por SQL; estado HTTP de un 42501 sin JWT.',
  requiere: ['sql', 'comandos'],
  preparar: (ctx) => {
    // Fixture: sin fila en perfiles el usuario fijo del shim existe en auth.users pero no tiene perfil.
    ctx.sql("delete from public.perfiles where id = '00000000-0000-4000-8000-000000000001'");
  },
  peticiones: (ctx) =>
    pasos(ctx, [
      ['operar-sin-perfil', 'editar_perfil', { version: 1, nombre: 'X' }],
      ['operar-legacy-sin-perfil', 'crear_proyecto', { nombre: 'X' }],
      [
        'notas-sin-perfil',
        'guardar_nota',
        { id: ctx.uuid(1), titulo: 'T', contenido_md: '', proyecto_ids: [], tarea_ids: [] },
      ],
      ['imputaciones-sin-perfil', 'imputar_partes', { partes: [{ id: ctx.uuid(1), version: 1 }] }],
      ['credenciales-sin-perfil', 'eliminar_credencial', { id: ctx.uuid(1), version: 1 }],
      [
        'boveda-sin-perfil',
        'restablecer_boveda',
        { generacion: ctx.uuid(1), confirmacion: 'BORRAR' },
      ],
      ['descansos-sin-perfil', 'eliminar_descanso', { id: ctx.uuid(1), version: 1 }],
      ['notas-tarea-sin-perfil', 'guardar_notas_tarea', { id: ctx.uuid(1), version: 1, notas: [] }],
      { id: 'perfil-ausente-lectura', ...ctx.get('perfiles', 'select=*', {}) },
      {
        id: 'copia-exportar-sin-perfil',
        ...ctx.rpc('chambapp_copia_exportar', {}, { generacion: false, captura: 'completa' }),
      },
    ]),
};
