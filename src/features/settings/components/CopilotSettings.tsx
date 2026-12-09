import { Button } from '../../../shared/ui/Button';
import { Notice, Panel } from '../../../shared/ui/Panel';
import { containerMcpUrl, mcpUrl } from '../copilotMcp';
import { tx } from '../../../i18n/tx';
import { McpIntro } from './mcp/McpIntro';
import { McpSetupWizard } from './mcp/McpSetupWizard';
import { McpAbilities, McpTroubleshooting } from './mcp/McpHelp';
import { useCopy } from './mcp/useCopy';

/** Local edition: connect GitHub Copilot (or another MCP client) to this installation. */
export function CopilotSettings({ visible = true }: { visible?: boolean }) {
  const copy = useCopy();
  const origin = window.location.origin;

  return (
    <div className="page-stack">
      <McpIntro edition="local" visible={visible}>
        <McpSetupWizard edition="local" origin={origin} />
      </McpIntro>

      <McpAbilities />
      <McpTroubleshooting edition="local" />

      <Panel title={tx('Datos técnicos')} icon="settings">
        <dl className="mcp-facts">
          <dt>{tx('En este equipo')}</dt>
          <dd>
            <code>{mcpUrl(origin)}</code>
            <Button icon="copy" variant="ghost" onClick={() => void copy(mcpUrl(origin))}>
              {tx('Copiar')}
            </Button>
          </dd>
          <dt>{tx('Desde contenedores')}</dt>
          <dd>
            <code>{containerMcpUrl(origin)}</code>
            <Button icon="copy" variant="ghost" onClick={() => void copy(containerMcpUrl(origin))}>
              {tx('Copiar')}
            </Button>
          </dd>
          <dt>{tx('Protocolo')}</dt>
          <dd>{tx('MCP por HTTP (Streamable HTTP), sin sesiones: solo peticiones POST.')}</dd>
          <dt>{tx('Seguridad')}</dt>
          <dd>
            {tx(
              'Sin token porque solo responde a programas de este equipo: rechaza las páginas web y los nombres que no sean 127.0.0.1, localhost o los de los contenedores. Los contenedores solo llegan al MCP, no a la app ni a su API.',
            )}
          </dd>
        </dl>
      </Panel>

      <Notice title={tx('Lo que lee Copilot sale hacia Copilot')}>
        {tx(
          'Los datos que el asistente consulte entran en su conversación y se envían a su servicio según la política de tu cuenta, igual que el código que le enseñas.',
        )}
      </Notice>
    </div>
  );
}
