import { useState } from 'react';
import type { FormEvent } from 'react';
import { DateTime } from 'luxon';
import { useLocation, useNavigate } from 'react-router-dom';
import { formatDuration } from '../../domain/time';
import { validHolidayPreference } from '../../domain/holidayPreference';
import { validImputationThresholds } from '../../domain/imputationThresholds';
import { Icon } from '../../shared/ui/Icon';
import type { IconName } from '../../shared/ui/Icon';
import { PageHeader } from '../../shared/ui/PageHeader';
import { Button } from '../../shared/ui/Button';
import { Panel, Notice } from '../../shared/ui/Panel';
import { InputField } from '../../shared/ui/FormField';
import { useWorkspace } from '../workspace/useWorkspace';
import { useCommand } from '../workspace/useCommand';
import { WorkdaySettings } from './components/WorkdaySettings';
import { RoundingSettings } from './components/RoundingSettings';
import { ReminderSettings } from './components/ReminderSettings';
import { RegionalSettings } from './components/RegionalSettings';
import { SecuritySettings } from './components/SecuritySettings';
import { VaultSettings } from './components/VaultSettings';
import { ExtensionSettings } from './components/ExtensionSettings';
import { CopilotSettings } from './components/CopilotSettings';
import { StorageSettings } from './components/StorageSettings';
import { ServerBackupSettings } from './components/ServerBackupSettings';
import { isLocalEdition } from '../../lib/edition';
import { APP_VERSION } from '../../lib/appVersion';
import { useExtension } from '../extension/useExtension';
import '../vault/vault.css';
import {
  initialSchedule,
  minimumScheduleMonday,
  parseAllowance,
  profileDraft,
} from './settingsDraft';
import type { Profile, WorkspaceData } from '../../domain/models';

type SectionId =
  | 'perfil'
  | 'jornada'
  | 'redondeo'
  | 'recordatorios'
  | 'datos'
  | 'extension'
  | 'copilot'
  | 'seguridad';
const SECTION_IDS: readonly SectionId[] = [
  'perfil',
  'jornada',
  'redondeo',
  'recordatorios',
  'datos',
  'extension',
  'copilot',
  'seguridad',
];

/**
 * `#regional` (old link) is an alias of Perfil; unknown or empty hashes open Perfil, and so
 * does `#copilot` outside the local edition.
 */
