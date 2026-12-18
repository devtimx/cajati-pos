import {
  ArrowRightLeft,
  Banknote,
  Check,
  CreditCard,
  HandCoins,
  LoaderCircle,
  Percent,
  ShieldCheck,
  Ticket,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Customer, PaymentMethod } from '../../core/domain/entities';
import { formatCents } from '../../core/domain/money';
import { isAppError } from '../../core/domain/errors';
import type { LoginUserSummary } from '../../core/use-cases/users/list-login-users';
import { appContainer } from '../composition-root';
import { centsToInput, parseMoneyInput } from '../lib/money-input';
import { paymentMethodLabel } from '../lib/format';
import { usePosStore } from '../store/pos-store';
import { useSessionStore } from '../store/session-store';

type NonCashMethod = Exclude<PaymentMethod, 'CASH'>;

const PAYMENT_METHODS: Array<{ id: PaymentMethod; icon: LucideIcon }> = [
  { id: 'CASH', icon: Banknote },
  { id: 'CARD', icon: CreditCard },
  { id: 'TRANSFER', icon: ArrowRightLeft },
  { id: 'VOUCHER', icon: Ticket },
  { id: 'CREDIT', icon: HandCoins },
];

const NON_CASH_METHODS = PAYMENT_METHODS.filter(
  (method): method is { id: NonCashMethod; icon: LucideIcon } => method.id !== 'CASH',
);

interface PaymentModalProps {
  totalCents: number;
  discountCents: number;
  globalDiscountCents: number;
  shiftId: string;
  onClose: () => void;
}

function MethodButton({
  id,
  icon: Icon,
  selected,
  onClick,
}: {
  id: PaymentMethod;
  icon: LucideIcon;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={[
        'flex min-h-20 flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-3 text-[11px] font-semibold transition-colors',
        selected
          ? 'border-accent/70 bg-accent/10 text-accent'
          : 'border-line bg-panel-soft/50 text-muted hover:border-line hover:bg-panel-soft hover:text-ink',
      ].join(' ')}
    >
      <Icon size={20} aria-hidden="true" />
      {paymentMethodLabel(id)}
    </button>
  );
}

