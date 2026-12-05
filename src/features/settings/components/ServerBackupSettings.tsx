import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { DateTime } from 'luxon';
import type { WorkspaceData } from '../../../domain/models';
import { Button } from '../../../shared/ui/Button';
import { InputField } from '../../../shared/ui/FormField';
import { Notice, Panel } from '../../../shared/ui/Panel';

import { MIN_MASTER_PASSWORD_LENGTH } from '../../../lib/crypto/vault';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { useAuth } from '../../auth/useAuth';
import {
  downloadServerBackup,
  inspectServerBackup,
  replaceWithBackup,
} from '../../local/serverData';
import type { InspectedServerBackup } from '../../local/serverData';
import { tx } from '../../../i18n/tx';
import { currentLocale } from '../../../i18n';
import { translateError } from '../../../i18n/errors';

/** Local edition: backups of everything in the local database. */
export function ServerBackupSettings({ data }: { data: WorkspaceData }) {
  const { user } = useAuth();
  const notify = useFeedback();
  const zone = data.profile.zona_horaria;
  const [encrypt, setEncrypt] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [inspected, setInspected] = useState<{ file: File; result: InspectedServerBackup } | null>(
    null,
  );
  const [filePassword, setFilePassword] = useState('');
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

  function download() {
    if (!user) return;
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
      await downloadServerBackup(user.id, encrypt ? password : undefined);
      setPassword('');
      setConfirmation('');
      notify(tx('Copia de seguridad descargada.'));
    });
  }

  function inspect(file: File, withPassword?: string) {
    if (!user) return;
    void task('inspect', async () => {
      setInspected({ file, result: await inspectServerBackup(file, user.id, withPassword) });
    });
  }

  function replace() {
    if (!user || inspected?.result.kind !== 'ok') return;
    const incoming = inspected.result.data;
    void task('replace', async () => {
      await replaceWithBackup(user.id, incoming);
    });
  }

  const ok = inspected?.result.kind === 'ok' ? inspected.result : null;
  return (
    <div className="page-stack">
      <Panel title={tx('Tus datos')} icon="hardDrive">
        <p className="muted">
          {tx(
            'Esta es la versión local de Chambapp: todos tus datos se guardan en la base de datos de Docker de este PC y no salen de él. Las notas y contraseñas siguen cifradas con tu clave maestra.',
          )}
        </p>
      </Panel>

      <Panel title={tx('Copia de seguridad')} icon="download">
        <p className="muted">
          {tx(
            'Descarga una copia con todo (proyectos, tareas, partes, fichajes, calendario, notas, contraseñas y ajustes). Guárdala fuera de este PC para no perder nada si se borra el volumen de Docker.',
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
        ) : (
          <p className="field__hint">
            {tx(
              'Sin contraseña, quien tenga el archivo puede leer tus proyectos y partes (las notas y contraseñas siguen cifradas con tu clave maestra).',
            )}
          </p>
        )}
        <div className="actions">
          <Button icon="download" disabled={!!busy} onClick={download}>
            {busy === 'download' ? tx('Preparando…') : tx('Descargar copia')}
          </Button>
          <Button
            variant="ghost"
            icon="upload"
            disabled={!!busy}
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
              setFilePassword('');
              if (file) inspect(file);
            }}
          />
        </div>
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
        {ok && inspected ? (
          <div
            className="storage-preview"
            role="region"
            aria-label={tx('Vista previa de la importación')}
          >
            <p>
              <strong>{inspected.file.name}</strong>
              {tx(', exportada el')}{' '}
              {DateTime.fromISO(ok.exportadoEn)
                .setZone(zone)
                .setLocale(currentLocale())
                .toFormat(tx("d LLL yyyy 'a las' HH:mm"))}
              :
            </p>
            <ul>
              <li>
                {tx('{{0}} proyectos, {{1}} tareas y {{2}}', {
                  0: ok.counts.proyectos,
                  1: ok.counts.tareas,
                  2: ok.counts.partes,
                })}{' '}
                {tx('partes de horas.')}
              </li>
              <li>
                {tx('{{0}} fichajes y {{1}} festivos o vacaciones.', {
                  0: ok.counts.fichajes,
                  1: ok.counts.ausencias,
                })}
              </li>
              <li>
                {tx('{{0}} notas y {{1}} contraseñas.', {
                  0: ok.counts.notas,
                  1: ok.counts.contrasenas,
                })}
              </li>
            </ul>
            <Notice title={tx('Se reemplazará todo')}>
              {tx(
                'Todos los datos actuales se sustituyen por los de la copia. Antes se descarga automáticamente una copia de lo que hay ahora. Las notas y contraseñas de la copia se abren con la clave maestra que tenías al hacerla.',
              )}
            </Notice>
            <div className="actions">
              <Button variant="danger" disabled={!!busy} onClick={replace}>
                {busy === 'replace' ? tx('Restaurando…') : tx('Reemplazar todo')}
              </Button>
              <Button variant="ghost" disabled={!!busy} onClick={() => setInspected(null)}>
                {tx('Cancelar')}
              </Button>
            </div>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="warning">
            {error}
          </p>
        ) : null}
      </Panel>
    </div>
  );
}
