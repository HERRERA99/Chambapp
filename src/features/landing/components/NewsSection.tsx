import { Icon } from '../../../shared/ui/Icon';
import type { IconName } from '../../../shared/ui/Icon';
import { Reveal } from './Reveal';
import { msg, tx } from '../../../i18n/tx';

const items: { icon: IconName; title: string; text: string; tag?: string }[] = [
  {
    icon: 'calendarRange',
    title: msg('Tu semana en una sola página'),
    text: msg(
      'Fichado, imputado y % de cada día con semáforo (verde entre el 90 y el 100 %), estado en Odoo y el detalle del día con su línea de tiempo.',
    ),
  },
  {
    icon: 'send',
    title: msg('Envía la semana a Odoo'),
    text: msg(
      'Revisa los partes pendientes y envíalos de una vez. Lo que ves es lo que se imputa: redondeo por tarea y día.',
    ),
  },
  {
    icon: 'activity',
    title: msg('Fichajes de Hera por semanas'),
    text: msg(
      'Elige la semana en la extensión y se añaden todos sus fichajes. Los días incompletos no bloquean los tramos que sí están cerrados.',
    ),
  },
  {
    icon: 'tasks',
    title: msg('Tareas que se solapan, encajadas'),
    text: msg(
      'Si un parte pisa a otro, la tarea más larga se divide en dos y la más corta queda en medio. Antes de guardar ves qué cambiará.',
    ),
    tag: msg('Nuevo'),
  },
  {
    icon: 'coffee',
    title: msg('Descansos con prioridad'),
    text: msg(
      'Apunta un descanso en cualquier momento: corta los partes que pisa, también un cronómetro que se quedó en marcha, y no cuenta como tiempo sin imputar.',
    ),
    tag: msg('Nuevo'),
  },
  {
    icon: 'clock',
    title: msg('Horas de asuntos propios'),
    text: msg(
      'Aplícalas el día que elijas y se restan de tu jornada semanal. Con bolsa anual opcional y el saldo siempre a la vista.',
    ),
    tag: msg('Nuevo'),
  },
  {
    icon: 'sticky',
    title: msg('Notas temporales en cada tarea'),
    text: msg(
      'Apunta la rama, una decisión o lo que queda pendiente dentro de la propia tarea. Texto plano, rápido de tachar y borrar.',
    ),
    tag: msg('Nuevo'),
  },
  {
    icon: 'shield',
    title: msg('La extensión sabe si la tienes'),
    text: msg(
      'Si está instalada y al día no te pide descargarla otra vez: solo te avisa cuando hay una versión nueva o falta conectarla.',
    ),
  },
];

/** What changed lately, so the landing matches the app as it is now. */
export function NewsSection() {
  return (
    <section id="novedades" className="landing-section landing-container">
      <Reveal className="landing-section__heading landing-section__heading--center">
        <span className="landing-kicker">
          <span className="landing-kicker__dot" /> {tx('Novedades')}
        </span>
        <h2>
          {tx('Menos menús.')}
          <br />
          <span className="landing-gradient-text">{tx('Más jornada resuelta.')}</span>
        </h2>
        <p>
          {tx(
            'Ocho entradas en el menú —Hoy, Semana, Registros, Tareas, Calendario, Notas, Contraseñas y Herramientas— y todo lo que necesitas para cerrar la semana sin cuentas a mano.',
          )}
        </p>
      </Reveal>
      <div className="landing-news">
        {items.map((item, index) => (
          <Reveal key={item.title} delay={(index % 4) * 0.06} className="landing-news__card">
            <span className="landing-oss__icon">
              <Icon name={item.icon} size={19} />
            </span>
            <h3>
              {tx(item.title)}
              {item.tag ? <span className="landing-new">{item.tag}</span> : null}
            </h3>
            <p>{tx(item.text)}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
