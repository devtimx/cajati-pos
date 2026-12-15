import { X } from 'lucide-react';
import type { ReactNode } from 'react';

interface ModalShellProps {
  title: string;
  eyebrow: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

/** Shared dark-theme modal used by the administrative modules. */
export function ModalShell({ title, eyebrow, onClose, children, wide = false }: ModalShellProps) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={[
          'max-h-[94dvh] w-full overflow-y-auto rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]',
          wide ? 'max-w-3xl' : 'max-w-xl',
        ].join(' ')}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-accent">{eyebrow}</p>
            <h2 className="mt-0.5 text-lg font-bold tracking-tight text-ink">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-xl p-2 text-muted transition-colors hover:bg-panel-soft hover:text-ink"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="px-5 py-5">{children}</div>
      </div>
    </div>
  );
}
