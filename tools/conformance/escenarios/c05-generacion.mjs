import { base, ID } from '../lib/base.mjs';
import { GENERACION_VIEJA } from '../lib/contexto.mjs';
import { pasos } from '../lib/pasos.mjs';

// X-Chambapp-Generacion: toda escritura (POST /rpc/..., salvo las de copias) debe llevar la
// generación vigente; si no, 409 PT409 GENERACION_CAMBIADA. Las lecturas (GET) no la miran.
const vieja = { generacion: GENERACION_VIEJA };
const sin = { generacion: false };

export default {
  nombre: 'c05-generacion',
  categoria: 'c',
  descripcion:
    'Generación incorrecta, ausente o en mayúsculas en cada familia de RPC -> 409; lecturas y copias no la exigen.',
  requiere: ['comandos'],
  semilla: () => base(),
  peticiones: (ctx) => [
    ...pasos(ctx, [
      ['operar-vieja', 'crear_proyecto', { nombre: 'X' }, vieja],
      ['operar-ausente', 'crear_proyecto', { nombre: 'X' }, sin],
      [
        'operar-vigente-en-mayusculas',
        'crear_proyecto',
        { nombre: 'X' },
        () => ({ generacion: ctx.generacion.toUpperCase() }),
      ],
      ['operar-fichaje-vieja', 'fichar_entrada', { id: ctx.uuid(0xc5) }, vieja],
      ['operar-legacy-vieja', 'consultar_cronometro', {}, vieja],
      ['imputaciones-vieja', 'imputar_partes', { partes: [{ id: ID.h1, version: 1 }] }, vieja],
      [
        'notas-vieja',
        'guardar_nota',
        { id: ctx.uuid(0xc6), titulo: 'T', contenido_md: '', proyecto_ids: [], tarea_ids: [] },
        vieja,
      ],
      ['notas-tarea-vieja', 'guardar_notas_tarea', { id: ID.t1, version: 1, notas: [] }, vieja],
      ['credenciales-vieja', 'eliminar_credencial', { id: ctx.uuid(0xc7), version: 1 }, vieja],
      ['boveda-vieja', 'crear_boveda', {}, vieja],
      ['descansos-vieja', 'eliminar_descanso', { id: ID.d1, version: 1 }, vieja],
      ['calendario-vieja', 'eliminar_ausencia', { id: ID.a1, version: 1 }, vieja],
      ['traspasos-vieja', 'importar_proyecto', {}, vieja],
    ]),
    { id: 'rpc-desconocida-con-generacion-vieja', ...ctx.rpc('funcion_que_no_existe', {}, vieja) },
    // Las lecturas y las RPC de copia no la exigen.
    {
      id: 'lectura-con-generacion-vieja',
      ...ctx.get('proyectos', 'select=id&order=id', { generacion: GENERACION_VIEJA }),
    },
    { id: 'copia-estado-sin-generacion', ...ctx.rpc('chambapp_copia_estado', {}, sin) },
    { id: 'copia-estado-con-generacion-vieja', ...ctx.rpc('chambapp_copia_estado', {}, vieja) },
    {
      id: 'copia-exportar-con-generacion-vieja',
      ...ctx.rpc('chambapp_copia_exportar', {}, { ...vieja, captura: 'estado' }),
    },
    // Con la vigente, la misma petición funciona y no ha cambiado nada por los rechazos.
    ...pasos(ctx, [
      ['operar-vigente', 'crear_proyecto', { nombre: 'Y' }],
      ['consultar-cronometro-vigente', 'consultar_cronometro', {}],
    ]),
    { id: 'proyectos-despues', ...ctx.get('proyectos', 'select=nombre&order=nombre') },
  ],
};
