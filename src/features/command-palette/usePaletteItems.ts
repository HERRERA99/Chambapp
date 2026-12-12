import { useNavigate } from 'react-router-dom';
import { navigationItems, settingsItem } from '../../app/navigation';
import { paths } from '../../app/paths';
import { useAttendance } from '../attendance/useAttendance';
import { formatTaskName, taskAliasOf } from '../../domain/taskAlias';
import { isArchivedTask } from '../tasks/taskQueue';
import { useTracker } from '../tracker/useTracker';
import { useWorkspace } from '../workspace/useWorkspace';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import type { IconName } from '../../shared/ui/Icon';
import { translateError } from '../../i18n/errors';
import { msg, tx } from '../../i18n/tx';
import type { PaletteItem } from './paletteSearch';
import type { PaletteNavigationState } from './paletteState';
import { useTutorial } from '../tutorial/useTutorial';

// Settings sections (SettingsPage reads the section from the URL hash).
const SETTINGS_SECTIONS: readonly { id: string; label: string; icon: IconName }[] = [
  { id: 'perfil', label: msg('Perfil y zona horaria'), icon: 'user' },
  { id: 'jornada', label: msg('Jornada semanal'), icon: 'calendar' },
  { id: 'redondeo', label: msg('Redondeo'), icon: 'timer' },
  { id: 'recordatorios', label: msg('Recordatorios'), icon: 'bell' },
  { id: 'datos', label: msg('Datos'), icon: 'database' },
  { id: 'extension', label: msg('Extensión'), icon: 'zap' },
  { id: 'copilot', label: msg('Copilot'), icon: 'code' },
  { id: 'seguridad', label: msg('Seguridad'), icon: 'shield' },
];

