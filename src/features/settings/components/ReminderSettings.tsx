import { useState } from 'react';
import type { ReminderSettings as Settings } from '../../../domain/reminders';
import { Panel, Notice } from '../../../shared/ui/Panel';
import { Button } from '../../../shared/ui/Button';
import { InputField, SelectField } from '../../../shared/ui/FormField';
import { useReminders } from '../../reminders/useReminders';

const weekdayNames = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

function NumberInput({
  label,
  value,
  min,
  max,
  step = 1,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <InputField
      label={label}
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const next = Number(event.target.value);
        if (Number.isFinite(next) && next >= min && next <= max) onChange(next);
      }}
    />
  );
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="checkbox-row">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

export function ReminderSettings({
  value,
  onChange,
  disabled,
}: {
  value: Settings;
  onChange: (next: Settings) => void;
  disabled: boolean;
}) {
  const { emitter } = useReminders();
  const [permission, setPermission] = useState(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const off = disabled || !value.activos;
  const set = <K extends keyof Settings>(key: K, part: Partial<Settings[K]>) =>
    onChange({ ...value, [key]: { ...(value[key] as object), ...part } });

  return (
    <Panel title="Recordatorios" icon="bell">
      <p className="muted section-intro">
        Avisos para no olvidar fichar la salida, imputar el día o enviar la semana. No se avisa en
        festivos, vacaciones ni días sin jornada.
      </p>
      <Toggle
        label="Activar recordatorios"
        checked={value.activos}
        disabled={disabled}
        onChange={(activos) => onChange({ ...value, activos })}
      />

      <fieldset className="reminder-settings" disabled={off}>
        <legend>Fichar la salida</legend>
        <Toggle
          label="Avisar si la jornada sigue abierta"
          checked={value.salida.activo}
          disabled={off}
          onChange={(activo) => set('salida', { activo })}
        />
        <div className="form-grid">
          <NumberInput
            label="Tras (horas fichadas)"
            value={value.salida.horasMaximas}
            min={1}
            max={24}
            step={0.5}
            disabled={off || !value.salida.activo}
            onChange={(horasMaximas) => set('salida', { horasMaximas })}
          />
          <NumberInput
            label="O al pasar el objetivo del día en (min)"
            value={value.salida.margenMinutos}
            min={0}
            max={240}
            disabled={off || !value.salida.activo}
            onChange={(margenMinutos) => set('salida', { margenMinutos })}
          />
        </div>
      </fieldset>

      <fieldset className="reminder-settings" disabled={off}>
        <legend>Tiempo sin imputar</legend>
        <Toggle
          label="Avisar si falta tiempo por registrar en partes"
          checked={value.sinImputar.activo}
          disabled={off}
          onChange={(activo) => set('sinImputar', { activo })}
        />
        <div className="form-grid">
          <InputField
            label="A partir de las"
            type="time"
            value={value.sinImputar.hora}
            disabled={off || !value.sinImputar.activo}
            onChange={(event) =>
              event.target.value && set('sinImputar', { hora: event.target.value })
            }
          />
          <NumberInput
            label="Si faltan más de (min)"
            value={value.sinImputar.umbralMinutos}
            min={0}
            max={480}
            disabled={off || !value.sinImputar.activo}
            onChange={(umbralMinutos) => set('sinImputar', { umbralMinutos })}
          />
        </div>
      </fieldset>

      <fieldset className="reminder-settings" disabled={off}>
        <legend>Semana sin enviar a Odoo</legend>
        <Toggle
          label="Avisar si quedan partes de la semana sin enviar"
          checked={value.semana.activo}
          disabled={off}
          onChange={(activo) => set('semana', { activo })}
        />
        <div className="form-grid">
          <SelectField
            label="El"
            value={String(value.semana.dia)}
            disabled={off || !value.semana.activo}
            onChange={(event) => set('semana', { dia: Number(event.target.value) })}
          >
            {weekdayNames.map((name, index) => (
              <option key={name} value={index + 1}>
                {name}
              </option>
            ))}
          </SelectField>
          <InputField
            label="A partir de las"
            type="time"
            value={value.semana.hora}
            disabled={off || !value.semana.activo}
            onChange={(event) => event.target.value && set('semana', { hora: event.target.value })}
          />
        </div>
      </fieldset>

      <fieldset className="reminder-settings" disabled={off}>
        <legend>Cronómetro olvidado</legend>
        <Toggle
          label="Avisar si el cronómetro lleva mucho en marcha"
          checked={value.cronometro.activo}
          disabled={off}
          onChange={(activo) => set('cronometro', { activo })}
        />
        <NumberInput
          label="Tras (horas)"
          value={value.cronometro.horas}
          min={1}
          max={24}
          step={0.5}
          disabled={off || !value.cronometro.activo}
          onChange={(horas) => set('cronometro', { horas })}
        />
      </fieldset>

      {emitter === 'extension' ? (
        <Notice title="Notificaciones" icon="check">
          La extensión de Chambapp muestra los avisos como notificaciones del sistema, aunque no
          tengas Chambapp abierta.
        </Notice>
      ) : permission === 'granted' ? (
        <Notice title="Notificaciones" icon="check">
          Este navegador mostrará los avisos mientras tengas Chambapp abierta. Con la extensión
          llegan aunque la cierres.
        </Notice>
      ) : permission === 'unsupported' ? (
        <Notice title="Notificaciones">
          Este navegador no admite notificaciones: los avisos se verán solo en «Hoy».
        </Notice>
      ) : (
        <Notice title="Notificaciones">
          <p>
            Sin permiso, los avisos se ven solo en «Hoy».
            {permission === 'denied'
              ? ' Las has bloqueado: actívalas en los ajustes del sitio del navegador.'
              : ''}
          </p>
          {permission === 'default' ? (
            <Button
              icon="bell"
              onClick={() => {
                void Notification.requestPermission().then(setPermission);
              }}
            >
              Permitir notificaciones
            </Button>
          ) : null}
        </Notice>
      )}
    </Panel>
  );
}
