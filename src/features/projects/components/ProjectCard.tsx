import { Link } from 'react-router-dom';
import type { Project } from '../../../domain/models';
import { formatDuration } from '../../../domain/time';
import { Badge, Progress } from '../../../shared/ui/Panel';
import { IconButton } from '../../../shared/ui/Button';
import { Icon } from '../../../shared/ui/Icon';
import { OriginBadge } from '../../local/OriginBadge';
import { tx } from '../../../i18n/tx';

export function ProjectCard({
  project,
  totalSeconds,
  taskCount,
  onDetails,
  showOrigin = false,
}: {
  project: Project;
  totalSeconds: number;
  taskCount: number;
  onDetails: (project: Project) => void;
  showOrigin?: boolean;
}) {
  const budgetSeconds = (project.presupuesto_minutos ?? 0) * 60;
  const progress = budgetSeconds > 0 ? (totalSeconds / budgetSeconds) * 100 : 0;
  const client = project.cliente || tx('Sin cliente');
  const initials = (project.cliente || project.nombre)
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toLocaleUpperCase('es');
  return (
    <article className="project-card">
      <div className="project-card__top">
        <Badge tone={project.archivado_en ? 'neutral' : 'accent'}>
          {project.archivado_en ? tx('Archivado') : tx('Activo')}
        </Badge>
        {showOrigin ? <OriginBadge origin={project.origen} /> : null}
        <IconButton
          icon="more"
          label={tx('Detalles de {{0}}', { 0: project.nombre })}
          onClick={() => onDetails(project)}
        />
      </div>
      <div className="project-card__body">
        <div className="project-client">
          <span className="client-monogram">{initials}</span>
          <span className="eyebrow">{client}</span>
        </div>
        <h2>
          <Link to={`/tareas?proyecto=${project.id}`}>{project.nombre}</Link>
        </h2>
        <p className="muted project-description">{project.descripcion || tx('Sin descripción')}</p>
        <div className="project-budget">
          <span className="dim">{tx('Horas imputadas')}</span>
          <strong className="mono">
            {formatDuration(totalSeconds)}{' '}
            <span className="dim">
              /{' '}
              {project.presupuesto_minutos !== null
                ? formatDuration(budgetSeconds)
                : tx('Sin presupuesto')}
            </span>
          </strong>
        </div>
        {budgetSeconds > 0 ? (
          <Progress
            value={progress}
            label={tx('Presupuesto consumido en {{0}}', { 0: project.nombre })}
            tone={progress > 100 ? 'warning' : 'soft'}
          />
        ) : null}
        <div className="project-card__footer">
          <span>
            <Icon name="tasks" size={14} />
            {tx('{{0}} tareas asociadas', { 0: taskCount })}
          </span>
          {budgetSeconds > 0 ? (
            <span className={progress > 100 ? 'warning' : 'accent'}>
              {formatDuration(Math.abs(budgetSeconds - totalSeconds))}{' '}
              {progress > 100 ? tx('de exceso') : 'disponibles'}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
