import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, NavLink, useLocation } from 'react-router-dom';
import { Brand } from '../../shared/brand/Brand';
import { Button, ButtonLink, IconButton } from '../../shared/ui/Button';
import { Icon } from '../../shared/ui/Icon';
import { InputField } from '../../shared/ui/FormField';
import { Panel, Badge, Progress, Notice } from '../../shared/ui/Panel';
import { Modal } from '../../shared/ui/Modal';
import { configurationError, getSupabase } from '../../lib/supabase/client';
import { paths } from '../../app/paths';
import { useAuth } from './useAuth';
import { safeReturnTo } from './returnTo';
import { authErrorMessage, oauthCallbackError } from './errors';
import { useAuthSettings } from './useAuthSettings';
import { enabledOAuthProviders, oauthCredentials } from './oauth';
import type { OAuthProviderDefinition } from './oauth';
import { OAuthProviderIcon } from './OAuthProviderIcon';
import './auth.css';
import { tx } from '../../i18n/tx';

function RecoveryRequest({ onClose }: { onClose: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const { error: authError } = await getSupabase().auth.resetPasswordForEmail(
        String(form.get('email')).trim(),
        {
          redirectTo: `${window.location.origin}${paths.recovery}`,
        },
      );
      if (authError) throw authError;
      setSent(true);
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  if (sent)
    return (
      <div className="form-stack">
        <div role="status">
          <Notice title={tx('Revisa tu correo')}>
            {tx(
              'Si existe una cuenta con esa dirección, recibirás un enlace para restablecer la contraseña.',
            )}
          </Notice>
        </div>
        <Button variant="primary" onClick={onClose}>
          {tx('Entendido')}
        </Button>
      </div>
    );
  return (
    <form className="form-stack" onSubmit={submit} aria-busy={pending}>
      <InputField
        label={tx('Correo electrónico')}
        name="email"
        type="email"
        autoComplete="email"
        placeholder={tx('nombre@empresa.com')}
        required
        disabled={pending}
      />
      {error ? (
        <p role="alert" className="accent">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="primary" disabled={pending || !!configurationError}>
        {pending ? tx('Enviando…') : tx('Enviar enlace de recuperación')}
      </Button>
    </form>
  );
}

function AuthConsole({
  register,
  returnTo,
  callbackError,
}: {
  register: boolean;
  returnTo: string;
  callbackError: string | null;
}) {
  const { error: sessionError } = useAuth();
  const {
    data: settings,
    isFetching: settingsPending,
    error: settingsError,
    refetch: reloadSettings,
  } = useAuthSettings();
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pendingProvider, setPendingProvider] = useState<OAuthProviderDefinition['id'] | null>(
    null,
  );
  const [error, setError] = useState<string | null>(callbackError);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const suffix = `?returnTo=${encodeURIComponent(returnTo)}`;
  const emailConfigurationError =
    register && settings?.disableSignup
      ? tx('La creación de cuentas está deshabilitada. Puedes acceder con una cuenta existente.')
      : settings && !settings.external.email
        ? tx('El acceso por correo está deshabilitado en este espacio.')
        : null;
  const availableProviders = enabledOAuthProviders(settings, register);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || emailConfigurationError) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get('email')).trim();
    const password = String(form.get('password'));
    const nombre = String(form.get('name') ?? '').trim();
    if (register && !nombre) {
      setError(tx('Escribe tu nombre para crear el perfil.'));
      return;
    }
    setPending(true);
    setError(null);
    try {
      const client = getSupabase();
      if (register) {
        const { data, error: authError } = await client.auth.signUp({
          email,
          password,
          options: {
            data: { nombre },
            emailRedirectTo: `${window.location.origin}${paths.login}${suffix}`,
          },
        });
        if (authError) throw authError;
        if (!data.session) setVerificationEmail(email);
      } else {
        const { error: authError } = await client.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
      }
    } catch (cause) {
      setError(authErrorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  async function signInWithProvider(provider: OAuthProviderDefinition['id']) {
    if (pending) return;
    setPending(true);
    setPendingProvider(provider);
    setError(null);
    try {
      const { data, error: authError } = await getSupabase().auth.signInWithOAuth(
        oauthCredentials(provider, settings, returnTo, window.location.origin, register),
      );
      if (authError) throw authError;
      if (!data.url)
        throw new Error(tx('No se pudo abrir el proveedor de acceso. Inténtalo de nuevo.'));
      // Keep controls busy until the browser leaves for the provider.
    } catch (cause) {
      setError(authErrorMessage(cause));
      setPending(false);
      setPendingProvider(null);
    }
  }

  const visibleError = error ?? sessionError;
  return (
    <>
      <nav className="auth-tabs" aria-label={tx('Modo de acceso')}>
        <NavLink
          to={`${paths.login}${suffix}`}
          className={({ isActive }) => (isActive ? 'active' : '')}
        >
          {tx('Iniciar sesión')}
        </NavLink>
        <NavLink
          to={`${paths.register}${suffix}`}
          className={({ isActive }) => (isActive ? 'active' : '')}
        >
          {tx('Crear cuenta')}
        </NavLink>
      </nav>
      <div className="auth-console__body">
        <p className="eyebrow">
          {register ? tx('Configuración inicial') : tx('Acceso profesional')}
        </p>
        <h2>{register ? tx('Crea tu Workspace') : tx('Acceso al Workspace')}</h2>
        <p className="muted">
          {register
            ? tx('Diseña una jornada que tenga sentido para ti.')
            : tx('Tu consola de trabajo, lista para una nueva jornada.')}
        </p>
        {visibleError ? (
          <p className="accent" role="alert">
            {visibleError}
          </p>
        ) : null}
        {verificationEmail ? (
          <div role="status" className="form-stack">
            <Notice title={tx('Solicitud de registro recibida')}>
              {tx(
                'Si {{0}} corresponde a una cuenta nueva pendiente de confirmar, recibirás un enlace de activación. Revisa también la carpeta de spam. Si ya tenías una cuenta, inicia sesión con el método que usaste al crearla. Si fue con Google, pulsa «Continuar con Google» en la pantalla de acceso.',
                { 0: verificationEmail },
              )}
            </Notice>
            <Link className="text-link" to={`${paths.login}${suffix}`}>
              {tx('Volver a iniciar sesión')}
            </Link>
          </div>
        ) : (
          <>
            {settingsPending && !settings ? (
              <p role="status" className="field__hint">
                {tx('Consultando métodos de acceso…')}
              </p>
            ) : null}
            {settingsError ? (
              <Notice title={tx('No se pudieron consultar todos los métodos de acceso')}>
                <p role="alert">
                  {tx('Reintenta para comprobar qué plataformas están disponibles.')}
                </p>
                <Button disabled={settingsPending || pending} onClick={() => void reloadSettings()}>
                  {settingsPending ? tx('Consultando…') : tx('Reintentar')}
                </Button>
              </Notice>
            ) : null}
            {availableProviders.length ? (
              <>
                <div
                  className="auth-sso"
                  role="group"
                  aria-label={
                    register
                      ? tx('Crear cuenta con otra plataforma')
                      : tx('Acceder con otra plataforma')
                  }
                  aria-busy={pendingProvider !== null}
                >
                  {availableProviders.map((provider) => (
                    <Button
                      key={provider.id}
                      className={`auth-provider ${provider.id === 'google' ? 'auth-provider--google' : ''}`}
                      disabled={pending || !!configurationError}
                      onClick={() => void signInWithProvider(provider.id)}
                    >
                      <OAuthProviderIcon provider={provider.id} />
                      {pendingProvider === provider.id
                        ? tx('Conectando con {{0}}…', { 0: provider.label })
                        : tx('Continuar con {{0}}', { 0: provider.label })}
                    </Button>
                  ))}
                </div>
                <p className="field__hint auth-oauth-hint">
                  {register
                    ? tx('La primera vez crearemos tu cuenta y podrás completar tu perfil.')
                    : tx('Si es tu primera visita, podrás completar tu perfil después de acceder.')}
                </p>
                {settings?.external.email ? (
                  <div className="auth-divider">
                    <span>{tx('o continúa con tu correo')}</span>
                  </div>
                ) : null}
              </>
            ) : null}
            {emailConfigurationError ? (
              <p className="field__hint" role="status">
                {emailConfigurationError}
              </p>
            ) : null}
            <form className="form-stack" onSubmit={submit} aria-busy={pending}>
              {register ? (
                <InputField
                  label={tx('Nombre completo')}
                  name="name"
                  autoComplete="name"
                  placeholder={tx('Tu nombre y apellidos')}
                  maxLength={200}
                  required
                  disabled={pending}
                />
              ) : null}
              <InputField
                label={tx('Correo electrónico')}
                name="email"
                type="email"
                autoComplete="email"
                placeholder={tx('nombre@empresa.com')}
                required
                disabled={pending}
              />
              <div className="password-field">
                <InputField
                  label={tx('Contraseña')}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  placeholder={tx('Introduce tu contraseña')}
                  minLength={register ? 8 : undefined}
                  required
                  disabled={pending}
                />
                <IconButton
                  icon={showPassword ? 'eyeOff' : 'eye'}
                  label={showPassword ? tx('Ocultar contraseña') : tx('Mostrar contraseña')}
                  onClick={() => setShowPassword((value) => !value)}
                />
              </div>
              {register ? (
                <p className="field__hint">{tx('Utiliza al menos 8 caracteres.')}</p>
              ) : (
                <div className="split-label">
                  <span className="field__hint">
                    {tx('Tu sesión se mantiene en este navegador.')}
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    disabled={pending || !!emailConfigurationError}
                    onClick={() => setRecoveryOpen(true)}
                  >
                    {tx('¿Olvidaste la clave?')}
                  </button>
                </div>
              )}
              <Button
                variant="primary"
                type="submit"
                icon="arrow"
                className="full-width"
                disabled={pending || !!configurationError || !!emailConfigurationError}
              >
                {pending
                  ? tx('Conectando…')
                  : register
                    ? tx('Crear cuenta')
                    : tx('Entrar al Workspace')}
              </Button>
            </form>
          </>
        )}
        <p className="auth-footer-copy muted">
          {tx('Tu espacio personal para organizar proyectos, tareas y jornadas.')}
        </p>
      </div>
      <Modal
        open={recoveryOpen}
        onClose={() => setRecoveryOpen(false)}
        title={tx('Recuperar acceso')}
        description={tx('Introduce tu correo para recibir un enlace de recuperación.')}
      >
        {recoveryOpen ? <RecoveryRequest onClose={() => setRecoveryOpen(false)} /> : null}
      </Modal>
    </>
  );
}

export default function AuthPage() {
  const location = useLocation();
  const { user, loading, isPasswordRecovery } = useAuth();
  const register = location.pathname === paths.register;
  const query = new URLSearchParams(location.search);
  const returnTo = safeReturnTo(query.get('returnTo'));
  const callbackError = oauthCallbackError(location.search, location.hash);

  if (loading)
    return (
      <div className="route-loading" role="status">
        {tx('Comprobando tu sesión…')}
      </div>
    );
  if (user) return <Navigate to={isPasswordRecovery ? paths.recovery : returnTo} replace />;

  return (
    <div className="auth-page">
      <a href="#auth-form" className="skip-link">
        {tx('Saltar al formulario')}
      </a>
      <header className="auth-header">
        <Brand />
        <ButtonLink to={paths.home} variant="ghost" icon="left">
          {tx('Volver al inicio')}
        </ButtonLink>
      </header>
      <main className="auth-grid">
        <section className="auth-showcase">
          <p className="eyebrow">
            <span className="status-dot" /> {tx('Tu espacio de trabajo')}
          </p>
          <h1>
            {tx('Control de tiempo de precisión.')}
            <br />
            <span>{tx('Cero fricción, cero control punitivo.')}</span>
          </h1>
          <p className="muted auth-lead">
            {tx(
              'Una jornada transparente, redondeo inteligente y una semana diseñada para consultores, ingenieros y equipos técnicos.',
            )}
          </p>
          <Panel className="auth-telemetry">
            <div className="split-label">
              <div>
                <p className="eyebrow">{tx('Tiempo real · Ejemplo')}</p>
                <strong>{tx('Desarrollo del proyecto')}</strong>
              </div>
              <Badge tone="accent">{tx('R15')}</Badge>
            </div>
            <div className="auth-chrono mono">
              04:08:00<span>{tx('Real')}</span>
            </div>
            <div className="split-label">
              <Badge tone="accent">{tx('Imputado: 4h 15min')}</Badge>
              <span className="mono muted">{tx('+7min')}</span>
            </div>
            <svg className="telemetry-line" viewBox="0 0 500 65" fill="none" aria-hidden="true">
              <path
                d="M0 56h42l22-17 35 6 21-16 29 12 22-7 27 9 31-33 26 15 27-8 30 14 24-22 23 9 35-17 31 3"
                stroke="currentColor"
                strokeWidth="2"
              />
              <path d="M0 60h500" stroke="currentColor" opacity="0.15" />
            </svg>
            <Progress value={52} label={tx('Ejemplo de progreso de jornada')} />
            <p className="mono dim">
              {tx('Inicio y fin exactos · Duración redondeada hacia arriba')}
            </p>
          </Panel>
          <div className="auth-trust">
            <Icon name="shield" />
            <p>
              {tx('Conserva una vista clara del tiempo real y del tiempo imputado.')}{' '}
              <span className="dim">
                {tx('Tus registros y preferencias permanecen asociados a tu cuenta.')}
              </span>
            </p>
          </div>
        </section>
        <section id="auth-form" className="auth-console">
          <AuthConsole
            key={location.pathname}
            register={register}
            returnTo={returnTo}
            callbackError={callbackError}
          />
        </section>
      </main>
      <footer className="auth-page-footer">
        <span>{tx('© Chambapp · Operations')}</span>
        <span>{tx('Español (ES)')}</span>
        <Link to={paths.home}>{tx('Volver al inicio')}</Link>
      </footer>
    </div>
  );
}
