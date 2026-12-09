import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { Notice, Panel } from '../../../shared/ui/Panel';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import {
  containerInstallLink,
  containerMcpUrl,
  mcpJson,
  mcpUrl,
  vscodeInstallLink,
} from '../copilotMcp';
import { tx } from '../../../i18n/tx';

/** Local edition: connect GitHub Copilot (or another MCP client) to this installation. */
export function CopilotSettings() {
  const notify = useFeedback();
  const origin = window.location.origin;

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copiado.`);
    } catch {
      notify(tx('No se ha podido copiar. Selecciona el texto y cópialo a mano.'));
    }
  }

  return (
    <div className="page-stack">
      <Panel title={tx('Copilot y otros asistentes')} icon="code">
        <p className="muted">
          {tx(
            'Chambapp local incluye un servidor MCP: GitHub Copilot en modo agente (u otro asistente compatible) puede consultar tu día y tu semana, usar el cronómetro y registrar partes, fichajes, descansos, tareas y ausencias, con las mismas reglas que la app. Funciona en este equipo; las notas cifradas y las contraseñas quedan fuera.',
          )}
        </p>
        <div className="actions">
          <a className="button button--primary" href={vscodeInstallLink(origin)}>
            <Icon name="external" size={16} />
            {tx('Añadir a VS Code')}
          </a>
          <a className="button button--secondary" href={vscodeInstallLink(origin, true)}>
            {tx('VS Code Insiders')}
          </a>
        </div>
        <p className="field__hint">
          {tx(
            'VS Code te pedirá confirmación. Después, en el chat de Copilot elige el modo Agente y activa las herramientas de «chambapp».',
          )}
        </p>
      </Panel>

      <Panel title={tx('Desde contenedores (Dev Containers)')} icon="code">
        <p className="muted">
          {tx(
            'Si programas dentro de contenedores, Copilot puede ejecutarse dentro de ellos y allí 127.0.0.1 es el propio contenedor. Añade también esta segunda entrada: usa host.docker.internal, que todos los contenedores de Docker Desktop resuelven a este equipo, así que sirve para cualquier proyecto sin configurar nada en cada uno. Solo da acceso al MCP, no a la app ni a su API.',
          )}
        </p>
        <div className="actions">
          <a className="button button--primary" href={containerInstallLink(origin)}>
            <Icon name="external" size={16} />
            {tx('Añadir para contenedores')}
          </a>
          <a className="button button--secondary" href={containerInstallLink(origin, true)}>
            {tx('VS Code Insiders')}
          </a>
        </div>
        <div className="actions">
          <code>{containerMcpUrl(origin)}</code>
          <Button
            icon="copy"
            variant="ghost"
            onClick={() => void copy(containerMcpUrl(origin), 'Dirección')}
          >
            {tx('Copiar')}
          </Button>
        </div>
        <p className="field__hint">
          {tx(
            'Con las dos entradas, en cada ventana de VS Code funciona una: la otra puede aparecer con error y se puede ignorar. Para Copilot CLI dentro de un contenedor, usa esta dirección.',
          )}
        </p>
      </Panel>

      <Panel title={tx('Configuración manual')} icon="copy">
        <p className="muted">
          {tx('Dirección del servidor MCP (Streamable HTTP), para cualquier cliente compatible:')}
        </p>
        <div className="actions">
          <code>{mcpUrl(origin)}</code>
          <Button
            icon="copy"
            variant="ghost"
            onClick={() => void copy(mcpUrl(origin), 'Dirección')}
          >
            {tx('Copiar')}
          </Button>
        </div>
        <p className="muted">
          {tx('En VS Code: comando')} <strong>{tx('MCP: Open User Configuration')}</strong>{' '}
          {tx('y pega:')}
        </p>
        <pre>{mcpJson(origin)}</pre>
        <div className="actions">
          <Button icon="copy" onClick={() => void copy(mcpJson(origin), 'Configuración')}>
            {tx('Copiar configuración')}
          </Button>
        </div>
      </Panel>

      <Notice title={tx('Lo que lee Copilot sale hacia Copilot')}>
        {tx(
          'Los datos que el asistente consulte entran en su conversación y se envían a su servicio según la política de tu cuenta, igual que el código que le enseñas.',
        )}
      </Notice>
    </div>
  );
}