export function PaymentModal({
  totalCents,
  discountCents,
  globalDiscountCents,
  shiftId,
  onClose,
}: PaymentModalProps) {
  const idempotencyKey = useRef(crypto.randomUUID()).current;
  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [split, setSplit] = useState(false);
  const [secondMethod, setSecondMethod] = useState<NonCashMethod>('CARD');
  const initialSplitCash = Math.min(
    Math.max(100, Math.round(totalCents / 2 / 100) * 100),
    Math.max(100, totalCents - 100),
  );
  const [splitCashInput, setSplitCashInput] = useState(centsToInput(initialSplitCash));
  const [cashReceivedInput, setCashReceivedInput] = useState(centsToInput(totalCents));
  const [reference, setReference] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [authorizers, setAuthorizers] = useState<LoginUserSummary[]>([]);
  const [authorizerUserId, setAuthorizerUserId] = useState('');
  const [authorizerPin, setAuthorizerPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasDiscount = discountCents > 0;

  useEffect(() => {
    let active = true;
    appContainer.customers
      .list()
      .then((items) => {
        if (active) {
          setCustomers(items);
        }
      })
      .catch(() => {
        if (active) {
          setError('No se pudieron cargar los clientes.');
        }
      });
    appContainer.listLoginUsers
      .execute()
      .then((items) => {
        if (active) {
          setAuthorizers(
            items.filter((item) => item.role === 'ADMIN' || item.role === 'SUPERVISOR'),
          );
        }
      })
      .catch(() => {
        if (active) {
          setError('No se pudieron cargar los autorizadores.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const splitCashCents = parseMoneyInput(splitCashInput) ?? 0;
  const cashAppliedCents = split
    ? Math.min(Math.max(splitCashCents, 0), totalCents)
    : method === 'CASH'
      ? totalCents
      : 0;
  const cashReceivedCents = parseMoneyInput(cashReceivedInput);
  const changeCents =
    cashAppliedCents > 0 && cashReceivedCents !== null
      ? Math.max(0, cashReceivedCents - cashAppliedCents)
      : 0;
  const selectedCustomer = customers.find((customer) => customer.id === customerId) ?? null;
  const secondPaymentCents = Math.max(0, totalCents - cashAppliedCents);
  const nonCashMethod = split ? secondMethod : method === 'CASH' ? null : method;
  const requiresCustomer =
    nonCashMethod === 'CREDIT' && (split ? secondPaymentCents > 0 : totalCents > 0);
  const creditCents = requiresCustomer ? (split ? secondPaymentCents : totalCents) : 0;

  const splitIsValid =
    !split || (totalCents >= 200 && splitCashCents > 0 && splitCashCents < totalCents);
  const cashIsValid =
    cashAppliedCents <= 0 || (cashReceivedCents !== null && cashReceivedCents >= cashAppliedCents);
  const creditIsValid =
    !requiresCustomer ||
    (selectedCustomer !== null &&
      selectedCustomer.currentDebtCents + creditCents <= selectedCustomer.creditLimitCents);
  const discountAuthorizationValid =
    !hasDiscount ||
    (authorizerUserId.length > 0 && /^\d{4,6}$/.test(authorizerPin));
  const canSubmit =
    splitIsValid &&
    cashIsValid &&
    creditIsValid &&
    discountAuthorizationValid &&
    !submitting;

  const cashSuggestions = useMemo(() => {
    if (cashAppliedCents <= 0) {
      return [];
    }
    const roundedToFifty = Math.ceil(cashAppliedCents / 5_000) * 5_000;
    return [...new Set([cashAppliedCents, roundedToFifty, 10_000, 20_000, 50_000])]
      .filter((amount) => amount >= cashAppliedCents)
      .slice(0, 4);
  }, [cashAppliedCents]);

  const chooseMethod = (nextMethod: PaymentMethod) => {
    setMethod(nextMethod);
    setError(null);
    if (nextMethod === 'CASH') {
      setCashReceivedInput(centsToInput(totalCents));
    }
  };

  const toggleSplit = () => {
    const next = !split;
    setSplit(next);
    setError(null);
    if (next) {
      setCashReceivedInput(centsToInput(initialSplitCash));
    } else {
      setCashReceivedInput(centsToInput(totalCents));
    }
  };

  const updateSplitCash = (value: string) => {
    setSplitCashInput(value);
    const nextCash = parseMoneyInput(value) ?? 0;
    const currentReceived = parseMoneyInput(cashReceivedInput) ?? 0;
    if (currentReceived < nextCash) {
      setCashReceivedInput(value);
    }
  };

  const buildPayments = () => {
    if (split) {
      const payments: Array<{ method: PaymentMethod; amountCents: number; reference?: string }> = [];
      if (cashAppliedCents > 0) {
        payments.push({ method: 'CASH', amountCents: cashAppliedCents });
      }
      if (secondPaymentCents > 0) {
        payments.push({
          method: secondMethod,
          amountCents: secondPaymentCents,
          reference: reference.trim() || undefined,
        });
      }
      return payments;
    }

    return [
      {
        method,
        amountCents: totalCents,
        reference: method === 'CASH' ? undefined : reference.trim() || undefined,
      },
    ];
  };

  const submit = async () => {
    const state = usePosStore.getState();
    const sessionUser = useSessionStore.getState().user;
    if (!canSubmit || state.cart.length === 0 || !sessionUser) {
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await appContainer.checkout.execute({
        idempotencyKey,
        shiftId,
        userId: sessionUser.id,
        customerId: requiresCustomer ? customerId : undefined,
        lines: state.cart.map((entry) => ({
          productId: entry.product.id,
          quantity: entry.quantity,
          discountCents: entry.discountCents,
        })),
        globalDiscountCents,
        payments: buildPayments(),
        cashTenderedCents: cashAppliedCents > 0 ? (cashReceivedCents ?? 0) : 0,
        ...(hasDiscount
          ? {
              authorizerUserId,
              authorizerPin,
            }
          : {}),
      });
      usePosStore.getState().recordSale(result.sale);
    } catch (caught) {
      setError(
        isAppError(caught)
          ? caught.message
          : caught instanceof Error
            ? caught.message
            : 'No se pudo completar la venta.',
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
        aria-labelledby="payment-title"
        className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-y-auto rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-accent">
              Cobro de ticket
            </p>
            <h2 id="payment-title" className="mt-1 text-xl font-bold tracking-tight text-ink">
              {formatCents(totalCents)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar cobro"
            disabled={submitting}
            className="rounded-xl p-2.5 text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
          >
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <div className="grid flex-1 gap-5 px-5 py-5 sm:px-6 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="min-w-0">
            {hasDiscount && (
              <div className="mb-5 rounded-2xl border border-warning/30 bg-warning/5 p-4">
                <div className="flex items-start gap-2">
                  <Percent size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
                  <div>
                    <p className="text-xs font-bold text-ink">Descuento aplicado</p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Total descontado: <span className="tabular font-bold text-warning">{formatCents(discountCents)}</span>
                      {globalDiscountCents > 0
                        ? ` (incluye descuento global de ${formatCents(globalDiscountCents)})`
                        : ''}
                      . Requiere autorización de un supervisor o administrador activo.
                    </p>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <label>
                    <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                      Autoriza
                    </span>
                    <select
                      value={authorizerUserId}
                      onChange={(event) => {
                        setAuthorizerUserId(event.target.value);
                        setError(null);
                      }}
                      disabled={submitting}
                      className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
                    >
                      <option value="">Selecciona supervisor</option>
                      {authorizers.map((authorizer) => (
                        <option key={authorizer.id} value={authorizer.id}>
                          {authorizer.name} ({authorizer.role === 'ADMIN' ? 'Administrador' : 'Supervisor'})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                      PIN del autorizador
                    </span>
                    <input
                      type="password"
                      inputMode="numeric"
                      autoComplete="off"
                      value={authorizerPin}
                      disabled={submitting}
                      maxLength={6}
                      onChange={(event) => {
                        setAuthorizerPin(event.target.value.replace(/\D/g, '').slice(0, 6));
                        setError(null);
                      }}
                      className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm font-bold tracking-[0.3em] text-ink outline-none focus:border-accent/70"
                    />
                  </label>
                </div>
                {authorizers.length === 0 && (
                  <p className="mt-2 text-[11px] font-semibold text-danger">
                    No hay supervisores o administradores activos para autorizar el descuento.
                  </p>
                )}
                <p className="mt-2 flex items-center gap-1.5 text-[10px] text-subtle">
                  <ShieldCheck size={12} aria-hidden="true" />
                  La autorización se valida en el servidor local con bloqueo por intentos fallidos y queda auditada.
                </p>
              </div>
            )}
            <fieldset disabled={submitting}>
              <legend className="text-xs font-bold uppercase tracking-[0.16em] text-muted">
                Forma de pago
              </legend>
              <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                {PAYMENT_METHODS.map((paymentMethod) => (
                  <MethodButton
                    key={paymentMethod.id}
                    id={paymentMethod.id}
                    icon={paymentMethod.icon}
                    selected={!split && method === paymentMethod.id}
                    onClick={() => {
                      setSplit(false);
                      chooseMethod(paymentMethod.id);
                    }}
                  />
                ))}
              </div>

              {method === 'CASH' && !split && (
                <div className="mt-5 rounded-2xl border border-line bg-panel-soft/40 p-4">
                  <label
                    htmlFor="cash-received"
                    className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
                  >
                    Efectivo recibido
                  </label>
                  <div className="relative mt-2">
                    <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">
                      $
                    </span>
                    <input
                      id="cash-received"
                      value={cashReceivedInput}
                      onChange={(event) => setCashReceivedInput(event.target.value)}
                      inputMode="decimal"
                      autoComplete="off"
                      autoFocus
                      className="tabular h-14 w-full rounded-xl border border-line bg-canvas pl-8 pr-4 text-right text-xl font-bold text-ink outline-none transition-colors focus:border-accent/70"
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {cashSuggestions.map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        onClick={() => setCashReceivedInput(centsToInput(amount))}
                        className="rounded-full border border-line bg-panel px-3 py-1.5 text-[11px] font-semibold text-muted transition-colors hover:border-accent/50 hover:text-accent"
                      >
                        {amount === cashAppliedCents ? 'Exacto' : formatCents(amount)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between gap-4 rounded-2xl border border-line bg-panel-soft/30 px-4 py-3">
                <div>
                  <p className="text-xs font-semibold text-ink">Pago mixto</p>
                  <p className="mt-0.5 text-[10px] text-muted">
                    Combina efectivo con otro método.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={split}
                  disabled={totalCents < 200 || submitting}
                  onClick={toggleSplit}
                  className={[
                    'relative h-7 w-12 rounded-full border transition-colors disabled:opacity-40',
                    split ? 'border-accent bg-accent' : 'border-line bg-canvas',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'absolute top-0.5 h-5 w-5 rounded-full transition-all',
                      split ? 'left-6 bg-canvas' : 'left-1 bg-muted',
                    ].join(' ')}
                    aria-hidden="true"
                  />
                  <span className="sr-only">
                    {split ? 'Desactivar pago mixto' : 'Activar pago mixto'}
                  </span>
                </button>
              </div>

              {split && (
                <div className="mt-3 rounded-2xl border border-line bg-panel-soft/40 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="split-cash"
                        className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted"
                      >
                        Efectivo aplicado
                      </label>
                      <div className="relative mt-1.5">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">
                          $
                        </span>
                        <input
                          id="split-cash"
                          value={splitCashInput}
                          onChange={(event) => updateSplitCash(event.target.value)}
                          inputMode="decimal"
                          className="tabular h-11 w-full rounded-xl border border-line bg-canvas pl-7 pr-3 text-right text-sm font-bold text-ink outline-none focus:border-accent/70"
                        />
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="split-cash-received"
                        className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted"
                      >
                        Efectivo recibido
                      </label>
                      <div className="relative mt-1.5">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">
                          $
                        </span>
                        <input
                          id="split-cash-received"
                          value={cashReceivedInput}
                          onChange={(event) => setCashReceivedInput(event.target.value)}
                          inputMode="decimal"
                          className="tabular h-11 w-full rounded-xl border border-line bg-canvas pl-7 pr-3 text-right text-sm font-bold text-ink outline-none focus:border-accent/70"
                        />
                      </div>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] text-muted">
                    Resto con otro método: <span className="tabular font-bold text-ink">{formatCents(secondPaymentCents)}</span>
                  </p>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {NON_CASH_METHODS.map((paymentMethod) => (
                      <MethodButton
                        key={paymentMethod.id}
                        id={paymentMethod.id}
                        icon={paymentMethod.icon}
                        selected={secondMethod === paymentMethod.id}
                        onClick={() => {
                          setSecondMethod(paymentMethod.id);
                          setError(null);
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {nonCashMethod && nonCashMethod !== 'CREDIT' && (
                <div className="mt-4">
                  <label
                    htmlFor="payment-reference"
                    className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
                  >
                    Referencia <span className="font-medium normal-case tracking-normal text-subtle">(opcional)</span>
                  </label>
                  <input
                    id="payment-reference"
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    maxLength={120}
                    placeholder="Autorización, folio o terminal"
                    className="mt-1.5 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
                  />
                </div>
              )}

              {requiresCustomer && (
                <div className="mt-4 rounded-2xl border border-warning/30 bg-warning/5 p-4">
                  <label
                    htmlFor="credit-customer"
                    className="text-[11px] font-bold uppercase tracking-[0.14em] text-warning"
                  >
                    Cliente para crédito
                  </label>
                  <select
                    id="credit-customer"
                    value={customerId}
                    onChange={(event) => setCustomerId(event.target.value)}
                    className="mt-1.5 h-11 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none focus:border-accent/70"
                  >
                    <option value="">Selecciona un cliente</option>
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                  {selectedCustomer && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted">
                      <span>
                        Saldo: {formatCents(selectedCustomer.currentDebtCents)} · Límite:{' '}
                        {formatCents(selectedCustomer.creditLimitCents)}
                      </span>
                      <span className="tabular font-bold text-ink">
                        Crédito: {formatCents(creditCents)}
                      </span>
                    </div>
                  )}
                  {selectedCustomer &&
                    selectedCustomer.currentDebtCents + creditCents >
                      selectedCustomer.creditLimitCents && (
                      <p className="mt-2 text-[11px] font-semibold text-danger">
                        El cliente no tiene crédito suficiente para este ticket.
                      </p>
                    )}
                </div>
              )}

              {!cashIsValid && (
                <p className="mt-3 text-xs font-semibold text-danger">
                  El efectivo recibido debe cubrir al menos {formatCents(cashAppliedCents)}.
                </p>
              )}
              {!splitIsValid && split && (
                <p className="mt-3 text-xs font-semibold text-danger">
                  En pago mixto, el efectivo aplicado debe ser mayor a cero y menor al total.
                </p>
              )}
              {error && (
                <div
                  role="alert"
                  className="mt-3 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs font-medium leading-5 text-danger"
                >
                  {error}
                </div>
              )}
            </fieldset>
          </div>

          <aside className="flex flex-col rounded-2xl border border-line bg-panel-soft/35 p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted">Resumen</p>
            <div className="mt-3 space-y-2 text-sm">
              {discountCents > 0 && (
                <div className="flex justify-between gap-3">
                  <span className="text-muted">Descuento</span>
                  <span className="tabular font-semibold text-warning">
                    − {formatCents(discountCents)}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-3">
                <span className="text-muted">Total a cobrar</span>
                <span className="tabular font-bold text-ink">{formatCents(totalCents)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">Efectivo aplicado</span>
                <span className="tabular text-ink">{formatCents(cashAppliedCents)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-muted">{split ? paymentMethodLabel(secondMethod) : 'Otro método'}</span>
                <span className="tabular text-ink">
                  {formatCents(split ? secondPaymentCents : method === 'CASH' ? 0 : totalCents)}
                </span>
              </div>
              {cashAppliedCents > 0 && (
                <>
                  <div className="flex justify-between gap-3 border-t border-line pt-2">
                    <span className="text-muted">Recibido</span>
                    <span className="tabular text-ink">
                      {cashReceivedCents === null ? '—' : formatCents(cashReceivedCents)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted">Cambio</span>
                    <span className="tabular font-bold text-accent">{formatCents(changeCents)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="mt-auto pt-6">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!canSubmit}
                className="flex h-14 min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-4 text-sm font-bold text-canvas transition-colors hover:bg-[#34d36f] disabled:cursor-not-allowed disabled:bg-panel disabled:text-subtle"
              >
                {submitting ? (
                  <>
                    <LoaderCircle size={17} className="animate-spin" aria-hidden="true" />
                    Procesando…
                  </>
                ) : (
                  <>
                    <Check size={17} aria-hidden="true" />
                    Confirmar cobro
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="mt-2 h-11 w-full rounded-xl border border-line text-xs font-semibold text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
              >
                Cancelar
              </button>
              <p className="mt-3 text-center text-[10px] leading-4 text-subtle">
                Se guardará una llave de idempotencia para evitar tickets duplicados.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
