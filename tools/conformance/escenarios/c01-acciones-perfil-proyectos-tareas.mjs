import { base, ID } from '../lib/base.mjs';
import { pasos } from '../lib/pasos.mjs';

// Acciones de chambapp_operar (operar_legacy y operar) sobre perfil, proyectos y tareas.
// Caso feliz de cada una, con la generación vigente.
export default {
  nombre: 'c01-acciones-perfil-proyectos-tareas',
  categoria: 'c',
  descripcion: 'editar_perfil, crear/editar/eliminar proyecto y tarea.',
  requiere: ['comandos'],
  semilla: () => base(),
  peticiones: (ctx) =>
    pasos(ctx, [
      [
        'editar-perfil',
        'editar_perfil',
        {
          version: 2,
          nombre: 'Ada Nueva',
          intervalo_redondeo_minutos: 30,
          onboarding_completado: true,
          preferencias: { moneda: 'USD' },
        },
      ],
      [
        'crear-proyecto',
        'crear_proyecto',
        { nombre: '  Gamma ', cliente: 'Cliente G', descripcion: 'Desc', presupuesto_minutos: 120 },
      ],
      [
        'crear-tarea-legacy-sin-odoo',
        'crear_tarea',
        (p) => ({
          proyecto_id: p('crear-proyecto').id,
          titulo: 'Tarea G',
          estimacion_minutos: 45,
          estado: 'en_curso',
        }),
      ],
      [
        'editar-proyecto',
        'editar_proyecto',
        (p) => ({
          id: p('crear-proyecto').id,
          version: p('crear-proyecto').version,
          nombre: 'Gamma 2',
          archivado: true,
        }),
      ],
      [
        'crear-tarea-con-odoo',
        'crear_tarea',
        {
          proyecto_id: ID.p2,
          titulo: 'Con Odoo',
          odoo_id: 'T9',
          odoo_url: 'https://odoo.example.com/web#id=9',
        },
      ],
      [
        'editar-tarea',
        'editar_tarea',
        (p) => ({
          id: p('crear-tarea-con-odoo').id,
          version: p('crear-tarea-con-odoo').version,
          titulo: 'Con Odoo 2',
          estado: 'completada',
          odoo_id: null,
          archivado: true,
        }),
      ],
      [
        'eliminar-tarea',
        'eliminar_tarea',
        (p) => ({
          id: p('crear-tarea-legacy-sin-odoo').id,
          version: p('crear-tarea-legacy-sin-odoo').version,
          confirmar_cascada: true,
        }),
      ],
      [
        'eliminar-tarea-repetida-devuelve-la-borrada',
        'eliminar_tarea',
        (p) => ({ id: p('crear-tarea-legacy-sin-odoo').id, version: 99, confirmar_cascada: true }),
      ],
      [
        'eliminar-proyecto',
        'eliminar_proyecto',
        (p) => ({
          id: p('crear-proyecto').id,
          version: p('editar-proyecto').version,
          confirmar_cascada: true,
        }),
      ],
      [
        'eliminar-proyecto-con-tareas-y-partes',
        'eliminar_proyecto',
        { id: ID.p1, version: 1, confirmar_cascada: true },
      ],
      {
        id: 'proyectos-despues',
        ...ctx.get('proyectos', 'select=nombre,version,archivado_en,eliminado_en&order=nombre,id'),
      },
      {
        id: 'partes-despues',
        ...ctx.get('partes_horas', 'select=id,eliminado_en&order=inicio_en,id'),
      },
    ]),
};
