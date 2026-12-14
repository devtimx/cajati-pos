import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './ui/styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('No se encontró el contenedor principal de CajaTi POS.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
