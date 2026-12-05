import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { DateTime } from 'luxon';
import type { WorkspaceData } from '../../../domain/models';
import { Button } from '../../../shared/ui/Button';
import { InputField } from '../../../shared/ui/FormField';
import { Modal } from '../../../shared/ui/Modal';
import { Notice, Panel } from '../../../shared/ui/Panel';

import { MIN_MASTER_PASSWORD_LENGTH } from '../../../lib/crypto/vault';
import { loadCredentials } from '../../../lib/supabase/vault.repository';
import { askPersistence, closeLocalData } from '../../../lib/local/runtime';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useAuth } from '../../auth/useAuth';
import { useVault } from '../../vault/useVault';
import { VaultKeyDialog } from '../../local/VaultKeyDialog';
import { LocalModeDialog } from '../../local/LocalModeDialog';
import type { Profile } from '../../../domain/models';
import {
  clearLocal,
  downloadBackup,
  importBackup,
  inspectBackup,
  retryProjectMoves,
} from '../../local/localData';
import type { InspectedBackup } from '../../local/localData';
import { tx } from '../../../i18n/tx';
import { currentLocale } from '../../../i18n';
import { translateError } from '../../../i18n/errors';

export type StorageDraft = { almacenamiento: 'nube' | 'local'; avisoCopiaDias: number };

const when = (iso: string | null, zone: string) =>
  iso
    ? DateTime.fromISO(iso)
        .setZone(zone)
        .setLocale(currentLocale())
        .toFormat(tx("d LLL yyyy 'a las' HH:mm"))
    : 'nunca';

