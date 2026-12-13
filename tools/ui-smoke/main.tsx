import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '../../src/features/auth/AuthContext';
import { WorkspaceContext } from '../../src/features/workspace/useWorkspace';
import { TrackerContext } from '../../src/features/tracker/useTracker';
import { AttendanceContext } from '../../src/features/attendance/useAttendance';
import { ExtensionContext, useExtension } from '../../src/features/extension/useExtension';
import type { OdooRequest, QueueSummaryItem } from '../../src/features/extension/protocol';
import { FeedbackProvider } from '../../src/shared/feedback/FeedbackProvider';
import { WorkspaceLayout } from '../../src/app/layouts/WorkspaceLayout';
import { navigationRedirects } from '../../src/app/navigation';
import { NavigationRedirect } from '../../src/app/NavigationRedirect';
import { paths } from '../../src/app/paths';
import EntriesPage from '../../src/features/time-entries/EntriesPage';
import DashboardPage from '../../src/features/dashboard/DashboardPage';
import {
  data as current,
  executeCommand,
  operations,
  uid,
  now,
  bumpProfileElsewhere,
} from './repository';
import { promoteOnStart } from '../../src/features/tasks/taskStatus';
import '@fontsource/geist/latin-400.css';
import '@fontsource/geist/latin-500.css';
import '@fontsource/geist/latin-600.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '../../src/styles/tokens.css';
import '../../src/styles/global.css';
import '../../src/styles/components.css';

const PercentagesPage = lazy(() => import('../../src/features/calculators/PercentagesPage'));
const TimeCalculatorPage = lazy(() => import('../../src/features/calculators/TimeCalculatorPage'));
const FakeDataPage = lazy(() => import('../../src/features/fake-data/FakeDataPage'));
const DeveloperPage = lazy(() => import('../../src/features/developer/DeveloperPage'));
const NotesPage = lazy(() => import('../../src/features/notes/NotesPage'));
const CalendarPage = lazy(() => import('../../src/features/calendar/CalendarPage'));
const TasksPage = lazy(() => import('../../src/features/tasks/TasksPage'));
const ProjectsPage = lazy(() => import('../../src/features/projects/ProjectsPage'));
const SettingsPage = lazy(() => import('../../src/features/settings/SettingsPage'));
const AttendancePage = lazy(() => import('../../src/features/attendance/AttendancePage'));
const WeekOverviewPage = lazy(() => import('../../src/features/week/WeekOverviewPage'));
/**
 * `?ext=hera`: a connected extension with Hera change requests for the fixture
 * attendance day (2026-10-02): one granted and one pending.
 */
const extensionStatus = (() => {
  if (new URLSearchParams(window.location.search).get('ext') !== 'hera') return null;
  const items = [
    {
      date: '2026-10-02',
      original: { kind: 'salida' as const, time: '15:57' },
      operation: 'Actualizar',
      change: { kind: 'salida' as const, time: '14:20' },
      reason: 'Olvido de fichaje',
      status: 'concedida' as const,
      statusText: 'Solicitud Concedida',
    },
    {
      date: '2026-10-02',
      original: null,
      operation: 'Añadir',
      change: { kind: 'salida' as const, time: '17:30' },
      reason: 'Se me olvidó fichar la salida',
      status: 'pendiente' as const,
      statusText: 'Solicitud Pendiente',
    },
  ];
  return { connected: true, available: true, heraRequests: { readAt: Date.now(), items } };
})();

function AttendanceWithExtension() {
  const base = useExtension();
  if (!extensionStatus) return <AttendancePage />;
  return (
    <ExtensionContext.Provider value={{ ...base, ...extensionStatus }}>
      <AttendancePage />
    </ExtensionContext.Provider>
  );
}
/**
 * `?ext=odoo`: a connected extension for https://example.com whose queue takes each
 * request through pending → processing → success (one at a time, 1.5 s each).
 * `?ext=odoo&rechazar=1` rejects every second request. Sent requests: window.__sent.
 */
