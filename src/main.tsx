import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/styles/globals.css';
import { App } from '@/app/App';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root container #root was not found.');
}

createRoot(rootEl).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
