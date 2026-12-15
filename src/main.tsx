import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { BootstrapScreen } from './ui/BootstrapScreen';
import { bootstrapApp } from './ui/composition-root';
import './ui/styles.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('No se encontró el contenedor principal de CajaTi POS.');
}

const root = createRoot(rootElement);

async function start(): Promise<void> {
  root.render(<BootstrapScreen />);
  try {
    const bootstrap = await bootstrapApp();
    root.render(
      <StrictMode>
        <App bootstrap={bootstrap} />
      </StrictMode>,
    );
  } catch (error) {
    // Details stay in the developer console; the UI never shows file paths,
    // stack traces or storage internals.
    console.error('CajaTi POS no pudo inicializar el almacenamiento local.', error);
    root.render(
      <BootstrapScreen error="No se pudo inicializar el almacenamiento local de este dispositivo." />,
    );
  }
}

void start();
