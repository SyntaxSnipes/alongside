import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Self-hosted font (OFL-1.1) from @fontsource: Vite bundles the .woff2 files and the
// service worker precaches them, so text renders the same with no connection.
import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/forms.css';
import './styles/owner.css';
import './styles/nav.css';
import { App } from './app/App';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
