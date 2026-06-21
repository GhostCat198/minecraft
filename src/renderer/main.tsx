import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import RendererErrorBoundary from './components/RendererErrorBoundary';
import './styles/app.css';

window.addEventListener('error', (event) => {
  console.error('[renderer-window-error]', event.error ?? event.message);
});

window.addEventListener('unhandledrejection', (event) => {
  console.error('[renderer-unhandled-rejection]', event.reason);
});

createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <RendererErrorBoundary>
      <App />
    </RendererErrorBoundary>
  </React.StrictMode>
);