/** Where projects, tasks and entries are kept, plus backups of the local data. */
export function StorageSettings({
  value,
  onChange,
  data,
  disabled = false,
  onLocalSaved,
}: {
  value: StorageDraft;
  onChange: (next: StorageDraft) => void;
  data: WorkspaceData;
  disabled?: boolean;
  /** The local mode was activated (and saved) from its own dialog. */
  onLocalSaved?: (profile: Profile) => void;
}) {
  const vault = useVault();
  const { user } = useAuth();
  const notify = useFeedback();
  const local = data.local;
  const open = local?.estado === 'abierto' || local?.estado === 'sin-datos';
  const zone = data.profile.zona_horaria;
  const [keyDialog, setKeyDialog] = useState(false);
  const [localDialog, setLocalDialog] = useState(false);
  const [encrypt, setEncrypt] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [inspected, setInspected] = useState<{ file: File; result: InspectedBackup } | null>(null);
  const [filePassword, setFilePassword] = useState('');
  const [clearOpen, setClearOpen] = useState(false);
  const [clearText, setClearText] = useState('');
  const [clearBackup, setClearBackup] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);

  async function task(label: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setError('');
    try {
      await work();
    } catch (cause) {
      setError(translateError(cause));
    } finally {
      setBusy('');
    }
  }

  // Settings is one <form>: Enter in these fields must not save the whole page.
  const onEnter = (action: () => void) => (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return;
    event.preventDefault();
    action();
  };

  function chooseLocal() {
    // Already saved as local: nothing to activate (maybe only switching back from a draft).
    if (open && data.profile.preferencias.almacenamiento === 'local')
      onChange({ ...value, almacenamiento: 'local' });
    else setLocalDialog(true);
  }

  function download() {
    if (encrypt) {
      if ([...password].length < MIN_MASTER_PASSWORD_LENGTH)
        return setError(
          tx('La contraseña de la copia debe tener al menos {{0}} caracteres.', {
            0: MIN_MASTER_PASSWORD_LENGTH,
          }),
        );
      if (password !== confirmation) return setError(tx('Las dos contraseñas no coinciden.'));
    }
    void task('download', async () => {
      await downloadBackup(encrypt ? password : undefined);
      setPassword('');
      setConfirmation('');
      notify(tx('Copia de seguridad descargada.'));
    });
  }

  function inspect(file: File, withPassword?: string) {
    if (!user) return;
    void task('inspect', async () => {
      setInspected({ file, result: await inspectBackup(file, user.id, withPassword) });
    });
  }

  function apply(mode: 'combinar' | 'reemplazar') {
    if (inspected?.result.kind !== 'ok') return;
    const { data: incoming } = inspected.result;
    void task(mode, async () => {
      await importBackup(incoming, mode);
      setInspected(null);
      setFilePassword('');
      notify(
        mode === 'combinar'
          ? tx('Copia combinada con tus datos locales.')
          : tx('Datos locales reemplazados por la copia.'),
      );
    });
  }

  function clear() {
    if (clearText !== 'BORRAR' || !user) return;
    void task('clear', async () => {
      const credentials = vault.status === 'unlocked' ? await loadCredentials(user.id) : [];
      await clearLocal(user.id, credentials, clearBackup);
      setClearOpen(false);
      setClearText('');
      notify(tx('Datos locales borrados de este navegador.'));
    });
  }

  const preview = inspected?.result.kind === 'ok' ? inspected.result.preview : null;

  return (
    <div className="page-stack">
      <Panel title={tx('Dónde se guardan tus datos')} icon="hardDrive">
        <p className="muted">
          {tx(
            'Proyectos, tareas y partes de horas pueden guardarse en este navegador en lugar de en la nube. El resto (perfil, jornada, fichajes, festivos, notas y contraseñas) sigue en la nube. Los dos se ven siempre juntos: esta opción decide dónde se crean los proyectos nuevos; sus tareas y partes van con su proyecto.',
          )}
        </p>
        <fieldset className="choice-fieldset" disabled={disabled || !!busy}>
          <legend>{tx('Proyectos nuevos')}</legend>
          <div className="choice-grid">
            <label
              className={`choice-card ${value.almacenamiento === 'nube' ? 'choice-card--selected' : ''}`}
            >
              <input
                type="radio"
                name="almacenamiento"
                checked={value.almacenamiento === 'nube'}
                onChange={() => onChange({ ...value, almacenamiento: 'nube' })}
              />
              <strong>{tx('En la nube')}</strong>
              <span className="muted">
                {tx('Disponibles en cualquier dispositivo con tu cuenta.')}
              </span>
            </label>
            <label
              className={`choice-card ${value.almacenamiento === 'local' ? 'choice-card--selected' : ''}`}
            >
              <input
                type="radio"
                name="almacenamiento"
                checked={value.almacenamiento === 'local'}
                disabled={local?.estado === 'no-disponible' || local?.estado === 'error'}
                onChange={chooseLocal}
              />
              <strong>{tx('En este navegador')}</strong>
              <span className="muted">
                {tx(
                  'Cifrados con tu clave maestra y guardados solo aquí. Haz copias de seguridad.',
                )}
              </span>
            </label>
          </div>
        </fieldset>
        {!open && local?.estado !== 'no-disponible' && local?.estado !== 'error' ? (
          <p className="field__hint">
            {vault.status === 'missing'
              ? tx(
                  'Para guardar datos en este navegador necesitas una clave maestra, que los cifra.',
                )
              : tx('Desbloquea tu clave maestra para usar los datos de este navegador.')}{' '}
            <Button
              variant="ghost"
              icon={vault.status === 'missing' ? 'shield' : 'unlock'}
              onClick={() => setKeyDialog(true)}
            >
              {vault.status === 'missing' ? tx('Crear clave maestra') : tx('Desbloquear')}
            </Button>
          </p>
        ) : null}
        {local?.estado === 'no-disponible' ? (
          <Notice title={tx('Este navegador no permite guardar datos locales')}>
            {tx('Puede ocurrir en ventanas privadas. Usa una ventana normal para el modo local.')}
          </Notice>
        ) : null}
        {local?.estado === 'error' ? (
          <Notice title={tx('No se pueden leer los datos locales')}>
            {tx(
              'Se cifraron con una clave maestra anterior (se restableció). Importa una copia de seguridad para recuperarlos, o bórralos.',
            )}
          </Notice>
        ) : null}
      </Panel>

      <Panel title={tx('Datos de este navegador')} icon="database">
        {open ? (
          <dl className="storage-summary">
            <div>
              <dt>{tx('Proyectos')}</dt>
              <dd>{local!.proyectos}</dd>
            </div>
            <div>
              <dt>{tx('Tareas')}</dt>
              <dd>{local!.tareas}</dd>
            </div>
            <div>
              <dt>{tx('Partes')}</dt>
              <dd>{local!.partes}</dd>
            </div>
            <div>
              <dt>{tx('Último cambio')}</dt>
              <dd>{when(local!.actualizadoEn, zone)}</dd>
            </div>
            <div>
              <dt>{tx('Última copia')}</dt>
              <dd>{when(local!.ultimaCopiaEn, zone)}</dd>
            </div>
            <div>
              <dt>{tx('Almacenamiento persistente')}</dt>
              <dd>
                {local!.persistente === true
                  ? tx('Concedido')
                  : local!.persistente === false
                    ? tx('No concedido: el navegador podría borrarlos si le falta espacio')
                    : tx('Sin comprobar')}{' '}
                {local!.persistente !== true ? (
                  <Button variant="ghost" onClick={() => void askPersistence()}>
                    {tx('Pedirlo')}
                  </Button>
                ) : null}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="muted">
            {local?.estado === 'bloqueado'
              ? tx(
                  'Hay datos guardados en este navegador. Desbloquea tu clave maestra para verlos.',
                )
              : tx('Todavía no hay datos guardados en este navegador.')}
          </p>
        )}
        {local && local.traspasosPendientes > 0 ? (
          <Notice title={tx('Hay un proyecto a medio mover')}>
            {tx('Se copió, pero falta limpiar el origen.')}{' '}
            <Button
              variant="ghost"
              icon="refresh"
              disabled={!!busy}
              onClick={() => user && void task('retry', () => retryProjectMoves(user.id))}
            >
              {tx('Reintentar')}
            </Button>
          </Notice>
        ) : null}
        <InputField
          className="storage-days"
          label={tx('Recordar la copia de seguridad cada (días)')}
          type="number"
          min={0}
          max={365}
          value={value.avisoCopiaDias}
          disabled={disabled}
          hint={tx('Avisa si hay cambios sin copia desde hace más días. 0 lo desactiva.')}
          onChange={(event) =>
            onChange({
              ...value,
              avisoCopiaDias: Math.max(0, Math.min(365, Number(event.target.value) || 0)),
            })
          }
        />
        {open ? (
          <div className="actions">
            <Button
              variant="ghost"
              icon="lock"
              onClick={() => {
                closeLocalData(true);
                vault.lock();
              }}
            >
              {tx('Bloquear todo')}
            </Button>
          </div>
        ) : null}
      </Panel>

      <Panel title={tx('Copia de seguridad')} icon="download">
        <p className="muted">
          {tx(
            'Los datos locales solo existen en este navegador. Descarga copias para no perderlos y para llevarlos a otro dispositivo o navegador.',
          )}
        </p>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={encrypt}
            onChange={(event) => setEncrypt(event.target.checked)}
          />
          {tx('Cifrar con contraseña')}
        </label>
        {encrypt ? (
          <div className="form-grid" onKeyDown={onEnter(download)}>
            <InputField
              label={tx('Contraseña de la copia')}
              type="password"
              autoComplete="new-password"
              value={password}
              hint={tx('Mínimo {{0}} caracteres. Sin ella no se puede abrir la copia.', {
                0: MIN_MASTER_PASSWORD_LENGTH,
              })}
              onChange={(event) => setPassword(event.target.value)}
            />
            <InputField
              label={tx('Repite la contraseña')}
              type="password"
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
            />
          </div>
        ) : null}
        <div className="actions">
          <Button
            icon="download"
            disabled={!open || !!busy || !local?.proyectos}
            onClick={download}
          >
            {busy === 'download' ? tx('Preparando…') : tx('Descargar copia')}
          </Button>
          <Button
            variant="ghost"
            icon="upload"
            disabled={!open || !!busy}
            onClick={() => fileInput.current?.click()}
          >
            {tx('Importar copia')}
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) inspect(file);
            }}
          />
        </div>
        {!open ? (
          <p className="field__hint">
            {tx('Desbloquea tu clave maestra para descargar o importar.')}
          </p>
        ) : null}
        {inspected?.result.kind === 'needs-password' ? (
          <div
            className="form-grid"
            onKeyDown={onEnter(() => inspect(inspected.file, filePassword))}
          >
            <InputField
              label={tx('Contraseña de la copia')}
              type="password"
              autoComplete="off"
              value={filePassword}
              onChange={(event) => setFilePassword(event.target.value)}
            />
            <div className="actions">
              <Button
                disabled={!!busy || !filePassword}
                onClick={() => inspect(inspected.file, filePassword)}
              >
                {tx('Abrir copia')}
              </Button>
              <Button variant="ghost" onClick={() => setInspected(null)}>
                {tx('Cancelar')}
              </Button>
            </div>
          </div>
        ) : null}
        {preview && inspected?.result.kind === 'ok' ? (
          <div
            className="storage-preview"
            role="region"
            aria-label={tx('Vista previa de la importación')}
          >
            <p>
              <strong>{inspected.file.name}</strong>
              {tx(', exportada el')}{' '}
              {tx('{{0}}: {{1}} proyectos,', {
                0: when(inspected.result.exportadoEn, zone),
                1: preview.incoming.proyectos,
              })}{' '}
              {tx('{{0}} tareas y {{1}} partes.', {
                0: preview.incoming.tareas,
                1: preview.incoming.partes,
              })}
            </p>
            <ul>
              <li>{tx('{{0}} registros nuevos.', { 0: preview.nuevos })}</li>
              <li>
                {tx('{{0}} más recientes en el archivo (sustituyen a los de aquí al combinar).', {
                  0: preview.masRecientesEnArchivo,
                })}
              </li>
              <li>
                {tx('{{0}} más recientes aquí (se conservan al combinar).', {
                  0: preview.masRecientesAqui,
                })}
              </li>
              {preview.eliminadosEnArchivo ? (
                <li>{tx('{{0}} eliminados en el archivo.', { 0: preview.eliminadosEnArchivo })}</li>
              ) : null}
              {preview.enLaNube ? (
                <li>{tx('{{0}} ya están en la nube y se omiten.', { 0: preview.enLaNube })}</li>
              ) : null}
            </ul>
            <div className="actions">
              <Button icon="check" disabled={!!busy} onClick={() => apply('combinar')}>
                {tx('Combinar')}
              </Button>
              <Button variant="danger" disabled={!!busy} onClick={() => apply('reemplazar')}>
                {tx('Reemplazar todo')}
              </Button>
              <Button variant="ghost" disabled={!!busy} onClick={() => setInspected(null)}>
                {tx('Cancelar')}
              </Button>
            </div>
            <p className="field__hint">
              {tx('«Reemplazar todo» descarga antes una copia de lo que hay ahora.')}
            </p>
          </div>
        ) : null}
      </Panel>

      <Panel title={tx('Borrar datos locales')} icon="trash">
        <p className="muted">
          {tx(
            'Borra de este navegador todos tus proyectos, tareas y partes locales, y las contraseñas de esos proyectos. No afecta a los datos de la nube.',
          )}
        </p>
        <Button
          variant="danger"
          icon="trash"
          disabled={!!busy || local?.estado === 'sin-clave'}
          onClick={() => setClearOpen(true)}
        >
          {tx('Borrar datos locales')}
        </Button>
      </Panel>

      {error ? (
        <p role="alert" className="form-error">
          {error}
        </p>
      ) : null}
      <VaultKeyDialog open={keyDialog} onClose={() => setKeyDialog(false)} />
      {localDialog ? (
        <LocalModeDialog
          open
          data={data}
          onClose={() => setLocalDialog(false)}
          onSaved={(profile) => {
            onChange({ ...value, almacenamiento: 'local' });
            onLocalSaved?.(profile);
          }}
        />
      ) : null}
      {clearOpen
        ? createPortal(
            <div onSubmit={(event) => event.stopPropagation()}>
              <Modal
                open
                title={tx('Borrar datos locales')}
                description={tx(
                  'Se borrarán de este navegador. Si no tienes una copia, no se podrán recuperar.',
                )}
                onClose={() => setClearOpen(false)}
              >
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={clearBackup}
                    disabled={!open}
                    onChange={(event) => setClearBackup(event.target.checked)}
                  />
                  {tx('Descargar antes una copia de seguridad')}
                </label>
                <InputField
                  label={tx('Escribe BORRAR para confirmar')}
                  value={clearText}
                  onChange={(event) => setClearText(event.target.value)}
                />
                <div className="form-actions">
                  <Button variant="ghost" onClick={() => setClearOpen(false)}>
                    {tx('Cancelar')}
                  </Button>
                  <Button
                    variant="danger"
                    disabled={clearText !== 'BORRAR' || !!busy}
                    onClick={clear}
                  >
                    {busy === 'clear' ? tx('Borrando…') : tx('Borrar')}
                  </Button>
                </div>
              </Modal>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
