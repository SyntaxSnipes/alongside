import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Self-hosted Atkinson Hyperlegible (OFL-1.1), designed for low-vision readers. Vite bundles the
// .woff2 files and the service worker precaches them, so text renders the same with no connection.
// It has two weights: the design spec's 500 is drawn at 400 and its 600 at 700 (docs/DECISIONS.md).
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/forms.css';
import './styles/owner.css';
import './styles/nav.css';
import './styles/audit.css';
import { App } from './app/App';
import { applyTheme, loadTheme } from './app/theme';

// Before the first paint, so a reader who chose dark never sees a flash of light.
applyTheme(loadTheme());

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
