import { useState } from 'react';
import type { FormEvent } from 'react';
import { DateTime } from 'luxon';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { Notice, Panel } from '../../../shared/ui/Panel';
import { InputField } from '../../../shared/ui/FormField';
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import {
  createMcpToken,
  listMcpTokens,
  revokeMcpToken,
} from '../../../lib/supabase/mcpTokens.repository';
import type { CreatedMcpToken, McpToken } from '../../../lib/supabase/mcpTokens.repository';
import { cloudMcpJson, cloudMcpUrl, cloudVscodeInstallLink } from '../copilotMcp';

const TOKENS_KEY = ['tokens-mcp'];

const date = (iso: string | null) =>
  iso ? DateTime.fromISO(iso).toLocaleString(DateTime.DATETIME_MED) : 'nunca';

/** Cloud edition: personal tokens for GitHub Copilot (or another MCP client). */
export function CloudCopilotSettings() {
  const notify = useFeedback();
  const queryClient = useQueryClient();
  const origin = window.location.origin;
  const [name, setName] = useState('VS Code');
  const [created, setCreated] = useState<CreatedMcpToken | null>(null);
  const [revoking, setRevoking] = useState<McpToken | null>(null);
  const tokens = useQuery({ queryKey: TOKENS_KEY, queryFn: listMcpTokens });
  const create = useMutation({
    mutationFn: createMcpToken,
    onSuccess: (token) => {
      setCreated(token);
      void queryClient.invalidateQueries({ queryKey: TOKENS_KEY });
    },
    onError: (error) => notify(error.message),
  });
  async function revoke(token: McpToken) {
    await revokeMcpToken(token.id);
    notify('Token revocado: deja de funcionar al momento.');
    await queryClient.invalidateQueries({ queryKey: TOKENS_KEY });
  }

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copiado.`);
    } catch {
      notify('No se ha podido copiar. Selecciona el texto y cópialo a mano.');
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim()) create.mutate(name.trim());
  }

  const active = (tokens.data ?? []).filter((token) => !token.revocado_en);

  return (
    <div className="page-stack">
      <Panel title="Copilot y otros asistentes" icon="code">
        <p className="muted">
          Chambapp incluye un servidor MCP: GitHub Copilot en modo agente (u otro asistente
          compatible) puede consultar tu día y tu semana, usar el cronómetro y registrar partes,
          fichajes, descansos, tareas y ausencias, con las mismas reglas que la app. Se conecta con
          un token personal que puedes revocar cuando quieras; las notas cifradas y las contraseñas
          quedan fuera.
        </p>
        <ol className="muted">
          <li>Crea un token y cópialo (solo se muestra una vez).</li>
          <li>Pulsa «Añadir a VS Code»: VS Code te pedirá el token y lo guardará como secreto.</li>
          <li>
            En el chat de Copilot elige el modo Agente y activa las herramientas de «chambapp».
          </li>
        </ol>
        <div className="actions">
          <a className="button button--primary" href={cloudVscodeInstallLink(origin)}>
            <Icon name="external" size={16} />
            Añadir a VS Code
          </a>
          <a className="button button--secondary" href={cloudVscodeInstallLink(origin, true)}>
            VS Code Insiders
          </a>
        </div>
      </Panel>

      <Panel title="Tokens personales" icon="lock">
        {created ? (
          <Notice title="Copia tu token ahora" icon="check">
            <p>«{created.nombre}»: no se volverá a mostrar. Si lo pierdes, revócalo y crea otro.</p>
            <div className="actions">
              <code className="mcp-token">{created.token}</code>
              <Button icon="copy" onClick={() => void copy(created.token, 'Token')}>
                Copiar
              </Button>
              <Button variant="ghost" onClick={() => setCreated(null)}>
                Ya lo he copiado
              </Button>
            </div>
          </Notice>
        ) : null}
        <form className="actions" onSubmit={submit}>
          <InputField
            label="Nombre del token"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" icon="plus" disabled={create.isPending || !name.trim()}>
            Crear token
          </Button>
        </form>
        {tokens.isError ? (
          <p className="muted">No se han podido cargar los tokens: {tokens.error.message}</p>
        ) : active.length ? (
          <ul className="mcp-tokens">
            {active.map((token) => (
              <li key={token.id}>
                <div>
                  <strong>{token.nombre}</strong> <code>{token.prefijo}…</code>
                  <span className="muted">
                    {' '}
                    · creado {date(token.creado_en)} · último uso {date(token.ultimo_uso_en)}
                  </span>
                </div>
                <Button variant="ghost" icon="trash" onClick={() => setRevoking(token)}>
                  Revocar
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{tokens.isPending ? 'Cargando…' : 'Aún no tienes tokens.'}</p>
        )}
      </Panel>

      <Panel title="Configuración manual" icon="copy">
        <p className="muted">
          Dirección del servidor MCP (Streamable HTTP), con la cabecera{' '}
          <code>Authorization: Bearer &lt;token&gt;</code>:
        </p>
        <div className="actions">
          <code>{cloudMcpUrl(origin)}</code>
          <Button
            icon="copy"
            variant="ghost"
            onClick={() => void copy(cloudMcpUrl(origin), 'Dirección')}
          >
            Copiar
          </Button>
        </div>
        <p className="muted">
          En VS Code: comando <strong>MCP: Open User Configuration</strong> y pega:
        </p>
        <pre>{cloudMcpJson(origin)}</pre>
        <div className="actions">
          <Button icon="copy" onClick={() => void copy(cloudMcpJson(origin), 'Configuración')}>
            Copiar configuración
          </Button>
        </div>
      </Panel>

      <ConfirmDialog
        open={!!revoking}
        title="Revocar token"
        description={`«${revoking?.nombre ?? ''}» dejará de funcionar al momento en los asistentes que lo usen.`}
        confirmLabel="Revocar"
        danger
        onClose={() => setRevoking(null)}
        onConfirm={() => (revoking ? revoke(revoking) : Promise.resolve())}
      />

      <Notice title="Lo que lee Copilot sale hacia Copilot">
        Los datos que el asistente consulte entran en su conversación y se envían a su servicio
        según la política de tu cuenta. Un token da acceso a tus datos de Chambapp (salvo notas
        cifradas y contraseñas): no lo compartas y revócalo si deja de hacerte falta.
      </Notice>
    </div>
  );
}
