import { useState } from 'react';
import { DateTime } from 'luxon';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../shared/ui/Button';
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
import { cloudMcpUrl, TOKEN_PLACEHOLDER } from '../copilotMcp';
import { McpIntro } from './mcp/McpIntro';
import { McpSetupWizard } from './mcp/McpSetupWizard';
import { McpAbilities, McpTroubleshooting } from './mcp/McpHelp';
import { useCopy } from './mcp/useCopy';

import { tx } from '../../../i18n/tx';
const TOKENS_KEY = ['tokens-mcp'];

const date = (iso: string | null) =>
  iso ? DateTime.fromISO(iso).toLocaleString(DateTime.DATETIME_MED) : 'nunca';

/** Cloud edition: personal tokens for GitHub Copilot (or another MCP client). */
export function CloudCopilotSettings({ visible = true }: { visible?: boolean }) {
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
    notify(tx('Token revocado: deja de funcionar al momento.'));
    await queryClient.invalidateQueries({ queryKey: TOKENS_KEY });
  }

  const copy = useCopy();

  // Settings is already one <form> (a nested form would submit the whole page): the token
  // name is created with its button or with Enter in its field.
  function createToken() {
    if (name.trim() && !create.isPending) create.mutate(name.trim());
  }

  const active = (tokens.data ?? []).filter((token) => !token.revocado_en);

  const createdNotice = created ? (
    <Notice title={tx('Copia tu token ahora')} icon="check">
      <p>
        {tx('«{{0}}»: no se volverá a mostrar. Si lo pierdes, revócalo y crea otro.', {
          0: created.nombre,
        })}
      </p>
      <div className="actions">
        <code className="mcp-token">{created.token}</code>
        <Button icon="copy" onClick={() => void copy(created.token)}>
          {tx('Copiar')}
        </Button>
        <Button variant="ghost" onClick={() => setCreated(null)}>
          {tx('Ya lo he copiado')}
        </Button>
      </div>
    </Notice>
  ) : null;
  const creator = (
    <div className="actions">
      <InputField
        label={tx('Nombre del token')}
        value={name}
        maxLength={60}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          createToken();
        }}
      />
      <Button
        type="button"
        icon="plus"
        disabled={create.isPending || !name.trim()}
        onClick={createToken}
      >
        {tx('Crear token')}
      </Button>
    </div>
  );

  return (
    <div className="page-stack">
      <McpIntro edition="cloud" visible={visible}>
        <McpSetupWizard
          edition="cloud"
          origin={origin}
          token={created?.token}
          tokenStep={
            <>
              {createdNotice}
              {creator}
              <p className="field__hint">
                {tx(
                  '¿Ya tienes uno guardado? Pasa al siguiente paso: donde ponga {{0}}, pega el tuyo.',
                  { 0: TOKEN_PLACEHOLDER },
                )}
              </p>
            </>
          }
        />
      </McpIntro>

      <Panel title={tx('Tokens personales')} icon="lock">
        {createdNotice}
        {creator}
        {tokens.isError ? (
          <p className="muted">
            {tx('No se han podido cargar los tokens: {{0}}', { 0: tokens.error.message })}
          </p>
        ) : active.length ? (
          <ul className="mcp-tokens">
            {active.map((token) => (
              <li key={token.id}>
                <div>
                  <strong>{token.nombre}</strong> <code>{token.prefijo}…</code>
                  <span className="muted">
                    {' '}
                    {tx('· creado {{0}} · último uso {{1}}', {
                      0: date(token.creado_en),
                      1: date(token.ultimo_uso_en),
                    })}
                  </span>
                </div>
                <Button variant="ghost" icon="trash" onClick={() => setRevoking(token)}>
                  {tx('Revocar')}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            {tokens.isPending ? tx('Cargando…') : tx('Aún no tienes tokens.')}
          </p>
        )}
      </Panel>

      <McpAbilities />
      <McpTroubleshooting edition="cloud" />

      <Panel title={tx('Datos técnicos')} icon="settings">
        <dl className="mcp-facts">
          <dt>{tx('Dirección')}</dt>
          <dd>
            <code>{cloudMcpUrl(origin)}</code>
            <Button icon="copy" variant="ghost" onClick={() => void copy(cloudMcpUrl(origin))}>
              {tx('Copiar')}
            </Button>
          </dd>
          <dt>{tx('Protocolo')}</dt>
          <dd>{tx('MCP por HTTP (Streamable HTTP), sin sesiones: solo peticiones POST.')}</dd>
          <dt>{tx('Autenticación')}</dt>
          <dd>
            {tx('Cabecera')} <code>{'Authorization: Bearer <token>'}</code>
          </dd>
          <dt>{tx('Seguridad')}</dt>
          <dd>
            {tx(
              'Solo se guarda la huella del token, no el token. Cada petición actúa como tú, con tus permisos, y hay un límite de 120 peticiones por minuto y token.',
            )}
          </dd>
        </dl>
      </Panel>

      <ConfirmDialog
        open={!!revoking}
        title={tx('Revocar token')}
        description={tx('«{{0}}» dejará de funcionar al momento en los asistentes que lo usen.', {
          0: revoking?.nombre ?? '',
        })}
        confirmLabel={tx('Revocar')}
        danger
        onClose={() => setRevoking(null)}
        onConfirm={() => (revoking ? revoke(revoking) : Promise.resolve())}
      />

      <Notice title={tx('Lo que lee Copilot sale hacia Copilot')}>
        {tx(
          'Los datos que el asistente consulte entran en su conversación y se envían a su servicio según la política de tu cuenta. Un token da acceso a tus datos de Chambapp (salvo notas cifradas y contraseñas): no lo compartas y revócalo si deja de hacerte falta.',
        )}
      </Notice>
    </div>
  );
}
