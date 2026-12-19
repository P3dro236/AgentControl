import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { APP_THEME_STORAGE_KEY, parseAppTheme } from '../core/domain/theme';
import { App } from './App';
import './styles/tokens.css';
import './styles/app.css';

try {
  const storedTheme = window.localStorage.getItem(APP_THEME_STORAGE_KEY);
  document.documentElement.dataset.theme = parseAppTheme(storedTheme);
} catch {
  document.documentElement.dataset.theme = parseAppTheme(undefined);
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Elemento raiz #root nao encontrado.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