/** Everything the palette can do right now, in both editions. */
export function usePaletteItems({ onSignOut }: { onSignOut?: () => void }): PaletteItem[] {
  const navigate = useNavigate();
  const notify = useFeedback();
  const tutorial = useTutorial();
  const { data } = useWorkspace();
  const tracker = useTracker();
  const attendance = useAttendance();
  if (!data) return [];

  const projectById = new Map(data.projects.map((project) => [project.id, project]));
  const tasks = data.tasks
    .filter(
      (task) =>
        !task.eliminado_en &&
        task.estado !== 'completada' &&
        !isArchivedTask(task, data.projects) &&
        !projectById.get(task.proyecto_id)?.eliminado_en,
    )
    // In progress first, then the most recently updated.
    .sort(
      (a, b) =>
        Number(b.estado === 'en_curso') - Number(a.estado === 'en_curso') ||
        b.actualizado_en.localeCompare(a.actualizado_en),
    );
  const taskTitle = (id: string | null | undefined) =>
    formatTaskName(data.tasks.find((task) => task.id === id));
  const describe = (task: (typeof tasks)[number]) =>
    [projectById.get(task.proyecto_id)?.nombre, task.odoo_id ? `#${task.odoo_id}` : null]
      .filter(Boolean)
      .join(' · ');

  /** Runs a data action and reports the result (errors in the current language). */
  const act = (action: () => Promise<void>, done: string) => async () => {
    try {
      await action();
      notify(done);
    } catch (cause) {
      notify(translateError(cause));
    }
  };

  const items: PaletteItem[] = [];

  // ----------------------------------------------------------------- actions
  if (!attendance.busy && !attendance.pending)
    items.push(
      attendance.active
        ? {
            id: 'fichar-salida',
            group: 'acciones',
            title: tx('Fichar salida ahora'),
            keywords: 'clock out salida fichaje',
            icon: 'logout',
            run: act(() => attendance.stop(), tx('Salida fichada.')),
          }
        : {
            id: 'fichar-entrada',
            group: 'acciones',
            title: tx('Fichar entrada ahora'),
            keywords: 'clock in entrada fichaje',
            icon: 'play',
            run: act(() => attendance.start(), tx('Entrada fichada.')),
          },
    );
  const trackerFree = !tracker.busy && !tracker.pending;
  if (trackerFree && tracker.active) {
    const detail =
      tracker.active.tarea_id === null ? tx('Sin tarea') : taskTitle(tracker.active.tarea_id);
    items.push(
      {
        id: 'cronometro-pausar',
        group: 'acciones',
        title: tx('Pausar cronómetro'),
        detail,
        keywords: 'timer pause',
        icon: 'pause',
        run: act(() => tracker.pause(), tx('Cronómetro en pausa.')),
      },
      {
        id: 'cronometro-detener',
        group: 'acciones',
        title: tx('Detener cronómetro'),
        detail,
        keywords: 'timer stop parar',
        icon: 'stop',
        run: act(() => tracker.stop(), tx('Cronómetro detenido.')),
      },
    );
  } else if (trackerFree && tracker.pausedTaskId)
    items.push({
      id: 'cronometro-reanudar',
      group: 'acciones',
      title: tx('Reanudar cronómetro'),
      detail: taskTitle(tracker.pausedTaskId),
      keywords: 'timer resume continuar',
      icon: 'play',
      run: act(() => tracker.resume(), tx('Cronómetro reanudado.')),
    });
  items.push({
    id: 'nuevo-parte',
    group: 'acciones',
    title: tx('Nuevo parte de horas'),
    keywords: 'crear añadir registro time entry',
    icon: 'plus',
    run: () =>
      navigate(paths.entries, { state: { nuevoParte: true } satisfies PaletteNavigationState }),
  });
  if (data.projects.some((project) => !project.archivado_en && !project.eliminado_en))
    items.push({
      id: 'nueva-tarea',
      group: 'acciones',
      title: tx('Nueva tarea'),
      keywords: 'crear añadir task',
      icon: 'plus',
      run: () =>
        navigate(paths.tasks, { state: { nuevaTarea: true } satisfies PaletteNavigationState }),
    });
  if (tutorial)
    items.push({
      id: 'ver-tutorial',
      group: 'acciones',
      title: tx('Ver el tutorial'),
      keywords: 'ayuda guía recorrido tour help bienvenida',
      icon: 'info',
      searchOnly: true,
      run: tutorial.open,
    });
  if (onSignOut)
    items.push({
      id: 'cerrar-sesion',
      group: 'acciones',
      title: tx('Cerrar sesión'),
      keywords: 'salir logout',
      icon: 'logout',
      searchOnly: true,
      run: onSignOut,
    });

  // -------------------------------------------------------------- navigation
  for (const entry of navigationItems) {
    const tabs = entry.tabs ?? [];
    if (!tabs.length)
      items.push({
        id: `ir:${entry.to}`,
        group: 'navegacion',
        title: tx(entry.label),
        keywords: entry.label,
        icon: entry.icon,
        run: () => navigate(entry.to),
      });
    for (const tab of tabs)
      items.push({
        id: `ir:${tab.to}`,
        group: 'navegacion',
        title: tab.label === entry.label ? tx(tab.label) : `${tx(entry.label)} › ${tx(tab.label)}`,
        keywords: `${entry.label} ${tab.label}`,
        icon: entry.icon,
        run: () => navigate(tab.to),
      });
  }

  // ------------------------------------------------------------------- tasks
  for (const task of tasks) {
    const detail = describe(task);
    items.push({
      id: `tarea:${task.id}`,
      group: 'tareas',
      title: task.titulo,
      badge: taskAliasOf(task) ?? undefined,
      detail,
      keywords: task.odoo_id ?? undefined,
      icon: 'tasks',
      run: () =>
        navigate(paths.tasks, { state: { abrirTarea: task.id } satisfies PaletteNavigationState }),
    });
  }
  if (trackerFree && !tracker.active)
    for (const task of tasks) {
      const alias = taskAliasOf(task);
      const label = formatTaskName(task);
      items.push({
        id: `iniciar:${task.id}`,
        group: 'tareas',
        title: tx('Iniciar cronómetro en «{{0}}»', { 0: task.titulo }),
        badge: alias ?? undefined,
        detail: describe(task),
        keywords: `${task.odoo_id ?? ''} ${alias ?? ''} timer start empezar`,
        icon: 'play',
        searchOnly: true,
        run: act(() => tracker.start(task.id), tx('Cronómetro iniciado en «{{0}}».', { 0: label })),
      });
    }

  // ---------------------------------------------------------------- settings
  items.push({
    id: 'ajustes',
    group: 'ajustes',
    title: tx(settingsItem.label),
    keywords: settingsItem.label,
    icon: settingsItem.icon,
    run: () => navigate(paths.settings),
  });
  for (const section of SETTINGS_SECTIONS)
    items.push({
      id: `ajustes:${section.id}`,
      group: 'ajustes',
      title: `${tx(settingsItem.label)} › ${tx(section.label)}`,
      keywords: `${settingsItem.label} ${section.label} ${section.id}`,
      icon: section.icon,
      searchOnly: true,
      run: () => navigate(`${paths.settings}#${section.id}`),
    });

  return items;
}
