import { m, useReducedMotion } from 'motion/react';
import { Icon } from '../../../shared/ui/Icon';
import type { IconName } from '../../../shared/ui/Icon';
import { Reveal } from './Reveal';
import { msg, tx } from '../../../i18n/tx';

const features: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'tasks',
    title: msg('Tus tareas de Odoo, en un clic'),
    text: msg(
      'Abre una tarea en Odoo y la extensión la reconoce. Añádela a Chambapp con su ID, enlace y proyecto.',
    ),
  },
  {
    icon: 'send',
    title: msg('Imputa sin copiar a mano'),
    text: msg(
      'Desde Semana, «Enviar a Odoo» crea las líneas de horas, comprueba que se guardaron y las marca como imputadas.',
    ),
  },
  {
    icon: 'activity',
    title: msg('Tus fichajes de Hera, por semanas'),
    text: msg(
      'Elige la semana y la extensión añade todos sus fichajes a Chambapp, sin duplicar los que ya tienes.',
    ),
  },
  {
    icon: 'key',
    title: msg('Tus contraseñas, donde las necesitas'),
    text: msg(
      'Desbloquea tu bóveda cifrada y rellena usuario y contraseña en la web que tienes abierta.',
    ),
  },
];

/** Landing section for the browser extension, with a drawing of its popup. */
export function ExtensionShowcase() {
  const reduced = useReducedMotion();
  return (
    <div className="landing-extension">
      <div className="landing-extension__features">
        {features.map((feature, index) => (
          <Reveal key={feature.title} delay={index * 0.08} className="landing-extension__feature">
            <span className="landing-card-icon">
              <Icon name={feature.icon} size={20} />
            </span>
            <div>
              <h3>{tx(feature.title)}</h3>
              <p>{tx(feature.text)}</p>
            </div>
          </Reveal>
        ))}
        <Reveal delay={0.24} className="landing-extension__browsers">
          <Icon name="globe" size={14} />{' '}
          {tx('Para Chrome, Edge y Firefox · se instala desde tu espacio')}
        </Reveal>
      </div>
      <Reveal delay={0.1} className="landing-extension__visual">
        <div
          className="landing-browser"
          role="img"
          aria-label={tx(
            'Ejemplo: una tarea de Odoo abierta y la extensión de Chambapp ofreciendo añadirla',
          )}
        >
          <div className="landing-browser__bar" aria-hidden="true">
            <span className="landing-browser__dots">
              <i />
              <i />
              <i />
            </span>
            <span className="landing-browser__url mono">
              {tx('empresa.odoo.com/odoo/tasks/443212')}
            </span>
            <span className="landing-browser__ext">
              <img src="/brand/favicon.svg" alt="" width={16} height={16} />
              <b>+</b>
            </span>
          </div>
          <div className="landing-browser__page" aria-hidden="true">
            <span className="landing-browser__line landing-browser__line--title" />
            <span className="landing-browser__line" />
            <span className="landing-browser__line landing-browser__line--short" />
            <span className="landing-browser__table">
              <i />
              <i />
              <i />
            </span>
          </div>
          <m.div
            className="landing-popup"
            aria-hidden="true"
            initial={reduced ? false : { opacity: 0, y: -12, scale: 0.97 }}
            whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, margin: '-80px' }}
            transition={{ duration: 0.5, delay: 0.2 }}
          >
            <span className="landing-popup__head">
              <img src="/brand/favicon.svg" alt="" width={16} height={16} /> {tx('Chambapp')}
            </span>
            <span className="landing-popup__tabs">
              <b>{tx('Odoo')}</b>
              <span>{tx('Contraseñas')}</span>
            </span>
            <span className="landing-popup__card">
              <small className="mono">{tx('TAREA DE ODOO DETECTADA · T443212')}</small>
              <strong>{tx('Migrar facturación al nuevo ERP')}</strong>
              <span className="landing-popup__field">{tx('Proyecto · Cliente Acme')}</span>
              <span className="landing-popup__button">{tx('+ Añadir a Chambapp')}</span>
            </span>
            <span className="landing-popup__queue">
              <span className="mono">{tx('05 nov · 01:15')}</span>
              <em>{tx('Imputado')}</em>
            </span>
          </m.div>
        </div>
      </Reveal>
    </div>
  );
}
