import { Icon } from '../../../../shared/ui/Icon';
import { msg, tx } from '../../../../i18n/tx';
import { SlideTour } from '../../../tutorial/SlideTour';
import type { TourSlide } from '../../../tutorial/SlideTour';
import type { McpEdition } from '../../copilotMcp';
import './mcp.css';

// ------------------------------------------------------------------ illustrations

function ConnectArt() {
  return (
    <div className="tutorial-art">
      <div className="mcp-art-link">
        <span className="mcp-art-node">
          <Icon name="code" size={26} />
          <small>{tx('Copilot')}</small>
        </span>
        <span className="mcp-art-wire">
          <i />
          <i />
          <i />
          <b>{'MCP'}</b>
        </span>
        <span className="mcp-art-node mcp-art-node--accent">
          <img src="/brand/favicon.svg" alt="" width="30" height="30" />
          <small>{tx('Chambapp')}</small>
        </span>
      </div>
    </div>
  );
}

function ChatArt() {
  return (
    <div className="tutorial-art">
      <div className="tutorial-window mcp-art-chat">
        <span className="mcp-art-bubble mcp-art-bubble--me">{tx('¿Cómo voy hoy?')}</span>
        <span className="mcp-art-tool">
          <Icon name="zap" size={12} /> {'estado_actual'}
        </span>
        <span className="mcp-art-bubble">
          <span className="tutorial-line" style={{ width: '90%' }} />
          <span className="tutorial-line" style={{ width: '70%' }} />
          <span className="mcp-art-meter">
            <i />
          </span>
        </span>
      </div>
    </div>
  );
}

function PermissionArt() {
  return (
    <div className="tutorial-art">
      <div className="tutorial-window mcp-art-permission">
        <div className="tutorial-bar">
          <Icon name="shield" size={14} />
          <code>{'crear_parte'}</code>
        </div>
        <div className="tutorial-rows">
          <span className="tutorial-line" style={{ width: '85%' }} />
          <span className="tutorial-line" style={{ width: '60%' }} />
          <div className="mcp-art-buttons">
            <span className="tutorial-btn">
              <Icon name="close" size={14} />
            </span>
            <span className="tutorial-btn tutorial-btn--accent mcp-art-allow">
              <Icon name="check" size={14} />
            </span>
          </div>
        </div>
      </div>
      <span className="tutorial-cursor mcp-art-cursor" aria-hidden="true" />
    </div>
  );
}

function LocalArt() {
  return (
    <div className="tutorial-art">
      <div className="mcp-art-house">
        <Icon name="home" size={34} />
        <div className="mcp-art-inside">
          <Icon name="code" size={16} />
          <span className="mcp-art-dash" />
          <img src="/brand/favicon.svg" alt="" width="18" height="18" />
        </div>
        <code>{'127.0.0.1'}</code>
      </div>
    </div>
  );
}

function TokenArt() {
  return (
    <div className="tutorial-art">
      <div className="mcp-art-token">
        <Icon name="key" size={30} />
        <code>{'chb_1a2b3c4d…'}</code>
        <span className="mcp-art-revoke">
          <Icon name="trash" size={12} /> {tx('Revocar')}
        </span>
      </div>
    </div>
  );
}

function ContainerArt() {
  return (
    <div className="tutorial-art">
      <div className="mcp-art-link">
        <span className="mcp-art-box">
          <Icon name="database" size={22} />
          <small>{tx('Contenedor')}</small>
        </span>
        <span className="mcp-art-wire mcp-art-wire--long">
          <i />
          <i />
          <i />
          <b>{'host.docker.internal'}</b>
        </span>
        <span className="mcp-art-node mcp-art-node--accent">
          <img src="/brand/favicon.svg" alt="" width="30" height="30" />
          <small>{tx('Tu equipo')}</small>
        </span>
      </div>
    </div>
  );
}

function SetupArt() {
  return (
    <div className="tutorial-art">
      <div className="mcp-art-checklist">
        {[msg('Dónde lo usas'), msg('Copiar'), msg('Comprobar')].map((label, index) => (
          <span key={label} style={{ ['--d' as string]: index }}>
            <Icon name="check" size={14} />
            {tx(label)}
          </span>
        ))}
      </div>
    </div>
  );
}

const intro: TourSlide[] = [
  {
    art: ConnectArt,
    title: msg('Copilot puede usar Chambapp'),
    text: msg(
      'Chambapp trae un servidor MCP: un enchufe estándar para asistentes. Con él, GitHub Copilot (u otro) consulta y apunta tus horas desde el chat de tu editor.',
    ),
  },
  {
    art: ChatArt,
    title: msg('Pídeselo con tus palabras'),
    text: msg(
      '«¿Cómo voy hoy?», «apúntame la daily de 9:30 a 9:45»… Copilot elige la herramienta de Chambapp que hace falta y te responde con tus datos.',
    ),
  },
  {
    art: PermissionArt,
    title: msg('Nada cambia sin tu permiso'),
    text: msg(
      'Copilot te pide confirmación antes de usar cada herramienta y, si un parte se solapa con otros, te enseña qué cambiaría. Las notas cifradas y las contraseñas quedan fuera.',
    ),
  },
];

const local: TourSlide[] = [
  {
    art: LocalArt,
    title: msg('Todo se queda en tu equipo'),
    text: msg(
      'En Chambapp local el servidor está en tu PC, en 127.0.0.1, y solo responde a programas de este equipo. No hace falta token.',
    ),
  },
  {
    art: ContainerArt,
    title: msg('¿Programas en contenedores?'),
    text: msg(
      'Dentro de un contenedor, 127.0.0.1 es el contenedor. Allí se usa host.docker.internal, el nombre con el que Docker llama a tu equipo.',
    ),
  },
];

const cloud: TourSlide[] = [
  {
    art: TokenArt,
    title: msg('Tu llave: un token personal'),
    text: msg(
      'En la nube, Copilot entra en tu cuenta con un token que creas aquí. Usa uno por equipo o programa y revócalo cuando quieras: deja de funcionar al momento.',
    ),
  },
];

const finish: TourSlide = {
  art: SetupArt,
  title: msg('Conéctalo en un minuto'),
  text: msg(
    'Elige dónde usas Copilot y el asistente de esta página te da el texto exacto para pegar, o un botón que lo hace solo.',
  ),
};

/** The visual tour of Copilot and the MCP server, for the given edition. */
export function McpTour({
  edition,
  onClose,
  onFinish,
}: {
  edition: McpEdition;
  onClose: () => void;
  onFinish: () => void;
}) {
  const slides = [...intro, ...(edition === 'local' ? local : cloud), finish];
  return (
    <SlideTour
      slides={slides}
      eyebrow={msg('Copilot · {{0}} de {{1}}')}
      finishLabel={msg('Abrir el asistente')}
      onFinish={onFinish}
      onClose={onClose}
    />
  );
}
