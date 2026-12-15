import { Lock, LoaderCircle, X } from 'lucide-react';
import { useState } from 'react';
import { isAppError } from '../../../core/domain/errors';
import { formatCents } from '../../../core/domain/money';
import type { CloseShiftResult } from '../../../core/use-cases/shifts/close-shift';
import { appContainer } from '../../composition-root';
import { useEscapeKey } from '../../hooks/use-escape-key';
import { parseMoneyInput } from '../../lib/money-input';

interface CloseShiftModalProps {
  shiftId: string;
  userId: string;
  onClose: () => void;
  onClosed: (result: CloseShiftResult) => void;
}

export function CloseShiftModal({ shiftId, userId, onClose, onClosed }: CloseShiftModalProps) {
  const [declaredInput, setDeclaredInput] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const declaredCents = parseMoneyInput(declaredInput);
  const canSubmit = !submitting && declaredCents !== null;

  useEscapeKey(!submitting, onClose);

  const submit = async () => {
    if (!canSubmit || declaredCents === null) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await appContainer.closeShift.execute({
        shiftId,
        userId,
        declaredCashCents: declaredCents,
        notes: notes.trim() || undefined,
      });
      onClosed(result);
    } catch (caught) {
      setError(
        isAppError(caught)
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'No se pudo cerrar el turno.',
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="close-shift-title"
        className="w-full max-w-md rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-danger/10 text-danger">
              <Lock size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-subtle">
                Corte Z · conteo ciego
              </p>
              <h2 id="close-shift-title" className="mt-0.5 text-lg font-bold tracking-tight text-ink">
                Cerrar turno
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar"
            className="rounded-xl p-2 text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="space-y-4 px-5 py-5 sm:px-6">
          <p className="text-xs leading-5 text-muted">
            Cuenta físicamente el efectivo de la caja y declara el total. Por seguridad no se
            muestra el esperado hasta confirmar. El cierre es definitivo y bloquea nuevas ventas en
            este turno.
          </p>

          <div>
            <label
              htmlFor="close-shift-declared"
              className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Efectivo contado
            </label>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">
                $
              </span>
              <input
                id="close-shift-declared"
                value={declaredInput}
                onChange={(event) => {
                  setDeclaredInput(event.target.value);
                  setError(null);
                }}
                inputMode="decimal"
                autoComplete="off"
                autoFocus
                placeholder="0.00"
                className="tabular h-14 w-full rounded-xl border border-line bg-canvas pl-8 pr-4 text-right text-xl font-bold text-ink outline-none transition-colors placeholder:text-subtle focus:border-accent/70"
              />
            </div>
            {declaredCents !== null && declaredCents > 0 && (
              <p className="mt-1 text-right text-[10px] text-subtle">{formatCents(declaredCents)}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="close-shift-notes"
              className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Notas (opcional)
            </label>
            <textarea
              id="close-shift-notes"
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value);
                setError(null);
              }}
              rows={2}
              maxLength={500}
              placeholder="Ej. Faltante revisado con supervisor"
              className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs font-medium leading-5 text-danger"
            >
              {error}
            </div>
          )}
        </div>

        <footer className="flex gap-2 border-t border-line px-5 py-4 sm:px-6">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-11 flex-1 rounded-xl border border-line text-xs font-semibold text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSubmit}
            className="flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-danger text-xs font-bold text-canvas transition-colors hover:bg-[#fb8b8b] disabled:cursor-not-allowed disabled:bg-panel-soft disabled:text-subtle"
          >
            {submitting ? (
              <>
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                Cerrando…
              </>
            ) : (
              'Confirmar cierre'
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}