function sectionFromHash(hash: string): SectionId {
  const id = hash.replace(/^#/, '');
  if (id === 'regional') return 'perfil';
  if (id === 'copilot' && !isLocalEdition) return 'perfil';
  return (SECTION_IDS as readonly string[]).includes(id) ? (id as SectionId) : 'perfil';
}

function SettingsEditor({ data }: { data: WorkspaceData }) {
  const { run } = useCommand();
  const [profile, setProfile] = useState(() => profileDraft(data));
  const [baseline, setBaseline] = useState(() => profileDraft(data));
  const [version, setVersion] = useState(data.profile.version);
  const [schedule, setSchedule] = useState(() => initialSchedule(data));
  const [scheduleDirty, setScheduleDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const profileDirty = JSON.stringify(profile) !== JSON.stringify(baseline);
  const thresholdsDirty =
    JSON.stringify(profile.imputationThresholds) !==
      JSON.stringify(baseline.imputationThresholds) ||
    profile.personalAllowance !== baseline.personalAllowance;
  const dirty = profileDirty || scheduleDirty;
  const changedElsewhere = data.profile.version !== version;
  const minimumDate = minimumScheduleMonday(data);
  const { hash } = useLocation();
  const extension = useExtension();
  const navigate = useNavigate();
  const active = sectionFromHash(hash);
  const roundingDirty = profile.intervaloRedondeo !== baseline.intervaloRedondeo;
  const remindersDirty = JSON.stringify(profile.reminders) !== JSON.stringify(baseline.reminders);
  const profileFieldsDirty =
    profile.nombre !== baseline.nombre ||
    profile.workspace !== baseline.workspace ||
    profile.especialidad !== baseline.especialidad ||
    profile.zonaHoraria !== baseline.zonaHoraria ||
    profile.holidays.pais !== baseline.holidays.pais ||
    profile.holidays.region !== baseline.holidays.region;
  const storageDirty =
    profile.almacenamiento !== baseline.almacenamiento ||
    profile.avisoCopiaDias !== baseline.avisoCopiaDias;
  const weeklyMinutesDraft = schedule.minutes.reduce((sum, value) => sum + value, 0);
  const sections: {
    id: SectionId;
    label: string;
    icon: IconName;
    summary: string;
    dirty: boolean;
  }[] = [
    {
      id: 'perfil',
      label: 'Perfil y zona horaria',
      icon: 'user',
      summary: `${profile.nombre.trim() || 'Sin nombre'} · ${profile.zonaHoraria.replaceAll('_', ' ')}`,
      dirty: profileFieldsDirty,
    },
    {
      id: 'jornada',
      label: 'Jornada semanal',
      icon: 'calendar',
      summary: `${formatDuration(weeklyMinutesDraft * 60)} por semana`,
      dirty: scheduleDirty || thresholdsDirty,
    },
    {
      id: 'redondeo',
      label: 'Redondeo',
      icon: 'timer',
      summary:
        profile.intervaloRedondeo === 0
          ? 'Tiempo exacto'
          : `Bloques de ${profile.intervaloRedondeo} min`,
      dirty: roundingDirty,
    },
    {
      id: 'recordatorios',
      label: 'Recordatorios',
      icon: 'bell',
      summary: profile.reminders.activos ? 'Avisos activados' : 'Desactivados',
      dirty: remindersDirty,
    },
    {
      id: 'datos',
      label: 'Datos',
      icon: 'hardDrive',
      summary: isLocalEdition
        ? 'Copias de seguridad'
        : profile.almacenamiento === 'local'
          ? 'Proyectos nuevos en este navegador'
          : 'Proyectos nuevos en la nube',
      dirty: storageDirty,
    },
    {
      id: 'extension',
      label: 'Extensión',
      icon: 'zap',
      summary: extension.available ? `Instalada · v${extension.version}` : 'No instalada',
      dirty: false,
    },
    ...(isLocalEdition
      ? [
          {
            id: 'copilot' as const,
            label: 'Copilot',
            icon: 'code' as const,
            summary: 'Servidor MCP para asistentes',
            dirty: false,
          },
        ]
      : []),
    {
      id: 'seguridad',
      label: 'Seguridad',
      icon: 'lock',
      summary: isLocalEdition ? 'Clave maestra' : 'Contraseña y sesión',
      dirty: false,
    },
  ];
  const dirtyLabels = sections.filter((section) => section.dirty).map((section) => section.label);

  function reset() {
    const current = profileDraft(data);
    setProfile(current);
    setBaseline(current);
    setVersion(data.profile.version);
    setSchedule(initialSchedule(data));
    setScheduleDirty(false);
    setError(null);
    setMessage('Se han cargado los valores guardados. Los cambios pendientes se han descartado.');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !dirty) return;
    setError(null);
    setMessage(null);
    if (!validImputationThresholds(profile.imputationThresholds)) {
      setError('Los umbrales deben cumplir 0 < ámbar < verde ≤ máximo ≤ 200.');
      return;
    }
    if (!profile.nombre.trim() || !profile.workspace.trim()) {
      setError('Completa tu nombre y el nombre del Workspace.');
      return;
    }
    const allowance = parseAllowance(profile.personalAllowance);
    if (allowance === undefined) {
      setError('Indica la bolsa de asuntos propios en horas (por ejemplo 20 o 22:30).');
      return;
    }
    const holidays = profile.holidays.pais || profile.holidays.region ? profile.holidays : null;
    if (holidays && !validHolidayPreference(holidays)) {
      setError('Introduce un código de país de dos letras. La región es opcional.');
      return;
    }

    const weeklyMinutes = schedule.minutes.reduce((sum, value) => sum + value, 0);
    const existing = data.configurations.find(
      (configuration) => configuration.vigente_desde === schedule.effectiveDate,
    );
    const sameSchedule =
      !!existing &&
      existing.minutos_semanales === weeklyMinutes &&
      schedule.minutes.every(
        (minutes, index) =>
          minutes ===
          (data.days.find(
            (day) => day.configuracion_id === existing.id && day.dia_semana === index + 1,
          )?.minutos_objetivo ?? 0),
      );
    if (scheduleDirty) {
      const date = DateTime.fromISO(schedule.effectiveDate, { zone: 'UTC' });
      if (!date.isValid || date.weekday !== 1) {
        setError('La jornada debe entrar en vigor un lunes.');
        return;
      }
      if (!sameSchedule && schedule.effectiveDate < minimumDate) {
        setError('La semana actual ya tiene una jornada configurada. Selecciona un lunes futuro.');
        return;
      }
      if (
        schedule.minutes.length !== 7 ||
        schedule.minutes.some(
          (minutes) => !Number.isInteger(minutes) || minutes < 0 || minutes > 1440,
        ) ||
        weeklyMinutes < 1
      ) {
        setError('Define al menos un día laborable. Cada día puede tener entre 0 y 24 horas.');
        return;
      }
      if (existing && !sameSchedule) {
        setError(
          'Ese lunes ya tiene una configuración. Elige otra fecha para conservar el reparto guardado.',
        );
        return;
      }
    }

    let savedProfile = false;
    setSaving(true);
    try {
      if (profileDirty) {
        const result = await run<Profile>('editar_perfil', {
          version,
          nombre: profile.nombre.trim(),
          zona_horaria: profile.zonaHoraria,
          intervalo_redondeo_minutos: profile.intervaloRedondeo,
          preferencias: {
            ...data.profile.preferencias,
            workspace: profile.workspace.trim(),
            especialidad: profile.especialidad.trim(),
            almacenamiento: profile.almacenamiento,
            aviso_copia_dias: profile.avisoCopiaDias,
            umbrales_imputacion: profile.imputationThresholds,
            festivos: holidays,
            asuntos_propios_minutos_anuales: allowance,
            recordatorios: profile.reminders,
          },
        });
        const saved = {
          ...profile,
          nombre: profile.nombre.trim(),
          workspace: profile.workspace.trim(),
          especialidad: profile.especialidad.trim(),
        };
        setProfile(saved);
        setBaseline(saved);
        setVersion(result.version);
        savedProfile = true;
      }
      if (scheduleDirty && !sameSchedule) {
        const days = schedule.minutes.flatMap((minutes, index) => (minutes > 0 ? [index + 1] : []));
        const allocation = Object.fromEntries(
          days.map((day) => [String(day), schedule.minutes[day - 1]!]),
        );
        await run('crear_configuracion_semanal', {
          minutos_semanales: weeklyMinutes,
          vigente_desde: schedule.effectiveDate,
          dias: days,
          reparto: allocation,
        });
      }
      setScheduleDirty(false);
      setMessage(
        scheduleDirty
          ? `Ajustes guardados. El reparto semanal entrará en vigor el ${schedule.effectiveDate}.`
          : 'Perfil y preferencias guardados.',
      );
    } catch (cause) {
      const details =
        cause instanceof Error ? cause.message : 'No se pudo guardar. Inténtalo de nuevo.';
      setError(
        savedProfile
          ? `El perfil se ha guardado, pero la jornada sigue pendiente: ${details}`
          : details,
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="page-stack settings-page"
      // Hidden sections stay mounted: submit() validates every field and shows the error.
      noValidate
      onSubmit={submit}
      aria-busy={saving}
    >
      <PageHeader
        eyebrow={`Sistema & cuenta · Chambapp ${APP_VERSION}`}
        title="Ajustes"
        description="Elige una sección para ver y cambiar sus preferencias."
      />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Secciones de ajustes">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="settings-nav__item"
              aria-current={active === section.id ? 'page' : undefined}
              onClick={(event) => {
                event.preventDefault();
                navigate({ hash: section.id }, { replace: true });
              }}
            >
              <Icon name={section.icon} size={18} />
              <span className="settings-nav__text">
                <strong>
                  {section.label}
                  {section.dirty ? (
                    <span className="settings-nav__dot" title="Cambios sin guardar">
                      <span className="sr-only"> (cambios sin guardar)</span>
                    </span>
                  ) : null}
                </strong>
                <span className="dim">{section.summary}</span>
              </span>
            </a>
          ))}
        </nav>
        <div className="settings-content">
          {changedElsewhere ? (
            <Notice title="El perfil ha cambiado en otra sesión">
              Carga los valores actuales antes de guardar para revisar esos cambios.
            </Notice>
          ) : null}
          {error ? (
            <div role="alert">
              <Notice title="No se han guardado todos los cambios">{error}</Notice>
            </div>
          ) : null}
          {message ? (
            <div role="status">
              <Notice title="Configuración" icon="check">
                {message}
              </Notice>
            </div>
          ) : null}
          {/* Every section stays mounted (drafts and pending requests survive);
              only the chosen one is visible. */}
          <div hidden={active !== 'jornada'}>
            <WorkdaySettings
              value={schedule}
              thresholds={profile.imputationThresholds}
              onThresholdsChange={(imputationThresholds) => {
                setProfile((current) => ({ ...current, imputationThresholds }));
                setMessage(null);
              }}
              onChange={(next) => {
                setSchedule(next);
                setScheduleDirty(true);
                setMessage(null);
              }}
              minimumDate={minimumDate}
              dirty={scheduleDirty || thresholdsDirty}
              disabled={saving}
              data={data}
            />
            <Panel title="Asuntos propios" icon="clock" className="settings-personal-hours">
              <p className="muted section-intro">
                Horas al año para asuntos personales. Tú eliges cuándo aplicarlas desde Calendario:
                se restan del objetivo de ese día y de la semana.
              </p>
              <InputField
                label="Bolsa anual (horas)"
                inputMode="decimal"
                placeholder="20:00"
                hint="Vacío si no tienes una bolsa fija. Formato h:mm o decimal."
                value={profile.personalAllowance}
                disabled={saving}
                onChange={(event) => {
                  const personalAllowance = event.target.value;
                  setProfile((current) => ({ ...current, personalAllowance }));
                  setMessage(null);
                }}
              />
            </Panel>
          </div>
          <div hidden={active !== 'redondeo'}>
            <RoundingSettings
              interval={profile.intervaloRedondeo}
              onChange={(intervaloRedondeo) => {
                setProfile((current) => ({ ...current, intervaloRedondeo }));
                setMessage(null);
              }}
              disabled={saving}
            />
          </div>
          <div hidden={active !== 'recordatorios'}>
            <ReminderSettings
              value={profile.reminders}
              onChange={(reminders) => {
                setProfile((current) => ({ ...current, reminders }));
                setMessage(null);
              }}
              disabled={saving}
            />
          </div>
          <div hidden={active !== 'perfil'}>
            <RegionalSettings
              active={active === 'perfil'}
              value={profile}
              onChange={(next) => {
                setProfile(next);
                setMessage(null);
              }}
              disabled={saving}
            />
          </div>
          <div hidden={active !== 'datos'}>
            {isLocalEdition ? (
              <ServerBackupSettings data={data} />
            ) : (
              <StorageSettings
                value={{
                  almacenamiento: profile.almacenamiento,
                  avisoCopiaDias: profile.avisoCopiaDias,
                }}
                onChange={(next) => {
                  setProfile((current) => ({ ...current, ...next }));
                  setMessage(null);
                }}
                data={data}
                disabled={saving}
                onLocalSaved={(saved) => {
                  // Saved by the dialog itself: keep the rest of the draft, not this field.
                  setVersion(saved.version);
                  setBaseline((current) => ({ ...current, almacenamiento: 'local' }));
                  setProfile((current) => ({ ...current, almacenamiento: 'local' }));
                }}
              />
            )}
          </div>
          <div hidden={active !== 'extension'}>
            <ExtensionSettings />
          </div>
          {isLocalEdition ? (
            <div hidden={active !== 'copilot'}>
              <CopilotSettings />
            </div>
          ) : null}
          <div hidden={active !== 'seguridad'}>
            {isLocalEdition ? null : <SecuritySettings disabled={saving} />}
            <VaultSettings disabled={saving} />
          </div>
          {dirty || changedElsewhere ? (
            <div className="settings-savebar" role="region" aria-label="Guardar cambios">
              <span>
                {dirty ? (
                  <>
                    <strong>Cambios sin guardar</strong>
                    <span className="dim"> en {dirtyLabels.join(', ')}</span>
                  </>
                ) : (
                  <strong>Hay una versión más reciente de tu perfil</strong>
                )}
              </span>
              <div className="actions">
                <Button
                  icon="left"
                  variant="ghost"
                  disabled={saving || (!dirty && !changedElsewhere)}
                  onClick={reset}
                >
                  {changedElsewhere ? 'Cargar valores actuales' : 'Descartar'}
                </Button>
                <Button type="submit" variant="primary" icon="check" disabled={saving || !dirty}>
                  {saving ? 'Guardando…' : 'Guardar cambios'}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </form>
  );
}

export default function SettingsPage() {
  const { data, isLoading, error, reload } = useWorkspace();
  if (isLoading)
    return (
      <div className="route-loading" role="status">
        Cargando tus preferencias…
      </div>
    );
  if (!data)
    return (
      <Panel title="No se pudo cargar la configuración">
        <p role="alert">{error?.message ?? 'Tus preferencias todavía no están disponibles.'}</p>
        <Button onClick={() => void reload()}>Volver a intentar</Button>
      </Panel>
    );
  return <SettingsEditor key={data.profile.id} data={data} />;
}
