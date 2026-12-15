import { ArrowDownToLine, ArrowUpFromLine, LoaderCircle, ReceiptText, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { isAppError } from '../../../core/domain/errors';
import { formatCents } from '../../../core/domain/money';
import type { User } from '../../../core/domain/entities';
import { appContainer } from '../../composition-root';
import { useEscapeKey } from '../../hooks/use-escape-key';
import { parseMoneyInput } from '../../lib/money-input';

export type CashMovementKind = 'WITHDRAWAL' | 'DEPOSIT' | 'EXPENSE';

interface CashMovementModalProps {
  type: CashMovementKind;
  shiftId: string;
  userId: string;
  availableCashCents: number;
  onClose: () => void;
  onSaved: () => void;
}

const CONFIG: Record<
  CashMovementKind,
  { title: string; eyebrow: string; description: string; icon: typeof ArrowUpFromLine; submit: string }
> = {
  WITHDRAWAL: {
    title: 'Retiro de efectivo',
    eyebrow: 'Salida de caja',
    description: 'Registra un retiro parcial de seguridad. El efectivo esperado se reducirá.',
    icon: ArrowUpFromLine,
    submit: 'Registrar retiro',
  },
  DEPOSIT: {
    title: 'Depósito de efectivo',
    eyebrow: 'Entrada de caja',
    description: 'Agrega efectivo a la caja por un concepto ajeno a las ventas.',
    icon: ArrowDownToLine,
    submit: 'Registrar depósito',
  },
  EXPENSE: {
    title: 'Gasto de caja',
    eyebrow: 'Salida de caja',
    description: 'Pago en efectivo a proveedor o gasto operativo. El motivo es obligatorio.',
    icon: ReceiptText,
    submit: 'Registrar gasto',
  },
};

export function CashMovementModal({
  type,
  shiftId,
  userId,
  availableCashCents,
  onClose,
  onSaved,
}: CashMovementModalProps) {
  const config = CONFIG[type];
  const Icon = config.icon;
  const [amountInput, setAmountInput] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authorizers, setAuthorizers] = useState<User[]>([]);
  const [authorizerUserId, setAuthorizerUserId] = useState('');
  const [authorizerPin, setAuthorizerPin] = useState('');

  const requiresAuthorization = type !== 'DEPOSIT';
  const selectedAuthorizer =
    authorizers.find((candidate) => candidate.id === authorizerUserId) ?? null;

  useEffect(() => {
    if (!requiresAuthorization) {
      return;
    }
    let active = true;
    appContainer.users
      .list()
      .then((items) => {
        if (!active) {
          return;
        }
        const eligible = items.filter(
          (candidate) => candidate.active && (candidate.role === 'ADMIN' || candidate.role === 'SUPERVISOR'),
        );
        setAuthorizers(eligible);
        setAuthorizerUserId((current) => current || eligible[0]?.id || '');
      })
      .catch(() => {
        if (active) {
          setError('No se pudieron cargar los supervisores.');
        }
      });
    return () => {
      active = false;
    };
  }, [requiresAuthorization]);

  const amountCents = parseMoneyInput(amountInput);
  const requiresNotes = type === 'EXPENSE';
  const exceedsAvailable =
    type !== 'DEPOSIT' && amountCents !== null && amountCents > availableCashCents;
  const authorizationComplete =
    !requiresAuthorization || (authorizerUserId !== '' && /^\d{4,6}$/.test(authorizerPin));
  const canSubmit =
    !submitting &&
    amountCents !== null &&
    amountCents > 0 &&
    !exceedsAvailable &&
    authorizationComplete &&
    (!requiresNotes || notes.trim().length > 0);

  useEscapeKey(!submitting, onClose);

  const submit = async () => {
    if (!canSubmit || amountCents === null) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await appContainer.registerCashMovement.execute({
        shiftId,
        userId,
        type,
        amountCents,
        notes: notes.trim() || undefined,
        authorizerUserId: requiresAuthorization ? authorizerUserId : undefined,
        authorizerPin: requiresAuthorization ? authorizerPin : undefined,
      });
      onSaved();
      onClose();
    } catch (caught) {
      setError(
        isAppError(caught)
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'No se pudo registrar el movimiento.',
      );
    } finally {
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
        aria-labelledby="cash-movement-title"
        className="w-full max-w-md rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent/10 text-accent">
              <Icon size={19} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-subtle">
                {config.eyebrow}
              </p>
              <h2 id="cash-movement-title" className="mt-0.5 text-lg font-bold tracking-tight text-ink">
                {config.title}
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
          <p className="text-xs leading-5 text-muted">{config.description}</p>

          {type !== 'DEPOSIT' && (
            <p className="rounded-xl border border-line bg-panel-soft/40 px-3 py-2 text-[11px] text-muted">
              Efectivo disponible:{' '}
              <span className="tabular font-bold text-ink">{formatCents(availableCashCents)}</span>
            </p>
          )}

          <div>
            <label
              htmlFor="cash-movement-amount"
              className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Importe
            </label>
            <div className="relative mt-1.5">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">
                $
              </span>
              <input
                id="cash-movement-amount"
                value={amountInput}
                onChange={(event) => {
                  setAmountInput(event.target.value);
                  setError(null);
                }}
                inputMode="decimal"
                autoComplete="off"
                autoFocus
                placeholder="0.00"
                className="tabular h-14 w-full rounded-xl border border-line bg-canvas pl-8 pr-4 text-right text-xl font-bold text-ink outline-none transition-colors placeholder:text-subtle focus:border-accent/70"
              />
            </div>
            {amountCents !== null && amountCents > 0 && (
              <p className="mt-1 text-right text-[10px] text-subtle">{formatCents(amountCents)}</p>
            )}
            {exceedsAvailable && (
              <p className="mt-1.5 text-[11px] font-semibold text-danger">
                El importe excede el efectivo disponible.
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="cash-movement-notes"
              className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
            >
              Motivo {requiresNotes ? <span className="text-danger">*</span> : '(opcional)'}
            </label>
            <textarea
              id="cash-movement-notes"
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value);
                setError(null);
              }}
              rows={2}
              maxLength={300}
              placeholder={requiresNotes ? 'Ej. Pago a proveedor de pan' : 'Ej. Retiro de seguridad'}
              className="mt-1.5 w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
            />
          </div>

          {requiresAuthorization && (
            <div className="rounded-2xl border border-warning/30 bg-warning/5 p-4">
              <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-warning">
                <ShieldCheck size={14} aria-hidden="true" />
                Autorización requerida
              </p>
              <p className="mt-1 text-[11px] leading-4 text-muted">
                Un supervisor o administrador debe autorizar este movimiento con su PIN.
              </p>
              <label
                htmlFor="cash-authorizer"
                className="mt-3 block text-[10px] font-bold uppercase tracking-[0.12em] text-muted"
              >
                Autoriza
              </label>
              <select
                id="cash-authorizer"
                value={authorizerUserId}
                onChange={(event) => {
                  setAuthorizerUserId(event.target.value);
                  setAuthorizerPin('');
                  setError(null);
                }}
                className="mt-1.5 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
              >
                {authorizers.length === 0 ? (
                  <option value="">Sin supervisores activos</option>
                ) : (
                  authorizers.map((authorizer) => (
                    <option key={authorizer.id} value={authorizer.id}>
                      {authorizer.name} ·{' '}
                      {authorizer.role === 'ADMIN' ? 'Administrador' : 'Supervisor'}
                    </option>
                  ))
                )}
              </select>
              <label
                htmlFor="cash-authorizer-pin"
                className="mt-3 block text-[10px] font-bold uppercase tracking-[0.12em] text-muted"
              >
                PIN {selectedAuthorizer ? `de ${selectedAuthorizer.name.split(' ')[0]}` : ''}
              </label>
              <input
                id="cash-authorizer-pin"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={authorizerPin}
                maxLength={6}
                onChange={(event) => {
                  setAuthorizerPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                className="tabular mt-1.5 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-center text-base font-bold tracking-[0.4em] text-ink outline-none focus:border-accent/70"
              />
            </div>
          )}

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
            className="flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-accent text-xs font-bold text-canvas transition-colors hover:bg-[#34d36f] disabled:cursor-not-allowed disabled:bg-panel-soft disabled:text-subtle"
          >
            {submitting ? (
              <>
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                Guardando…
              </>
            ) : (
              config.submit
            )}
          </button>
        </footer>
      </div>
    </div>
  );
}
