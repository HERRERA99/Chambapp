import { IconButton } from '../../../shared/ui/Button';
import './task-pagination.css';
import { tx } from '../../../i18n/tx';

export function TaskPagination({
  page,
  pages,
  total,
  pageSize,
  noun = 'tareas',
  onChange,
}: {
  page: number;
  pages: number;
  total: number;
  pageSize: number;
  /** Plural noun for the counter and labels, e.g. «notas». */
  noun?: string;
  onChange: (page: number) => void;
}) {
  return (
    <nav className="task-pagination" aria-label={tx('Paginación de {{0}}', { 0: noun })}>
      <div className="task-pagination__controls">
        <IconButton
          icon="left"
          label={tx('Página anterior de {{0}}', { 0: noun })}
          disabled={page === 1}
          onClick={() => onChange(page - 1)}
        />
        <span className="task-pagination__page" role="status" aria-live="polite">
          {tx('Página')} <strong>{page}</strong> {tx('de {{0}}', { 0: pages })}
        </span>
        <IconButton
          icon="right"
          label={tx('Página siguiente de {{0}}', { 0: noun })}
          disabled={page === pages}
          onClick={() => onChange(page + 1)}
        />
      </div>
      <p className="task-pagination__count">
        {tx('{{0}}–{{1}} de {{2}} {{3}}', {
          0: (page - 1) * pageSize + 1,
          1: Math.min(page * pageSize, total),
          2: total,
          3: noun,
        })}
      </p>
    </nav>
  );
}
