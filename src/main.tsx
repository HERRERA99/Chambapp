import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/geist/latin-400.css';
import '@fontsource/geist/latin-500.css';
import '@fontsource/geist/latin-600.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import { initI18n } from './i18n';
import { LanguageRoot } from './i18n/LanguageRoot';
import './styles/tokens.css';
import './styles/global.css';
import './styles/components.css';

const root = document.getElementById('root');
if (!root) throw new Error('No se ha encontrado el contenedor de la aplicación.');

// The interface language (and its catalogs) is ready before the first render.
await initI18n();

ReactDOM.createRoot(root).render(
  <React.StrictMode>
    <LanguageRoot />
  </React.StrictMode>,
);
