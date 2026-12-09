import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../../../../shared/ui/Button';
import { Icon } from '../../../../shared/ui/Icon';
import type { IconName } from '../../../../shared/ui/Icon';
import { Panel } from '../../../../shared/ui/Panel';
import { msg, tx } from '../../../../i18n/tx';
import { MCP_TUTORIAL_PREFERENCE } from '../../../tutorial/tutorialState';
import { useSeenTour } from '../../../tutorial/useSeenTour';
import type { McpEdition } from '../../copilotMcp';
import { McpTour } from './McpTour';
import './mcp.css';

const BADGES: Record<McpEdition, { icon: IconName; text: string }[]> = {
  local: [
    { icon: 'home', text: msg('Solo en este equipo') },
    { icon: 'unlock', text: msg('Sin token') },
    { icon: 'zap', text: msg('Unas 40 herramientas') },
    { icon: 'shield', text: msg('Te pide permiso') },
  ],
  cloud: [
    { icon: 'cloud', text: msg('Desde cualquier equipo') },
    { icon: 'key', text: msg('Con tu token personal') },
    { icon: 'zap', text: msg('Unas 40 herramientas') },
    { icon: 'shield', text: msg('Te pide permiso') },
  ],
};

/**
 * Top of Settings → Copilot: what it is, the visual tour (shown the first time the tab
 * is opened) and the connection assistant, which the tour leads to.
 */
export function McpIntro({
  edition,
  visible,
  children,
}: {
  edition: McpEdition;
  /** Whether the Copilot tab is on screen: the tour waits for it. */
  visible: boolean;
  /** The connection assistant. */
  children: ReactNode;
}) {
  const tour = useSeenTour(MCP_TUTORIAL_PREFERENCE, visible);
  const assistant = useRef<HTMLDivElement>(null);

  function toAssistant() {
    tour.close();
    assistant.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <>
      <Panel title={tx('Copilot y otros asistentes')} icon="code">
        <div className="mcp-hero">
          <div>
            <p className="muted">
              {edition === 'local'
                ? tx(
                    'Chambapp local trae un servidor MCP, el «enchufe» estándar con el que los asistentes de programación usan otras apps. Con él, GitHub Copilot en modo Agente (u otro asistente compatible) puede decirte cómo vas, usar el cronómetro y apuntar partes, fichajes, descansos, tareas y ausencias por ti, con las mismas reglas que la app.',
                  )
                : tx(
                    'Chambapp trae un servidor MCP, el «enchufe» estándar con el que los asistentes de programación usan otras apps. Con él, GitHub Copilot en modo Agente (u otro asistente compatible) puede decirte cómo vas, usar el cronómetro y apuntar partes, fichajes, descansos, tareas y ausencias por ti, con las mismas reglas que la app.',
                  )}
            </p>
            <div className="mcp-badges">
              {BADGES[edition].map((badge) => (
                <span key={badge.text}>
                  <Icon name={badge.icon} size={14} />
                  {tx(badge.text)}
                </span>
              ))}
            </div>
          </div>
          <div className="actions">
            <Button icon="info" variant="secondary" onClick={tour.open}>
              {tx('Ver cómo funciona')}
            </Button>
          </div>
        </div>
      </Panel>

      <div ref={assistant} className="mcp-anchor">
        <Panel title={tx('Conéctalo paso a paso')} icon="right">
          {children}
        </Panel>
      </div>

      {tour.shown ? (
        <McpTour edition={edition} onClose={tour.close} onFinish={toAssistant} />
      ) : null}
    </>
  );
}