function WeekWithExtension() {
  const base = useExtension();
  const params = new URLSearchParams(window.location.search);
  const [queue, setQueue] = useState<QueueSummaryItem[]>([]);
  useEffect(() => {
    const timer = setInterval(() => {
      setQueue((items) => {
        const index = items.findIndex(
          (item) => item.status === 'pending' || item.status === 'processing',
        );
        if (index < 0) return items;
        const next = [...items];
        next[index] = {
          ...next[index]!,
          status: next[index]!.status === 'pending' ? 'processing' : 'success',
        };
        return next;
      });
    }, 1500);
    return () => clearInterval(timer);
  }, []);
  if (params.get('ext') !== 'odoo') {
    return (
      <ExtensionContext.Provider value={{ ...base, ...extensionStatus }}>
        <WeekOverviewPage />
      </ExtensionContext.Provider>
    );
  }
  const sent = ((window as unknown as { __sent?: OdooRequest[] }).__sent ??= []);
  const status = {
    ...base,
    available: true,
    connected: true,
    version: '0.8.0',
    odooOrigin: 'https://example.com',
    queue,
    send: async (request: OdooRequest) => {
      sent.push(request);
      if (params.get('rechazar') && sent.length % 2 === 0)
        return { ok: false, error: 'Rechazado por la prueba.' };
      setQueue((items) => [
        ...items,
        {
          requestId: request.requestId,
          taskId: request.taskId,
          entryIds: request.partes.map((part) => part.id),
          status: 'pending',
          error: '',
        },
      ]);
      return { ok: true, error: '' };
    },
  };
  return (
    <ExtensionContext.Provider value={status}>
      <WeekOverviewPage />
    </ExtensionContext.Provider>
  );
}
const noop = async () => {};
/**
 * `?local=abierto|bloqueado|sin-datos|error`: data kept in this browser (Plan 11). With
 * "abierto" the first project and its tasks and entries are shown as local.
 */
