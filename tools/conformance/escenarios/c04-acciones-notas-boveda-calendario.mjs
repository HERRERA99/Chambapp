import { base, ID } from '../lib/base.mjs';
import { cifrado, sobre, uuid } from '../lib/copia.mjs';
import { pasos } from '../lib/pasos.mjs';

const GEN = '0b000000-0000-4000-8000-000000000001';
const N = (n) => uuid(0x9000 + n);

export default {
  nombre: 'c04-acciones-notas-boveda-calendario',
  categoria: 'c',
  descripcion: 'Notas, bóveda, credenciales, descansos, calendario y notas temporales de tarea.',
  requiere: ['comandos'],
  semilla: () => base(),
  peticiones: (ctx) =>
    pasos(ctx, [
      [
        'guardar-nota',
        'guardar_nota',
        {
          id: N(1),
          titulo: ' Nueva ',
          contenido_md: 'Texto',
          proyecto_ids: [ID.p1],
          tarea_ids: [ID.t1, ID.t4],
        },
      ],
      [
        'guardar-nota-reintento-identico',
        'guardar_nota',
        {
          id: N(1),
          titulo: ' Nueva ',
          contenido_md: 'Texto',
          proyecto_ids: [ID.p1],
          tarea_ids: [ID.t1, ID.t4],
        },
      ],
      [
        'editar-nota',
        'guardar_nota',
        {
          id: N(1),
          version: 1,
          titulo: 'Nueva 2',
          contenido_md: 'Texto 2',
          proyecto_ids: [],
          tarea_ids: [],
        },
      ],
      ['eliminar-nota', 'eliminar_nota', { id: N(1), version: 2 }],
      [
        'guardar-notas-tarea',
        'guardar_notas_tarea',
        {
          id: ID.t4,
          version: 1,
          notas: [{ id: 'a', texto: 'Hacer', creado_en: '2026-06-03T08:00:00.000Z', hecha: true }],
        },
      ],
      [
        'crear-boveda',
        'crear_boveda',
        {
          generacion: GEN,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 600000,
          clave_envuelta: sobre(),
        },
      ],
      [
        'crear-boveda-reintento-identico',
        'crear_boveda',
        {
          generacion: GEN,
          sal: 'AAAAAAAAAAAAAAAAAAAAAA',
          iteraciones: 600000,
          clave_envuelta: sobre(),
        },
      ],
      [
        'guardar-nota-cifrada',
        'guardar_nota',
        {
          id: N(2),
          cifrado: cifrado('C'),
          boveda_generacion: GEN,
          proyecto_ids: [],
          tarea_ids: [],
        },
      ],
      [
        'guardar-credencial',
        'guardar_credencial',
        { id: N(3), proyecto_id: ID.p1, boveda_generacion: GEN, cifrado: cifrado('D') },
      ],
      [
        'editar-credencial',
        'guardar_credencial',
        { id: N(3), version: 1, proyecto_id: ID.p1, boveda_generacion: GEN, cifrado: cifrado('E') },
      ],
      [
        'cambiar-clave',
        'cambiar_clave',
        {
          generacion: GEN,
          version: 1,
          sal: 'BBBBBBBBBBBBBBBBBBBBBB',
          iteraciones: 700000,
          clave_envuelta: sobre(),
        },
      ],
      ['eliminar-credencial', 'eliminar_credencial', { id: N(3), version: 2 }],
      ['restablecer-boveda', 'restablecer_boveda', { generacion: GEN, confirmacion: 'BORRAR' }],
      [
        'guardar-descanso',
        'guardar_descanso',
        {
          id: N(4),
          inicio_en: '2026-06-03T11:00:00Z',
          fin_en: '2026-06-03T11:15:00Z',
          nota: ' pausa ',
        },
      ],
      [
        'guardar-descanso-reintento',
        'guardar_descanso',
        {
          id: N(4),
          inicio_en: '2026-06-03T11:00:00Z',
          fin_en: '2026-06-03T11:15:00Z',
          nota: ' pausa ',
        },
      ],
      [
        'editar-descanso',
        'guardar_descanso',
        { id: N(4), version: 1, inicio_en: '2026-06-03T11:00:00Z', fin_en: '2026-06-03T11:20:00Z' },
      ],
      ['eliminar-descanso', 'eliminar_descanso', { id: N(4), version: 2 }],
      [
        'guardar-ausencia',
        'guardar_ausencia',
        {
          id: N(5),
          titulo: ' Puente ',
          tipo: 'vacaciones',
          inicio: '2026-07-01',
          fin: '2026-07-03',
        },
      ],
      [
        'guardar-ausencia-asuntos-propios',
        'guardar_ausencia',
        {
          id: N(6),
          titulo: 'Gestión',
          tipo: 'asuntos_propios',
          inicio: '2026-07-07',
          fin: '2026-07-07',
          minutos: 90,
        },
      ],
      [
        'editar-ausencia',
        'guardar_ausencia',
        {
          id: N(5),
          version: 1,
          titulo: 'Puente 2',
          tipo: 'vacaciones',
          inicio: '2026-07-01',
          fin: '2026-07-02',
        },
      ],
      ['eliminar-ausencia', 'eliminar_ausencia', { id: N(5), version: 2 }],
      [
        'sincronizar-festivos',
        'sincronizar_festivos',
        {
          ambito: 'ES',
          anio: 2026,
          festivos: [
            { fecha: '2026-01-01', titulo: 'Año Nuevo' },
            { fecha: '2026-12-25', titulo: 'Navidad' },
          ],
        },
      ],
      [
        'sincronizar-festivos-repetido-actualiza',
        'sincronizar_festivos',
        {
          ambito: 'ES',
          anio: 2026,
          festivos: [{ fecha: '2026-01-01', titulo: 'Año Nuevo (rev.)' }],
        },
      ],
      {
        id: 'ausencias-despues',
        ...ctx.get(
          'ausencias',
          'select=titulo,tipo,inicio,fin,fuente,ambito,minutos,version&order=inicio,id',
        ),
      },
      {
        id: 'notas-despues',
        ...ctx.get(
          'notas_detalle',
          'select=id,titulo,version,cifrado,boveda_generacion&order=titulo,id',
        ),
      },
      { id: 'boveda-despues', ...ctx.get('bovedas', 'select=*') },
    ]),
};
