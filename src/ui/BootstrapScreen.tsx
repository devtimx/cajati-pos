import { AlertTriangle, LoaderCircle } from 'lucide-react';

interface BootstrapScreenProps {
  error?: string | null;
}

/**
 * Full-screen state shown while the platform database is being resolved.
 * Persistent backends fail loudly here instead of silently starting empty.
 */
export function BootstrapScreen({ error }: BootstrapScreenProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-md rounded-[28px] border border-line bg-panel p-7 text-center shadow-[var(--shadow-panel)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/10 text-accent">
          {error ? (
            <AlertTriangle size={22} aria-hidden="true" />
          ) : (
            <LoaderCircle size={22} className="animate-spin" aria-hidden="true" />
          )}
        </div>

        <h1 className="mt-4 text-lg font-bold tracking-tight text-ink">
          {error ? 'No se pudo abrir la base de datos' : 'Preparando CajaTi POS'}
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          {error ??
            'Abriendo el almacenamiento local y verificando el esquema. Esto solo toma un momento.'}
        </p>

        {error && (
          <p className="mt-4 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-left text-[11px] leading-5 text-danger">
            Revisa la consola para más detalles. Si el problema persiste, no continúes vendiendo
            hasta recuperar el acceso a tus datos.
          </p>
        )}
      </div>
    </div>
  );
}
