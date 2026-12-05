import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  domAnimation,
  LazyMotion,
  m,
  MotionConfig,
  useReducedMotion,
  useScroll,
  useSpring,
} from 'motion/react';
import { Brand } from '../../shared/brand/Brand';
import { ButtonLink, IconButton } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { LivingBackground } from './components/LivingBackground';
import { ProductPreview } from './components/ProductPreview';
import { FeatureCards } from './components/FeatureCards';
import { ExtensionShowcase } from './components/ExtensionShowcase';
import { RoundingLab } from './components/RoundingLab';
import { WeekExplorer } from './components/WeekExplorer';
import { PromoVideo } from './components/PromoVideo';
import { Reveal } from './components/Reveal';
import { OpenSourceSection } from './components/OpenSourceSection';
import { NewsSection } from './components/NewsSection';
import { REPOSITORY_URL } from '../../lib/project';
import './landing.css';
import { tx } from '../../i18n/tx';
import i18next from 'i18next';
import { setLanguage } from '../../i18n';
import { isLanguage } from '../../i18n/languages';
import { LanguageSelect } from '../../i18n/LanguageSelect';

function LandingContent() {
  const [mobileMenu, setMobileMenu] = useState(false);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 150, damping: 30 });
  return (
    <div className="landing">
      <a className="skip-link" href="#landing-main">
        {tx('Saltar al contenido')}
      </a>
      <LivingBackground />
      <m.div
        className="landing-scroll-progress"
        style={{ scaleX: reduced ? scrollYProgress : progress }}
        aria-hidden="true"
      />
      <header className="landing-header">
        <div className="landing-header__inner landing-container">
          <Brand />
          <nav
            id="landing-navigation"
            className={`landing-nav ${mobileMenu ? 'landing-nav--open' : ''}`}
            aria-label={tx('Navegación pública')}
          >
            <a href="#novedades" onClick={() => setMobileMenu(false)}>
              {tx('Novedades')} <span className="landing-new">{tx('Nuevo')}</span>
            </a>
            <a href="#video" onClick={() => setMobileMenu(false)}>
              {tx('Vídeo')}
            </a>
            <a href="#producto" onClick={() => setMobileMenu(false)}>
              {tx('El producto')}
            </a>
            <a href="#tu-tiempo" onClick={() => setMobileMenu(false)}>
              {tx('Tu tiempo')}
            </a>
            <a href="#tu-semana" onClick={() => setMobileMenu(false)}>
              {tx('Tu semana')}
            </a>
            <a href="#extension" onClick={() => setMobileMenu(false)}>
              {tx('Extensión')}
            </a>
            <a href="#open-source" onClick={() => setMobileMenu(false)}>
              {tx('Código abierto')}
            </a>
            <Link className="landing-nav__mobile-login" to="/login">
              {tx('Iniciar sesión')}
            </Link>
          </nav>
          <div className="landing-header__actions">
            <Link to="/login" className="landing-login">
              {tx('Iniciar sesión')} <Icon name="up" size={13} />
            </Link>
            <ButtonLink to="/registro" variant="primary">
              {tx('Crear cuenta')} <Icon name="arrow" size={14} />
            </ButtonLink>
            <IconButton
              icon={mobileMenu ? 'close' : 'menu'}
              className="landing-menu"
              label={mobileMenu ? tx('Cerrar menú') : tx('Abrir menú')}
              aria-expanded={mobileMenu}
              aria-controls="landing-navigation"
              onClick={() => setMobileMenu((value) => !value)}
            />
          </div>
        </div>
      </header>
      <main id="landing-main">
        <section className="landing-hero landing-container">
          <div className="landing-hero__copy">
            <m.div
              initial={reduced ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
              className="landing-kicker"
            >
              <span className="landing-kicker__dot" /> {tx('Tu jornada, a tu ritmo')}
            </m.div>
            <h1>
              <m.span
                initial={reduced ? false : { opacity: 0, y: 35 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
              >
                {tx('Cada minuto.')}
              </m.span>
              <m.span
                className="landing-gradient-text"
                initial={reduced ? false : { opacity: 0, y: 35 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.8, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
              >
                {tx('En su sitio.')}
              </m.span>
            </h1>
            <m.p
              className="landing-hero__description"
              initial={reduced ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.35 }}
            >
              {tx('Ficha tu jornada. Dale contexto a tus horas.')}
              <br className="landing-desktop-break" />{' '}
              {tx('Y termina la semana sabiendo dónde estuvo tu tiempo.')}
            </m.p>
            <m.div
              className="landing-hero__actions"
              initial={reduced ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, delay: 0.45 }}
            >
              <ButtonLink to="/registro" variant="primary">
                {tx('Empieza con Chambapp')} <Icon name="arrow" size={17} />
              </ButtonLink>
              <a href="#demo" className="landing-demo-link">
                <span>
                  <Icon name="play" size={13} />
                </span>{' '}
                {tx('Prueba cómo funciona')}
              </a>
            </m.div>
            <m.div
              className="landing-hero__notes"
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.8, delay: 0.65 }}
            >
              <span>
                <Icon name="check" size={13} /> {tx('Fichajes exactos')}
              </span>
              <span>
                <Icon name="check" size={13} /> {tx('Proyectos con contexto')}
              </span>
              <a href="#open-source">
                <Icon name="github" size={13} /> {tx('Código abierto · también 100% local')}
              </a>
            </m.div>
          </div>
          <m.div
            id="demo"
            className="landing-hero__visual"
            initial={reduced ? false : { opacity: 0, y: 45, rotate: 2 }}
            animate={{ opacity: 1, y: 0, rotate: 0 }}
            transition={{ duration: 1, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="landing-preview-glow" aria-hidden="true" />
            <ProductPreview />
            <div className="landing-floating-note" aria-hidden="true">
              <span>
                <Icon name="verified" size={16} />
              </span>
              <div>
                <strong>{tx('Cada segundo cuenta.')}</strong>
                <small>{tx('El fichaje siempre es exacto.')}</small>
              </div>
            </div>
          </m.div>
          <div className="landing-hero__bottom">
            <span className="mono">{tx('MENOS RECONSTRUIR. MÁS TRABAJAR.')}</span>
            <a href="#producto" aria-label={tx('Descubrir el producto')}>
              <Icon name="down" size={18} />
            </a>
          </div>
        </section>
        <div
          className="landing-principles landing-container"
          aria-label={tx('Todo tu tiempo en un mismo lugar')}
        >
          <span>
            {tx('Una jornada.')}
            <br />
            <strong>{tx('Todo el contexto.')}</strong>
          </span>
          {[
            { icon: 'activity' as const, label: tx('Entradas y salidas') },
            { icon: 'timer' as const, label: tx('Tiempo por tarea') },
            { icon: 'coffee' as const, label: tx('Descansos') },
            { icon: 'gauge' as const, label: '% imputado' },
            { icon: 'calendar' as const, label: tx('Tu semana') },
          ].map((item) => (
            <div key={item.label}>
              <Icon name={item.icon} size={19} />
              <span>{tx(item.label)}</span>
            </div>
          ))}
        </div>
        <section id="video" className="landing-section landing-container">
          <Reveal className="landing-section__heading landing-section__heading--center">
            <p className="landing-eyebrow">{tx('CHAMBAPP EN 90 SEGUNDOS')}</p>
            <h2>
              {tx('Todo tu trabajo.')}
              <br />
              <span className="landing-muted-heading">
                {tx('En la nube, en local o en los dos.')}
              </span>
            </h2>
          </Reveal>
          <Reveal delay={0.1}>
            <PromoVideo />
          </Reveal>
        </section>
        <NewsSection />
        <section id="producto" className="landing-section landing-container">
          <Reveal className="landing-section__heading">
            <p className="landing-eyebrow">{tx('TODO ENCAJA')}</p>
            <h2>
              {tx('La jornada completa.')}
              <br />
              <span className="landing-muted-heading">{tx('La historia de cada hora.')}</span>
            </h2>
            <p>
              {tx(
                'Del primer fichaje al último parte. Un espacio para trabajar, registrar y entender tu tiempo.',
              )}
            </p>
          </Reveal>
          <FeatureCards />
        </section>
        <section id="tu-tiempo" className="landing-section landing-container landing-time-section">
          <Reveal className="landing-section__heading">
            <p className="landing-eyebrow">{tx('PRECISIÓN SIN COMPLICACIONES')}</p>
            <h2>
              {tx('El tiempo que trabajas.')}
              <br />
              <span className="landing-muted-heading">{tx('El tiempo que imputas.')}</span>
            </h2>
            <p>
              {tx(
                'Dos medidas, una visión clara. Tu jornada conserva cada segundo. Los partes de una misma tarea y día se suman y se redondean una sola vez, igual que en Odoo.',
              )}
            </p>
            <div className="landing-time-facts">
              <span>
                <Icon name="lock" size={16} /> {tx('Inicio y fin exactos')}
              </span>
              <span>
                <Icon name="settings" size={16} /> {tx('Redondeo por tarea y día')}
              </span>
              <span>
                <Icon name="gauge" size={16} /> {tx('Porcentaje imputado')}
              </span>
            </div>
          </Reveal>
          <Reveal delay={0.12}>
            <RoundingLab />
          </Reveal>
        </section>
        <section id="tu-semana" className="landing-section landing-container">
          <Reveal className="landing-section__heading landing-section__heading--center">
            <p className="landing-eyebrow">{tx('LEVANTA LA VISTA')}</p>
            <h2>
              {tx('Tu semana tiene un ritmo.')}
              <br />
              <span className="landing-muted-heading">{tx('Encuentra el tuyo.')}</span>
            </h2>
            <p>
              {tx(
                'Una sola página: fichado e imputado de cada día, su porcentaje con semáforo, el estado en Odoo y el envío de la semana en un clic. Los festivos, vacaciones y asuntos propios ajustan el objetivo solos.',
              )}
            </p>
          </Reveal>
          <Reveal>
            <WeekExplorer />
          </Reveal>
        </section>
        <section id="extension" className="landing-section landing-container">
          <Reveal className="landing-section__heading">
            <span className="landing-kicker">
              <span className="landing-kicker__dot" /> {tx('Nuevo · Extensión de navegador')}
            </span>
            <h2>
              {tx('Odoo, Hera y tus contraseñas,')}
              <br />
              <span className="landing-gradient-text">{tx('a un clic.')}</span>
            </h2>
            <p>
              {tx(
                'Chambapp sale de su pestaña: importa tareas de Odoo, envía la semana sin teclearla dos veces, trae tus fichajes de Hera semana a semana y rellena tus accesos con la bóveda cifrada. Para Chrome, Edge y Firefox (firmada por Mozilla).',
              )}
            </p>
          </Reveal>
          <ExtensionShowcase />
        </section>
        <section className="landing-workflow landing-container">
          <Reveal className="landing-workflow__intro">
            <p className="landing-eyebrow">{tx('UN FLUJO NATURAL')}</p>
            <h2>
              {tx('Empieza el día.')}
              <br />
              {tx('Sigue el hilo.')}
              <br />
              <span className="landing-gradient-text">{tx('Cierra con claridad.')}</span>
            </h2>
          </Reveal>
          <div className="landing-workflow__steps">
            {[
              {
                title: tx('Entra en tu jornada'),
                text: tx(
                  'Ficha la entrada o introduce la hora manualmente. Tu jornada empieza a contar.',
                ),
                icon: 'play' as const,
              },
              {
                title: tx('Trabaja con contexto'),
                text: tx(
                  'Elige una tarea, inicia el cronómetro o registra un parte manual. Si algo se solapa o paras a descansar, Chambapp lo encaja.',
                ),
                icon: 'tasks' as const,
              },
              {
                title: tx('Mira el día completo'),
                text: tx(
                  'Ficha la salida, revisa el % imputado del día y envía la semana a Odoo cuando cuadre.',
                ),
                icon: 'verified' as const,
              },
            ].map((step, index) => (
              <Reveal key={step.title} delay={index * 0.08} className="landing-workflow__step">
                <span className="landing-workflow__number mono">0{index + 1}</span>
                <div>
                  <Icon name={step.icon} size={19} />
                  <h3>{tx(step.title)}</h3>
                  <p>{tx(step.text)}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>
        <OpenSourceSection />
        <Reveal className="landing-container">
          <section className="landing-cta">
            <div className="landing-cta__orb" aria-hidden="true" />
            <span className="landing-kicker">
              <span className="landing-kicker__dot" /> {tx('Tu espacio. Tu tiempo.')}
            </span>
            <h2>
              {tx('Recupera el hilo')}
              <br />
              {tx('de tu tiempo.')}
            </h2>
            <p>{tx('Una jornada más clara empieza por saber dónde van tus horas.')}</p>
            <div className="landing-hero__actions">
              <ButtonLink to="/registro" variant="primary">
                {tx('Crear mi cuenta')} <Icon name="arrow" size={17} />
              </ButtonLink>
              <ButtonLink to="/login" variant="ghost">
                {tx('Ya tengo cuenta')}
              </ButtonLink>
            </div>
            <span className="landing-cta__footnote">
              {tx('Proyectos, tareas, fichajes y partes. En un mismo lugar.')}
            </span>
          </section>
        </Reveal>
      </main>
      <footer className="landing-footer landing-container">
        <Brand />
        <p>{tx('© Chambapp · Cada minuto, en su sitio. Código abierto para uso no comercial.')}</p>
        <div>
          <a href={REPOSITORY_URL} target="_blank" rel="noreferrer">
            {tx('GitHub')}
          </a>
          <Link to="/login">{tx('Iniciar sesión')}</Link>
          <LanguageSelect
            className="landing-footer__language"
            id="idioma-landing"
            value={isLanguage(i18next.language) ? i18next.language : 'es'}
            onChange={(language) => void setLanguage(language)}
          />
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: reduced ? 'instant' : 'smooth' })}
          >
            {tx('Volver arriba')} <Icon name="up" size={13} />
          </button>
        </div>
      </footer>
    </div>
  );
}

export default function LandingPage() {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <LandingContent />
      </MotionConfig>
    </LazyMotion>
  );
}
