import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import './tool-header.css';

/**
 * Compact header of a tool (Herramientas): icon, title and one line of help, with the
 * tool's controls on the right. Leaves the screen to the tool itself.
 */
export function ToolHeader({
  icon,
  title,
  description,
  actions,
}: {
  icon: IconName;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="tool-header">
      <div className="tool-header__title">
        <span className="tool-header__icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
        <div>
          <h1>{title}</h1>
          {description ? <p>{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="tool-header__actions">{actions}</div> : null}
    </header>
  );
}
