import { Brand } from '../shared/brand/Brand';
import { ButtonLink } from '../shared/ui/Button';
import { tx } from '../i18n/tx';

export default function NotFoundPage() {
  return (
    <main className="not-found">
      <Brand />
      <p className="eyebrow">{tx('Error 404')}</p>
      <h1>{tx('Esta página se ha quedado fuera de la jornada.')}</h1>
      <p className="muted">{tx('Puedes volver al inicio o explorar el workspace.')}</p>
      <div className="actions">
        <ButtonLink to="/" variant="primary">
          {tx('Volver al inicio')}
        </ButtonLink>
        <ButtonLink to="/resumen">{tx('Abrir workspace')}</ButtonLink>
      </div>
    </main>
  );
}
