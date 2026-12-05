import { useTranslation } from 'react-i18next';
import { App } from '../app/App';

/**
 * Renders the app again from scratch when the language changes, so every text (also in
 * memoized components and module-level labels translated at render) is in the new one.
 * The language changes rarely: from Ajustes, from the landing page or on sign-in.
 */
export function LanguageRoot() {
  const { i18n } = useTranslation();
  return <App key={i18n.language} />;
}
