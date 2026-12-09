import { msg } from '../../../../i18n/tx';
import type { IconName } from '../../../../shared/ui/Icon';

/** Things to ask Copilot once Chambapp is connected (also in docs/copilot-mcp.md). */
export const EXAMPLE_PROMPTS = [
  msg('¿Cómo voy hoy? ¿Cuánto me falta para cuadrar el día?'),
  msg('Empieza el cronómetro en la tarea de facturación desde las 9:10.'),
  msg('Ayer de 15:00 a 16:30 estuve en la T4521, apúntalo.'),
  msg('Prepárame el resumen para la daily.'),
  msg('Cuadra el día de ayer: propónme partes para los huecos.'),
  msg('¿Qué me falta para poder enviar la semana a Odoo?'),
  msg('Pon un descanso de 14:00 a 14:45.'),
  msg('Crea la tarea «Migrar informes» en el proyecto Acme con 6 h de estimación.'),
];

/** What the MCP tools cover, grouped as in the docs, with one example each. */
export const TOOL_GROUPS: { icon: IconName; title: string; text: string; example: string }[] = [
  {
    icon: 'gauge',
    title: msg('Consultar'),
    text: msg('Tu día, tu semana, proyectos, tareas, partes, fichajes, descansos y calendario.'),
    example: msg('¿Qué días de esta semana no cuadran y por qué?'),
  },
  {
    icon: 'zap',
    title: msg('Ayudas'),
    text: msg(
      'Cuadrar el día con los huecos sin parte, preparar el envío de la semana y el resumen de la daily.',
    ),
    example: msg('Prepárame el resumen para la daily.'),
  },
  {
    icon: 'timer',
    title: msg('Cronómetro'),
    text: msg('Iniciarlo (también desde una hora pasada) y pararlo.'),
    example: msg('Empieza el cronómetro en la tarea de facturación desde las 9:10.'),
  },
  {
    icon: 'clock',
    title: msg('Partes y fichajes'),
    text: msg('Crear, cambiar y borrar partes, fichajes y descansos, con las reglas de la app.'),
    example: msg('Ayer de 15:00 a 16:30 estuve en la T4521, apúntalo.'),
  },
  {
    icon: 'tasks',
    title: msg('Proyectos y tareas'),
    text: msg('Crear y editar proyectos y tareas, y apuntar notas rápidas.'),
    example: msg('Crea la tarea «Migrar informes» en el proyecto Acme con 6 h de estimación.'),
  },
  {
    icon: 'calendar',
    title: msg('Calendario y jornada'),
    text: msg('Ausencias, festivos y tu jornada de cada día de la semana.'),
    example: msg('El viernes 19 tengo vacaciones, apúntalo.'),
  },
];
