import { Icon } from '../../../shared/ui/Icon';
import type { IconName } from '../../../shared/ui/Icon';
import { Reveal } from './Reveal';

const items: { icon: IconName; title: string; text: string; tag?: string }[] = [
  {
    icon: 'calendarRange',
    title: 'Tu semana en una sola página',
    text: 'Fichado, imputado y % de cada día con semáforo (verde entre el 90 y el 100 %), estado en Odoo y el detalle del día con su línea de tiempo.',
  },
  {
    icon: 'send',
    title: 'Envía la semana a Odoo',
    text: 'Revisa los partes pendientes y envíalos de una vez. Lo que ves es lo que se imputa: redondeo por tarea y día.',
  },
  {
    icon: 'activity',
    title: 'Fichajes de Hera por semanas',
    text: 'Elige la semana en la extensión y se añaden todos sus fichajes. Los días incompletos no bloquean los tramos que sí están cerrados.',
  },
  {
    icon: 'tasks',
    title: 'Tareas que se solapan, encajadas',
    text: 'Si un parte pisa a otro, la tarea más larga se divide en dos y la más corta queda en medio. Antes de guardar ves qué cambiará.',
    tag: 'Nuevo',
  },
  {
    icon: 'coffee',
    title: 'Descansos con prioridad',
    text: 'Apunta un descanso en cualquier momento: corta los partes que pisa, también un cronómetro que se quedó en marcha, y no cuenta como tiempo sin imputar.',
    tag: 'Nuevo',
  },
  {
    icon: 'clock',
    title: 'Horas de asuntos propios',
    text: 'Aplícalas el día que elijas y se restan de tu jornada semanal. Con bolsa anual opcional y el saldo siempre a la vista.',
    tag: 'Nuevo',
  },
  {
    icon: 'sticky',
    title: 'Notas temporales en cada tarea',
    text: 'Apunta la rama, una decisión o lo que queda pendiente dentro de la propia tarea. Texto plano, rápido de tachar y borrar.',
    tag: 'Nuevo',
  },
  {
    icon: 'shield',
    title: 'La extensión sabe si la tienes',
    text: 'Si está instalada y al día no te pide descargarla otra vez: solo te avisa cuando hay una versión nueva o falta conectarla.',
  },
];

/** What changed lately, so the landing matches the app as it is now. */
export function NewsSection() {
  return (
    <section id="novedades" className="landing-section landing-container">
      <Reveal className="landing-section__heading landing-section__heading--center">
        <span className="landing-kicker">
          <span className="landing-kicker__dot" /> Novedades
        </span>
        <h2>
          Menos menús.
          <br />
          <span className="landing-gradient-text">Más jornada resuelta.</span>
        </h2>
        <p>
          Ocho entradas en el menú —Hoy, Semana, Registros, Tareas, Calendario, Notas, Contraseñas y
          Herramientas— y todo lo que necesitas para cerrar la semana sin cuentas a mano.
        </p>
      </Reveal>
      <div className="landing-news">
        {items.map((item, index) => (
          <Reveal key={item.title} delay={(index % 4) * 0.06} className="landing-news__card">
            <span className="landing-oss__icon">
              <Icon name={item.icon} size={19} />
            </span>
            <h3>
              {item.title}
              {item.tag ? <span className="landing-new">{item.tag}</span> : null}
            </h3>
            <p>{item.text}</p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
