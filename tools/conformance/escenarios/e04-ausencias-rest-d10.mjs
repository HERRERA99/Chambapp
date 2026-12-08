import { base, ID } from '../lib/base.mjs';

// Diferencia aceptada D10 (2/2): `ausencias` tiene INSERT/UPDATE/DELETE para el rol de PostgREST,
// así que un cliente local con la generación vigente PUEDE escribirla directamente por REST. El
// servidor Rust responderá 405 PGRST105 a cualquier POST/PATCH/DELETE sobre una tabla. Se captura
// aquí lo que hace Docker. Las demás tablas devuelven 401 42501 (ver a04).
const A = '0a000000-0000-4000-8000-0000000000e4';
const rest = (ctx, extra) => ({ origen: 'app', generacion: true, ...extra });

export default {
  nombre: 'e04-ausencias-rest-d10',
  categoria: 'e',
  descripcion: 'Escrituras REST directas sobre ausencias (POST/PATCH/DELETE) con y sin generación.',
  semilla: () => base(),
  peticiones: (ctx) => [
    {
      id: 'post-sin-generacion-409',
      metodo: 'POST',
      ruta: '/rest/v1/ausencias',
      cuerpo: {
        id: A,
        titulo: 'REST',
        tipo: 'vacaciones',
        inicio: '2026-09-01',
        fin: '2026-09-02',
      },
      ...rest(ctx, { generacion: false }),
    },
    {
      id: 'post-con-generacion',
      metodo: 'POST',
      ruta: '/rest/v1/ausencias',
      cuerpo: {
        id: A,
        titulo: 'REST',
        tipo: 'vacaciones',
        inicio: '2026-09-01',
        fin: '2026-09-02',
      },
      ...rest(ctx),
    },
    {
      id: 'post-con-return-representation',
      metodo: 'POST',
      ruta: '/rest/v1/ausencias',
      cuerpo: {
        id: ctx.uuid(0xe41),
        titulo: 'REST 2',
        tipo: 'vacaciones',
        inicio: '2026-09-08',
        fin: '2026-09-08',
      },
      cabeceras: { Prefer: 'return=representation' },
      ...rest(ctx),
    },
    {
      id: 'post-duplicado-409',
      metodo: 'POST',
      ruta: '/rest/v1/ausencias',
      cuerpo: {
        id: A,
        titulo: 'REST',
        tipo: 'vacaciones',
        inicio: '2026-09-01',
        fin: '2026-09-02',
      },
      ...rest(ctx),
    },
    {
      id: 'post-check-violado',
      metodo: 'POST',
      ruta: '/rest/v1/ausencias',
      cuerpo: { titulo: 'Mal', tipo: 'otro', inicio: '2026-09-01', fin: '2026-09-02' },
      ...rest(ctx),
    },
    {
      id: 'patch-ausencia',
      metodo: 'PATCH',
      ruta: `/rest/v1/ausencias?id=eq.${A}`,
      cuerpo: { titulo: 'REST editada' },
      ...rest(ctx),
    },
    {
      id: 'patch-ausencia-version-incrementada',
      ...ctx.get('ausencias', `select=titulo,version&id=eq.${A}`),
    },
    {
      id: 'patch-sin-filas',
      metodo: 'PATCH',
      ruta: `/rest/v1/ausencias?id=eq.${ctx.uuid(0xe42)}`,
      cuerpo: { titulo: 'x' },
      ...rest(ctx),
    },
    {
      id: 'patch-ausencia-sembrada-con-representation',
      metodo: 'PATCH',
      ruta: `/rest/v1/ausencias?id=eq.${ID.a1}`,
      cuerpo: { titulo: 'Vacaciones editadas' },
      cabeceras: { Prefer: 'return=representation' },
      ...rest(ctx),
    },
    {
      id: 'delete-ausencia',
      metodo: 'DELETE',
      ruta: `/rest/v1/ausencias?id=eq.${A}`,
      ...rest(ctx),
    },
    { id: 'delete-sin-filtro', metodo: 'DELETE', ruta: '/rest/v1/ausencias', ...rest(ctx) },
    {
      id: 'ausencias-despues',
      ...ctx.get('ausencias', 'select=titulo,tipo,version&order=inicio,id'),
    },
    {
      id: 'post-en-otra-tabla-401',
      metodo: 'POST',
      ruta: '/rest/v1/descansos',
      cuerpo: { inicio_en: '2026-06-03T08:00:00Z', fin_en: '2026-06-03T09:00:00Z' },
      ...rest(ctx),
    },
    {
      id: 'post-en-vista-401',
      metodo: 'POST',
      ruta: '/rest/v1/partes_detalle',
      cuerpo: {},
      ...rest(ctx),
    },
  ],
};
