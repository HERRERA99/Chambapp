// Semilla declarativa "base": un espacio de trabajo pequeño con identificadores fijos, fechas
// pasadas (junio de 2026) y un caso de cada tipo. Es DATOS (copia chambapp-servidor-datos v1):
// en Docker se carga con chambapp_copia_importar y en Rust con `fixture cargar`.
import { copia, filas, uuid } from './copia.mjs';

export const ID = {
  cfg: uuid(0x10),
  j1: uuid(0x21),
  j2: uuid(0x22),
  j3: uuid(0x23),
  p1: uuid(0x31),
  p2: uuid(0x32),
  p3: uuid(0x33),
  p4: uuid(0x34),
  t1: uuid(0x41),
  t2: uuid(0x42),
  t3: uuid(0x43),
  t4: uuid(0x44),
  h1: uuid(0x51),
  h2: uuid(0x52),
  h3: uuid(0x53),
  h4: uuid(0x54),
  h5: uuid(0x55),
  f1: uuid(0x61),
  f2: uuid(0x62),
  f3: uuid(0x63),
  d1: uuid(0x71),
  a1: uuid(0x81),
  a2: uuid(0x82),
  n1: uuid(0x91),
  n2: uuid(0x92),
  imp: uuid(0xa1),
};

export function base(extra = {}) {
  const c = copia({
    perfiles: [filas.perfil({ nombre: 'Ada Prueba', preferencias: { moneda: 'EUR' }, version: 2 })],
    configuraciones_semanales: [filas.configuracion(ID.cfg, 2400, '2026-01-05')],
    dias_configuracion_semanal: [1, 2, 3, 4, 5].map((d) => filas.diaConfiguracion(ID.cfg, d, 480)),
    jornadas: [
      filas.jornada(ID.j1, '2026-06-01', { configuracion_id: ID.cfg }),
      filas.jornada(ID.j2, '2026-06-02', { configuracion_id: ID.cfg, notas: 'Día con notas' }),
      filas.jornada(ID.j3, '2026-06-03', { configuracion_id: ID.cfg, minutos_objetivo: 240 }),
    ],
    proyectos: [
      filas.proyecto(ID.p1, 'Alfa', {
        cliente: 'Cliente A',
        presupuesto_minutos: 6000,
        descripcion: 'Proyecto principal',
      }),
      filas.proyecto(ID.p2, 'Beta'),
      filas.proyecto(ID.p3, 'Borrado', { eliminado_en: '2026-06-05T10:00:00+00:00' }),
      filas.proyecto(ID.p4, 'Archivado', { archivado_en: '2026-06-04T10:00:00+00:00' }),
    ],
    tareas: [
      filas.tarea(ID.t1, ID.p1, 'Diseñar', {
        odoo_id: 'T100',
        odoo_url: 'https://odoo.example.com/web#id=100',
        estimacion_minutos: 600,
        notas_temporales: [
          { id: 'n-1', texto: 'Llamar', creado_en: '2026-06-01T08:00:00.000Z', hecha: false },
        ],
      }),
      filas.tarea(ID.t2, ID.p1, 'Implementar', { estado: 'en_curso' }),
      filas.tarea(ID.t3, ID.p3, 'Tarea de proyecto borrado', {
        eliminado_en: '2026-06-05T10:00:00+00:00',
      }),
      filas.tarea(ID.t4, ID.p2, 'Revisar'),
    ],
    imputaciones_odoo: [filas.imputacion(ID.imp, ID.t1, ID.j2)],
    partes_horas: [
      filas.parte(ID.h1, ID.j1, ID.t1, '2026-06-01T08:00:00+00:00', '2026-06-01T09:30:00+00:00', {
        descripcion: 'Primera parte',
      }),
      filas.parte(ID.h2, ID.j1, ID.t2, '2026-06-01T10:00:00+00:00', '2026-06-01T12:00:00.5+00:00'),
      filas.parte(ID.h3, ID.j2, ID.t1, '2026-06-02T08:00:00+00:00', '2026-06-02T10:00:00+00:00', {
        imputado_en_odoo: true,
        imputacion_odoo_id: ID.imp,
      }),
      filas.parte(ID.h5, ID.j1, ID.t1, '2026-06-01T09:30:00+00:00', '2026-06-01T09:45:00+00:00'),
      filas.parte(ID.h4, ID.j2, ID.t1, '2026-06-02T13:00:00+00:00', '2026-06-02T14:00:00+00:00', {
        eliminado_en: '2026-06-02T15:00:00+00:00',
      }),
    ],
    fichajes: [
      filas.fichaje(ID.f1, ID.j1, '2026-06-01T07:30:00+00:00', '2026-06-01T15:30:00+00:00'),
      filas.fichaje(ID.f2, ID.j2, '2026-06-02T07:00:00.123456+00:00', '2026-06-02T15:00:00+00:00'),
      filas.fichaje(ID.f3, ID.j2, '2026-06-02T16:00:00+00:00', '2026-06-02T16:30:00+00:00', {
        eliminado_en: '2026-06-02T17:00:00+00:00',
      }),
    ],
    descansos: [
      filas.descanso(ID.d1, '2026-06-01T11:00:00+00:00', '2026-06-01T11:30:00+00:00', {
        nota: 'Café',
      }),
    ],
    ausencias: [
      filas.ausencia(ID.a1, 'Vacaciones', 'vacaciones', '2026-08-03', '2026-08-07'),
      filas.ausencia(ID.a2, 'Médico', 'asuntos_propios', '2026-06-10', '2026-06-10', {
        minutos: 120,
      }),
    ],
    notas: [
      filas.nota(ID.n1, 'Nota uno', '# Hola\n\nTexto', { version: 2 }),
      filas.nota(ID.n2, 'Sin enlaces', ''),
    ],
    nota_proyectos: [filas.notaProyecto(ID.n1, ID.p1)],
    nota_tareas: [filas.notaTarea(ID.n1, ID.t1)],
  });
  for (const [t, lista] of Object.entries(extra))
    c.tablas[t.includes('.') ? t : `public.${t}`] = lista;
  return c;
}

/** Base + un cronómetro en marcha (parte abierto de la tarea t4, 2026-06-05). */
export function baseConCronometro() {
  const c = base();
  c.tablas['public.jornadas'].push(
    filas.jornada(uuid(0x24), '2026-06-05', { configuracion_id: ID.cfg }),
  );
  c.tablas['public.partes_horas'].push(
    filas.parte(uuid(0x56), uuid(0x24), ID.t4, '2026-06-05T08:00:00+00:00', null, {
      descripcion: 'En marcha',
    }),
  );
  return c;
}
export const PARTE_ABIERTO = uuid(0x56);