function withLocal(base: typeof current): typeof current {
  const state = new URLSearchParams(window.location.search).get('local');
  if (!state) return base;
  const localProject = state === 'abierto' ? base.projects[0]?.id : undefined;
  const localTasks = new Set(
    base.tasks.filter((task) => task.proyecto_id === localProject).map((task) => task.id),
  );
  return {
    ...base,
    profile: {
      ...base.profile,
      preferencias: { ...base.profile.preferencias, almacenamiento: 'local' },
    },
    projects: base.projects.map((row) => ({
      ...row,
      origen: row.id === localProject ? ('local' as const) : ('nube' as const),
    })),
    tasks: base.tasks.map((row) => ({
      ...row,
      origen: localTasks.has(row.id) ? ('local' as const) : ('nube' as const),
    })),
    local: {
      estado: state as 'abierto',
      proyectos: localProject ? 1 : 0,
      tareas: localTasks.size,
      partes: 12,
      actualizadoEn: now,
      ultimaCopiaEn: null,
      cambiosDesdeCopia: true,
      persistente: false,
      traspasosPendientes: 0,
    },
  };
}
const client = new QueryClient();
function Smoke() {
  const [data, setData] = useState(() => withLocal(current));
  // Stateful, recording mocks so header popups can be verified (`?fail=attendance` rejects).
  const [activeAttendance, setActiveAttendance] = useState(
    () => current.fichajes.find((attendance) => !attendance.fin_en) ?? null,
  );
  // Like the real provider, an attendance call is `pending` while its request is in flight.
  const [attendancePending, setAttendancePending] = useState(false);
  async function inFlight(work: () => void) {
    setAttendancePending(true);
    await new Promise((resolve) => setTimeout(resolve, 150));
    setAttendancePending(false);
    if (failAttendance) throw new Error('Fallo de prueba al fichar.');
    work();
  }
  const [activeTimer, setActiveTimer] = useState<(typeof current.entries)[number] | null>(null);
  const [, setTick] = useState(0);
  const failAttendance = new URLSearchParams(window.location.search).get('fail') === 'attendance';
  function record(action: string, payload: Record<string, string | null>) {
    operations.push({ action, payload });
    setTick((value) => value + 1);
  }
  const tracker = {
    start: async (taskId: string, startAt?: string) => {
      record('tracker.start', { taskId, startAt: startAt === undefined ? '(ahora)' : startAt });
      setActiveTimer({
        ...current.entries[0]!,
        id: 'timer',
        tarea_id: taskId,
        inicio_en: startAt ?? now,
        fin_en: null,
      });
      // Same rule as TrackerProvider: a pending task goes «En curso».
      const promotion = promoteOnStart(current.tasks.find((task) => task.id === taskId));
      if (promotion) await executeCommand('editar_tarea', promotion);
    },
    stop: async () => {
      record('tracker.stop', {});
      setActiveTimer(null);
    },
  };
  const attendanceMock = {
    start: () =>
      inFlight(() => {
        record('attendance.start', {});
        setActiveAttendance({ ...current.fichajes[0]!, id: 'quick', inicio_en: now, fin_en: null });
      }),
    stop: () =>
      inFlight(() => {
        record('attendance.stop', {});
        setActiveAttendance(null);
      }),
    perform: async (operation: { action: string; payload: Record<string, unknown> }) => {
      record(operation.action, { payload: JSON.stringify(operation.payload) });
    },
  };
  const attendanceElapsedSeconds = activeAttendance
    ? (Date.parse(now) - Date.parse(activeAttendance.inicio_en)) / 1000
    : 0;
  useEffect(() => {
    const refresh = () => setData(withLocal(current));
    window.addEventListener('chambapp-smoke-workspace', refresh);
    // `?bump=perfil`: another session changes the profile shortly after loading.
    if (new URLSearchParams(window.location.search).get('bump') === 'perfil') {
      const waitForEditor = setInterval(() => {
        if (!document.querySelector('.settings-nav')) return;
        clearInterval(waitForEditor);
        setTimeout(bumpProfileElsewhere, 300);
      }, 100);
    }
    return () => window.removeEventListener('chambapp-smoke-workspace', refresh);
  }, []);
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider
        value={{
          user: { id: uid } as never,
          session: null,
          loading: false,
          error: null,
          isPasswordRecovery: false,
          completePasswordRecovery: () => {},
        }}
      >
        <WorkspaceContext.Provider value={{ data, isLoading: false, error: null, reload: noop }}>
          <TrackerContext.Provider
            value={{
              active: activeTimer,
              elapsedSeconds: 0,
              busy: false,
              pending: false,
              error: null,
              pausedTaskId: null,
              interruptedTaskId: null,
              start: tracker.start,
              stop: tracker.stop,
              pause: noop,
              resume: noop,
              interrupt: noop,
              returnFromInterruption: noop,
              retryPending: noop,
            }}
          >
            <AttendanceContext.Provider
              value={{
                active: activeAttendance,
                now,
                elapsedSeconds: attendanceElapsedSeconds,
                busy: attendancePending,
                pending: attendancePending,
                error: null,
                operation: null,
                perform: attendanceMock.perform as never,
                start: attendanceMock.start,
                stop: attendanceMock.stop,
                retry: noop,
              }}
            >
              <FeedbackProvider>
                <MemoryRouter
                  initialEntries={[
                    window.location.pathname === '/'
                      ? '/partes-de-horas'
                      : `${window.location.pathname}${window.location.search}${window.location.hash}`,
                  ]}
                >
                  <Suspense fallback={<p>Cargando vista de prueba…</p>}>
                    <Routes>
                      <Route element={<WorkspaceLayout />}>
                        {navigationRedirects.map(({ from, to }) => (
                          <Route key={from} path={from} element={<NavigationRedirect to={to} />} />
                        ))}
                        <Route path={paths.weekOverview} element={<WeekWithExtension />} />
                        <Route path="/partes-de-horas" element={<EntriesPage />} />
                        <Route path="/resumen" element={<DashboardPage />} />
                        <Route path="/porcentajes" element={<PercentagesPage />} />
                        <Route path="/calculadora-de-horas" element={<TimeCalculatorPage />} />
                        <Route path="/datos-ficticios" element={<FakeDataPage />} />
                        <Route path="/utilidades-desarrollo" element={<DeveloperPage />} />
                        <Route path="/notas" element={<NotesPage />} />
                        <Route path="/proyectos" element={<ProjectsPage />} />
                        <Route path="/ajustes" element={<SettingsPage />} />
                        <Route path="/tareas" element={<TasksPage />} />
                        <Route path="/calendario" element={<CalendarPage />} />
                        <Route path="/fichajes" element={<AttendanceWithExtension />} />
                      </Route>
                    </Routes>
                  </Suspense>
                </MemoryRouter>
                {/* Fixed overlay: keeps diagnostics out of the document flow (scroll checks). */}
                <details
                  style={{
                    position: 'fixed',
                    right: 8,
                    bottom: 8,
                    zIndex: 100,
                    maxHeight: '40vh',
                    overflow: 'auto',
                    background: '#000c',
                    fontSize: 11,
                  }}
                >
                  <summary>Operaciones de prueba</summary>
                  <pre>{JSON.stringify(operations, null, 2)}</pre>
                </details>
              </FeedbackProvider>
            </AttendanceContext.Provider>
          </TrackerContext.Provider>
        </WorkspaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById('root')!).render(<Smoke />);
