import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { usePosStore } from '../store/pos-store';

const TONE_STYLES = {
  success: {
    icon: CircleCheck,
    className: 'border-accent/40 bg-[#0b2418] text-accent',
  },
  error: {
    icon: CircleAlert,
    className: 'border-danger/40 bg-[#2a1217] text-danger',
  },
  info: {
    icon: Info,
    className: 'border-line bg-elevated text-ink',
  },
} as const;

export function NoticeToast() {
  const notice = usePosStore((state) => state.notice);
  const clearNotice = usePosStore((state) => state.clearNotice);

  if (!notice) {
    return null;
  }

  const tone = TONE_STYLES[notice.tone];
  const Icon = tone.icon;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[80] flex w-[min(92vw,30rem)] -translate-x-1/2 items-start gap-3 rounded-2xl border px-4 py-3 shadow-2xl lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0"
      style={{ backgroundColor: 'var(--color-panel)' }}
    >
      <span className={`mt-0.5 rounded-full border p-1.5 ${tone.className}`}>
        <Icon size={16} aria-hidden="true" />
      </span>
      <p className="flex-1 text-sm font-medium leading-5 text-ink">{notice.message}</p>
      <button
        type="button"
        aria-label="Cerrar notificación"
        onClick={() => clearNotice(notice.id)}
        className="rounded-lg p-1 text-muted transition-colors hover:bg-panel-soft hover:text-ink"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
