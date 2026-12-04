import { Button } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { Notice, Panel } from '../../../shared/ui/Panel';
import { useFeedback } from '../../../shared/feedback/FeedbackContext';
import { mcpJson, mcpUrl, vscodeInstallLink } from '../copilotMcp';

/** Local edition: connect GitHub Copilot (or another MCP client) to this installation. */
export function CopilotSettings() {
  const notify = useFeedback();
  const origin = window.location.origin;

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(`${label} copiado.`);
    } catch {
      notify('No se ha podido copiar. Selecciona el texto y cópialo a mano.');
    }
  }

  return (
    <div className="page-stack">
      <Panel title="Copilot y otros asistentes" icon="code">
        <p className="muted">
          Chambapp local incluye un servidor MCP: GitHub Copilot en modo agente (u otro asistente
          compatible) puede consultar tu día y tu semana, usar el cronómetro y registrar partes,
          fichajes, descansos, tareas y ausencias, con las mismas reglas que la app. Funciona en
          este equipo; las notas cifradas y las contraseñas quedan fuera.
        </p>
        <div className="actions">
          <a className="button button--primary" href={vscodeInstallLink(origin)}>
            <Icon name="external" size={16} />
            Añadir a VS Code
          </a>
          <a className="button button--secondary" href={vscodeInstallLink(origin, true)}>
            VS Code Insiders
          </a>
        </div>
        <p className="field__hint">
          VS Code te pedirá confirmación. Después, en el chat de Copilot elige el modo Agente y
          activa las herramientas de «chambapp».
        </p>
      </Panel>

      <Panel title="Configuración manual" icon="copy">
        <p className="muted">
          Dirección del servidor MCP (Streamable HTTP), para cualquier cliente compatible:
        </p>
        <div className="actions">
          <code>{mcpUrl(origin)}</code>
          <Button
            icon="copy"
            variant="ghost"
            onClick={() => void copy(mcpUrl(origin), 'Dirección')}
          >
            Copiar
          </Button>
        </div>
        <p className="muted">
          En VS Code: comando <strong>MCP: Open User Configuration</strong> y pega:
        </p>
        <pre>{mcpJson(origin)}</pre>
        <div className="actions">
          <Button icon="copy" onClick={() => void copy(mcpJson(origin), 'Configuración')}>
            Copiar configuración
          </Button>
        </div>
      </Panel>

      <Notice title="Lo que lee Copilot sale hacia Copilot">
        Los datos que el asistente consulte entran en su conversación y se envían a su servicio
        según la política de tu cuenta, igual que el código que le enseñas.
      </Notice>
    </div>
  );
}
