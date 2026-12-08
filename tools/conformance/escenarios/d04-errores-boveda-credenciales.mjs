import { base, ID } from '../lib/base.mjs';
import { cifrado, filas, sobre, uuid } from '../lib/copia.mjs';
import { pasos } from '../lib/pasos.mjs';

// Con bóveda creada: notas en claro rechazadas, generación de bóveda y credenciales.
const GEN = '0b000000-0000-4000-8000-000000000001';
const OTRA = '0b000000-0000-4000-8000-000000000002';
const NC = uuid(0xb001); // nota cifrada
const CR = uuid(0xb002); // credencial
const X = (n) => uuid(0xb100 + n);
const raw = (ctx, id, rpc, accion, datos) => ({
  id,
  ...ctx.rpc(rpc, { p_accion: accion, p_datos: datos }),
});
const cred = (extra = {}) => ({
  id: X(1),
  proyecto_id: ID.p1,
  boveda_generacion: GEN,
  cifrado: cifrado('F'),
  ...extra,
});

export default {
  nombre: 'd04-errores-boveda-credenciales',
  categoria: 'd',
  descripcion: 'Errores de chambapp_boveda y chambapp_credenciales, y notas en claro con bóveda.',
  requiere: ['comandos'],
  semilla: () => {
    const c = base();
    c.tablas['public.bovedas'] = [filas.boveda(GEN)];
    c.tablas['public.notas'].push(
      filas.nota(NC, '', '', { cifrado: cifrado('C'), boveda_generacion: GEN }),
    );
    c.tablas['public.credenciales'] = [filas.credencial(CR, ID.p1, GEN)];
    return c;
  },
  peticiones: (ctx) =>
    pasos(ctx, [
      [
        'nota-en-claro-con-boveda',
        'guardar_nota',
        { id: X(2), titulo: 'T', contenido_md: '', proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-cifrada-generacion-vieja',
        'guardar_nota',
        { id: X(2), cifrado: cifrado(), boveda_generacion: OTRA, proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-cifrada-demasiado-grande',
        'guardar_nota',
        {
          id: X(2),
          cifrado: `v1.iviviviviviviviv.${'A'.repeat(1_400_001)}`,
          boveda_generacion: GEN,
          proyecto_ids: [],
          tarea_ids: [],
        },
        { cuerpoResumido: true },
      ],
      [
        'nota-cifrada-id-reutilizado',
        'guardar_nota',
        { id: NC, cifrado: cifrado('Z'), boveda_generacion: GEN, proyecto_ids: [], tarea_ids: [] },
      ],
      [
        'nota-cifrada-reintento-identico',
        'guardar_nota',
        { id: NC, cifrado: cifrado('C'), boveda_generacion: GEN, proyecto_ids: [], tarea_ids: [] },
      ],
      ['boveda-datos-invalidos', 'crear_boveda', { generacion: 'x' }],
      [
        'boveda-sal-invalida',
        'crear_boveda',
        { generacion: OTRA, sal: 'corta', iteraciones: 600000, clave_envuelta: sobre() },
      ],
      [
        'boveda-iteraciones-fuera-de-rango',
        'crear_boveda',
        {
          generacion: OTRA,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 99999,
          clave_envuelta: sobre(),
        },
      ],
      [
        'boveda-clave-envuelta-invalida',
        'crear_boveda',
        {
          generacion: OTRA,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 600000,
          clave_envuelta: 'x',
        },
      ],
      [
        'boveda-existente',
        'crear_boveda',
        {
          generacion: OTRA,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 600000,
          clave_envuelta: sobre(),
        },
      ],
      [
        'cambiar-clave-generacion-vieja',
        'cambiar_clave',
        {
          generacion: OTRA,
          version: 1,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 600000,
          clave_envuelta: sobre(),
        },
      ],
      [
        'cambiar-clave-conflicto-version',
        'cambiar_clave',
        {
          generacion: GEN,
          version: 9,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 600000,
          clave_envuelta: sobre(),
        },
      ],
      ['restablecer-sin-confirmacion', 'restablecer_boveda', { generacion: GEN }],
      [
        'restablecer-generacion-vieja',
        'restablecer_boveda',
        { generacion: OTRA, confirmacion: 'BORRAR' },
      ],
      raw(ctx, 'boveda-accion-no-admitida', 'chambapp_boveda', 'otra', { generacion: GEN }),
      ['credencial-datos-invalidos', 'guardar_credencial', { id: 'x' }],
      ['credencial-cifrado-invalido', 'guardar_credencial', cred({ cifrado: 'x' })],
      [
        'credencial-demasiado-grande',
        'guardar_credencial',
        cred({ cifrado: `v1.iviviviviviviviv.${'A'.repeat(262_200)}` }),
        { cuerpoResumido: true },
      ],
      ['credencial-generacion-vieja', 'guardar_credencial', cred({ boveda_generacion: OTRA })],
      ['credencial-proyecto-eliminado', 'guardar_credencial', cred({ proyecto_id: ID.p3 })],
      [
        'credencial-proyecto-desconocido-permitido',
        'guardar_credencial',
        cred({ id: X(3), proyecto_id: X(4) }),
      ],
      ['credencial-editar-no-disponible', 'guardar_credencial', cred({ id: X(5), version: 1 })],
      ['credencial-conflicto-version', 'guardar_credencial', cred({ id: CR, version: 9 })],
      ['credencial-id-reutilizado', 'guardar_credencial', cred({ id: CR, cifrado: cifrado('Y') })],
      [
        'credencial-reintento-identico',
        'guardar_credencial',
        cred({ id: CR, cifrado: cifrado('A') }),
      ],
      ['credencial-eliminar-no-disponible', 'eliminar_credencial', { id: X(6), version: 1 }],
      ['credencial-eliminar-conflicto-version', 'eliminar_credencial', { id: CR, version: 9 }],
      raw(ctx, 'credencial-accion-no-admitida', 'chambapp_credenciales', 'otra', { id: CR }),
      raw(ctx, 'credencial-datos-no-objeto', 'chambapp_credenciales', 'guardar_credencial', 'x'),
    ]),
};
