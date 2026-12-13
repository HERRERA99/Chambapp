import { Icon } from '../../../../shared/ui/Icon';
import { Panel } from '../../../../shared/ui/Panel';
import { msg, tx } from '../../../../i18n/tx';
import type { McpEdition } from '../../copilotMcp';
import { TOOL_GROUPS } from './mcpTexts';
import { useCopy } from './useCopy';
import './mcp.css';

/** What the assistant can do, with examples that copy themselves. */
export function McpAbilities() {
  const copy = useCopy();
  return (
    <Panel title={tx('Qué puedes pedirle')} icon="zap">
      <p className="muted">
        {tx(
          'Copilot tiene unas 40 herramientas de Chambapp y elige él cuál usar. No hace falta saber sus nombres: pídelo como se lo pedirías a un compañero. Pulsa un ejemplo para copiarlo.',
        )}
      </p>
      <div className="mcp-abilities">
        {TOOL_GROUPS.map((group) => (
          <article key={group.title} className="mcp-ability">
            <span className="mcp-choice__icon">
              <Icon name={group.icon} size={18} />
            </span>
            <strong>{tx(group.title)}</strong>
            <span className="muted">{tx(group.text)}</span>
            <button
              type="button"
              className="mcp-prompt"
              onClick={() => void copy(tx(group.example))}
            >
              <Icon name="send" size={14} />
              {tx(group.example)}
            </button>
          </article>
        ))}
      </div>
      <p className="field__hint">
        {tx(
          'Las horas se entienden en tu zona horaria y las tareas se pueden nombrar por su nombre o su código. Si un nombre coincide con varias, Copilot te preguntará cuál.',
        )}
      </p>
    </Panel>
  );
}

type Problem = { title: string; answer: string[]; only?: McpEdition };

const PROBLEMS: Problem[] = [
  {
    title: msg('Pulsé «Añadir a VS Code» y no se queda añadido'),
    answer: [
      msg(
        'El botón solo abre en VS Code la ficha del servidor «chambapp». Hay que pulsar Install en esa ficha: hasta entonces VS Code no guarda nada.',
      ),
      msg(
        '«Install in Workspace» lo guarda en el .vscode/mcp.json del proyecto que tengas abierto, y solo funciona en ese proyecto. Para tenerlo en todos, usa Install.',
      ),
      msg(
        'Para comprobarlo, ejecuta «MCP: Open User Configuration»: tiene que salir la entrada «chambapp».',
      ),
    ],
  },
  {
    title: msg('«chambapp» no aparece en las herramientas de Copilot'),
    answer: [
      msg(
        'Comprueba que el chat está en modo Agente: en los modos Preguntar y Editar no se usan herramientas.',
      ),
      msg(
        'En VS Code, ejecuta «MCP: List Servers», elige «chambapp» y pulsa «Start Server». Si sale un error, «Show Output» dice por qué.',
      ),
      msg(
        'En una cuenta de Copilot de empresa, el administrador tiene que tener activada la política «MCP servers in Copilot». Sin ella no se carga ningún servidor MCP.',
      ),
    ],
  },
  {
    title: msg('Ya tenía otros servidores en el archivo y ahora no carga ninguno'),
    answer: [
      msg(
        'Seguramente el JSON ha quedado mal. Todas las entradas van dentro de la misma llave («servers» o «mcpServers») y separadas por comas; después de la última no va coma.',
      ),
      msg(
        'En el asistente, elige «Ya tiene otros servidores»: te enseña cómo queda el archivo y copia solo la entrada de Chambapp.',
      ),
      msg(
        'Cada programa tiene su formato: VS Code y JetBrains usan «servers» y Copilot CLI usa «mcpServers». No mezcles el texto de uno con el archivo de otro.',
      ),
    ],
  },
  {
    title: msg('Error de conexión o «fetch failed»'),
    only: 'local',
    answer: [
      msg(
        'Chambapp local tiene que estar en marcha: el servidor MCP es uno de sus contenedores. Si no lo ves, actualízala con «docker compose pull» y «docker compose up -d».',
      ),
      msg(
        'Si cambiaste el puerto de Chambapp, la dirección cambia con él: copia la configuración de nuevo desde esta página.',
      ),
    ],
  },
  {
    title: msg('Desde un contenedor no conecta'),
    only: 'local',
    answer: [
      msg(
        'Dentro del contenedor usa la dirección de host.docker.internal (opción «Dentro de un contenedor» del asistente), no la de 127.0.0.1.',
      ),
      msg(
        'Con Docker Desktop funciona sin más. Con Docker Engine en Linux, arranca el contenedor con --add-host=host.docker.internal:host-gateway y publica Chambapp también en 172.17.0.1 (lo explica docs/copilot-mcp.md).',
      ),
      msg(
        'En VS Code con las dos entradas, en cada ventana funciona una y la otra sale con error: es normal y se puede ignorar.',
      ),
    ],
  },
  {
    title: msg('«Falta un token de Chambapp válido» o error 401'),
    only: 'cloud',
    answer: [
      msg(
        'El token está revocado o mal copiado. Crea uno nuevo aquí. En VS Code, quita el servidor «chambapp» y vuelve a añadirlo con el botón para que te pida el token otra vez.',
      ),
      msg(
        'En los archivos que lo llevan escrito, la cabecera tiene que ser exactamente «Bearer », un espacio y el token.',
      ),
    ],
  },
  {
    title: msg('Copilot dice que no puede hacer algo'),
    answer: [
      msg(
        'Hay cosas que solo hace la app: leer notas cifradas y contraseñas (necesitan tu clave maestra), enviar partes a Odoo (lo hace la extensión) y las copias de seguridad.',
      ),
      msg(
        'Si un parte se solapa con otros, Copilot te enseña qué cambiaría y espera a que digas que sí. Los partes ya imputados en Odoo nunca se tocan.',
      ),
    ],
  },
];

/** Frequent problems, opened one at a time. */
export function McpTroubleshooting({ edition }: { edition: McpEdition }) {
  return (
    <Panel title={tx('Si algo no funciona')} icon="info" id="mcp-problemas">
      <div className="mcp-faq">
        {PROBLEMS.filter((problem) => !problem.only || problem.only === edition).map((problem) => (
          <details key={problem.title}>
            <summary>
              <Icon name="chevron" size={14} />
              {tx(problem.title)}
            </summary>
            <ul>
              {problem.answer.map((line) => (
                <li key={line}>{tx(line)}</li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </Panel>
  );
}
