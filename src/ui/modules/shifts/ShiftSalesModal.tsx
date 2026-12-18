import {
  Ban,
  LoaderCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Sale, SaleReturn } from '../../../core/domain/entities';
import { isAppError } from '../../../core/domain/errors';
import { formatCents } from '../../../core/domain/money';
import {
  isSaleFullyReturned,
  returnedQuantityMilliByLine,
} from '../../../core/domain/returns';
import type { LoginUserSummary } from '../../../core/use-cases/users/list-login-users';
import { appContainer } from '../../composition-root';
import { useEscapeKey } from '../../hooks/use-escape-key';
import { formatDateTime, formatQuantity, formatTime, paymentMethodLabel, unitLabel } from '../../lib/format';

interface ShiftSalesModalProps {
  shiftId: string;
  userId: string;
  onClose: () => void;
  onCancelled: (sale: Sale) => void;
  onReturned: (sale: Sale, saleReturn: SaleReturn) => void;
}

type ActionMode = 'cancel' | 'return';

interface SaleDetail {
  sale: Sale;
  returns: SaleReturn[];
}

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

function folioLabel(folio: number): string {
  return `#${folio.toString().padStart(6, '0')}`;
}

export function ShiftSalesModal({
  shiftId,
  userId,
  onClose,
  onCancelled,
  onReturned,
}: ShiftSalesModalProps) {
  const [sales, setSales] = useState<Sale[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authorizers, setAuthorizers] = useState<LoginUserSummary[]>([]);
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [mode, setMode] = useState<ActionMode | null>(null);
  const [lookupInput, setLookupInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [openingSaleId, setOpeningSaleId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>({});
  const [authorizerUserId, setAuthorizerUserId] = useState('');
  const [authorizerPin, setAuthorizerPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadSales = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const next = await appContainer.listShiftSales.execute({ shiftId, userId });
      setSales(next);
    } catch (caught) {
      setLoadError(errorMessage(caught, 'No se pudieron cargar las ventas del turno.'));
    } finally {
      setLoading(false);
    }
  }, [shiftId, userId]);

  useEffect(() => {
    void loadSales();
  }, [loadSales]);

  useEffect(() => {
    let active = true;
    appContainer.listLoginUsers
      .execute()
      .then((items) => {
        if (active) {
          setAuthorizers(
            items.filter((item) => item.role === 'ADMIN' || item.role === 'SUPERVISOR'),
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEscapeKey(!submitting, () => {
    if (detail) {
      setDetail(null);
      setMode(null);
      setFormError(null);
      return;
    }
    onClose();
  });

  const resetForm = () => {
    setReason('');
    setReturnQuantities({});
    setAuthorizerUserId('');
    setAuthorizerPin('');
    setFormError(null);
  };

  const openAction = async (sale: Sale, action: ActionMode) => {
    if (openingSaleId || submitting) {
      return;
    }
    setOpeningSaleId(sale.id);
    setLoadError(null);
    resetForm();
    try {
      const result = await appContainer.lookupSale.execute({
        folio: sale.folio,
        shiftId,
        userId,
      });
      setDetail(result);
      setMode(action);
    } catch (caught) {
      setLoadError(errorMessage(caught, 'No se pudo consultar la venta.'));
    } finally {
      setOpeningSaleId(null);
    }
  };

  const lookupByFolio = async () => {
    if (lookupBusy || submitting) {
      return;
    }
    const folio = Number(lookupInput.trim());
    if (!Number.isInteger(folio) || folio <= 0) {
      setLookupError('Ingresa un folio numérico válido.');
      return;
    }
    setLookupBusy(true);
    setLookupError(null);
    resetForm();
    try {
      const result = await appContainer.lookupSale.execute({ folio, shiftId, userId });
      setDetail(result);
      setMode(null);
    } catch (caught) {
      setDetail(null);
      setLookupError(errorMessage(caught, 'No se pudo buscar la venta por folio.'));
    } finally {
      setLookupBusy(false);
    }
  };

  const closeDetail = () => {
    if (submitting) {
      return;
    }
    setDetail(null);
    setMode(null);
    resetForm();
  };

  const returnedMilli = useMemo(
    () => (detail ? returnedQuantityMilliByLine(detail.returns) : new Map<string, number>()),
    [detail],
  );

  const fullyReturned = detail ? isSaleFullyReturned(detail.sale, detail.returns) : false;

  const canSubmitCancel =
    detail !== null &&
    mode === 'cancel' &&
    reason.trim().length >= 3 &&
    authorizerUserId.length > 0 &&
    /^\d{4,6}$/.test(authorizerPin) &&
    !submitting;

  const returnLines = useMemo(() => {
    if (!detail || mode !== 'return') {
      return [] as Array<{ saleLineId: string; quantity: number }>;
    }
    return detail.sale.lines.flatMap((line) => {
      const raw = (returnQuantities[line.id] ?? '').replace(',', '.').trim();
      if (!raw) {
        return [];
      }
      const quantity = Number(raw);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return [];
      }
      return [{ saleLineId: line.id, quantity }];
    });
  }, [detail, mode, returnQuantities]);

  const canSubmitReturn =
    detail !== null &&
    mode === 'return' &&
    !fullyReturned &&
    reason.trim().length >= 3 &&
    returnLines.length > 0 &&
    authorizerUserId.length > 0 &&
    /^\d{4,6}$/.test(authorizerPin) &&
    !submitting;

  const submitCancellation = async () => {
    if (!detail || !canSubmitCancel) {
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const cancelled = await appContainer.cancelSale.execute({
        saleId: detail.sale.id,
        shiftId,
        userId,
        reason: reason.trim(),
        authorizerUserId,
        authorizerPin,
      });
      resetForm();
      setDetail(null);
      setMode(null);
      onCancelled(cancelled);
    } catch (caught) {
      setFormError(errorMessage(caught, 'No se pudo cancelar la venta.'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitReturn = async () => {
    if (!detail || !canSubmitReturn) {
      return;
    }
    for (const line of detail.sale.lines) {
      const raw = (returnQuantities[line.id] ?? '').replace(',', '.').trim();
      if (!raw) {
        continue;
      }
      const quantity = Number(raw);
      const remaining = line.quantity - (returnedMilli.get(line.id) ?? 0) / 1_000;
      if (Number.isFinite(quantity) && quantity > remaining + 1e-9) {
        setFormError(
          `La cantidad de "${line.productNameSnapshot}" excede lo pendiente por devolver (${formatQuantity(remaining)}).`,
        );
        return;
      }
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const result = await appContainer.returnSale.execute({
        saleId: detail.sale.id,
        shiftId,
        userId,
        reason: reason.trim(),
        lines: returnLines,
        authorizerUserId,
        authorizerPin,
      });
      const sale = detail.sale;
      resetForm();
      setDetail(null);
      setMode(null);
      onReturned(sale, result.saleReturn);
    } catch (caught) {
      setFormError(errorMessage(caught, 'No se pudo registrar la devolución.'));
    } finally {
      setSubmitting(false);
    }
  };

  const authorizerFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <label>
        <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
          Autoriza
        </span>
        <select
          value={authorizerUserId}
          onChange={(event) => {
            setAuthorizerUserId(event.target.value);
            setFormError(null);
          }}
          disabled={submitting}
          aria-label="Supervisor que autoriza"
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
            setFormError(null);
          }}
          aria-label="PIN del autorizador"
          className="tabular mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm font-bold tracking-[0.3em] text-ink outline-none focus:border-accent/70"
        />
      </label>
    </div>
  );

  const authorizerWarning =
    authorizers.length === 0 ? (
      <p className="mt-2 text-[11px] font-semibold text-danger">
        No hay supervisores o administradores activos para autorizar la operación.
      </p>
    ) : null;

  const renderReturnsHistory = (returns: SaleReturn[]) => {
    if (returns.length === 0) {
      return null;
    }
    return (
      <div className="mt-4 rounded-2xl border border-line bg-panel-soft/40 p-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted">
          Devoluciones registradas ({returns.length})
        </p>
        <ul className="mt-2 space-y-2">
          {returns.map((entry) => (
            <li key={entry.id} className="rounded-xl border border-line bg-canvas/60 px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] font-semibold text-ink">
                  {formatDateTime(entry.createdAt)}
                </span>
                <span className="tabular text-xs font-bold text-warning">
                  {formatCents(entry.totalCents)}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] text-muted">
                {entry.items
                  .map(
                    (item) =>
                      `${formatQuantity(item.quantity)} ${unitLabel(item.unit)} × ${item.productNameSnapshot}`,
                  )
                  .join(' · ')}
              </p>
              <p className="mt-0.5 text-[10px] text-muted">
                {entry.payments
                  .map(
                    (payment) =>
                      `${paymentMethodLabel(payment.method)} ${formatCents(payment.amountCents)}`,
                  )
                  .join(' · ')}
              </p>
              <p className="mt-0.5 text-[10px] text-subtle">Motivo: {entry.reason}</p>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  const renderDetail = (current: SaleDetail) => {
    const { sale, returns } = current;
    const allReturns = returns;

    if (mode === 'cancel') {
      return (
        <div className="rounded-2xl border border-danger/30 bg-danger/5 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger">
              <Ban size={18} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-ink">
                Cancelar venta {folioLabel(sale.folio)}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                Se marca la venta como cancelada, se devuelve el stock de productos con inventario,
                se revierte la deuda a crédito y se reembolsa la porción en efectivo (
                {formatCents(
                  sale.payments
                    .filter((payment) => payment.method === 'CASH')
                    .reduce((total, payment) => total + payment.amountCents, 0),
                )}
                ). Total de la venta: {formatCents(sale.totalCents)}.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3">
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Motivo de cancelación
              </span>
              <input
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setFormError(null);
                }}
                disabled={submitting}
                maxLength={300}
                placeholder="Ej. Cobro duplicado o error de captura"
                aria-label="Motivo de cancelación"
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-subtle focus:border-danger/50"
              />
            </label>
            {authorizerFields}
          </div>
          {authorizerWarning}
          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs font-medium leading-5 text-danger"
            >
              {formError}
            </div>
          )}
          <p className="mt-2 flex items-center gap-1.5 text-[10px] text-subtle">
            <ShieldCheck size={12} aria-hidden="true" />
            La autorización se valida localmente con bloqueo por intentos fallidos y queda auditada.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void submitCancellation()}
              disabled={!canSubmitCancel}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-danger px-4 text-xs font-bold text-white transition-colors hover:bg-danger/90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? (
                <>
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                  Cancelando venta…
                </>
              ) : (
                'Confirmar cancelación'
              )}
            </button>
            <button
              type="button"
              onClick={() => setMode(null)}
              disabled={submitting}
              className="inline-flex h-11 items-center justify-center rounded-xl border border-line bg-panel px-4 text-xs font-semibold text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
            >
              Volver
            </button>
          </div>
        </div>
      );
    }

    if (mode === 'return') {
      return (
        <div className="rounded-2xl border border-warning/30 bg-warning/5 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning/10 text-warning">
              <Undo2 size={18} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-ink">
                Devolver productos de la venta {folioLabel(sale.folio)}
              </h3>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                Indica las cantidades a devolver. El reembolso se calcula proporcionalmente a la
                venta original y se reparte entre sus formas de pago; el stock regresa al Kardex.
                Total vendido: {formatCents(sale.totalCents)}.
              </p>
            </div>
          </div>

          {allReturns.length > 0 && renderReturnsHistory(allReturns)}

          <div className="mt-4 space-y-2">
            {sale.lines.map((line) => {
              const alreadyReturned = (returnedMilli.get(line.id) ?? 0) / 1_000;
              const remaining = Math.max(0, line.quantity - alreadyReturned);
              return (
                <div
                  key={line.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-ink">
                      {line.productNameSnapshot}
                    </p>
                    <p className="text-[10px] text-muted">
                      Vendido: {formatQuantity(line.quantity)} {unitLabel(line.unit)} ·{' '}
                      Devuelto: {formatQuantity(alreadyReturned)} · Disponible:{' '}
                      <span className="font-bold text-ink">
                        {formatQuantity(remaining)} {unitLabel(line.unit)}
                      </span>
                    </p>
                  </div>
                  <label className="shrink-0">
                    <span className="sr-only">Cantidad a devolver de {line.productNameSnapshot}</span>
                    <input
                      value={returnQuantities[line.id] ?? ''}
                      onChange={(event) => {
                        const value = event.target.value;
                        setReturnQuantities((current) => ({ ...current, [line.id]: value }));
                        setFormError(null);
                      }}
                      disabled={submitting || remaining <= 0}
                      inputMode="decimal"
                      placeholder="0"
                      aria-label={`Cantidad a devolver de ${line.productNameSnapshot}`}
                      className="tabular h-9 w-24 rounded-xl border border-line bg-canvas px-2 text-right text-sm font-bold text-ink outline-none placeholder:text-subtle focus:border-accent/70 disabled:opacity-40"
                    />
                  </label>
                </div>
              );
            })}
          </div>

          {fullyReturned && (
            <p className="mt-3 rounded-xl border border-line bg-panel px-3 py-2 text-[11px] text-muted">
              Esta venta ya fue devuelta por completo; no quedan cantidades disponibles.
            </p>
          )}

          <div className="mt-4 grid gap-3">
            <label>
              <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                Motivo de devolución
              </span>
              <input
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setFormError(null);
                }}
                disabled={submitting}
                maxLength={300}
                placeholder="Ej. Producto dañado o cliente cambió de opinión"
                aria-label="Motivo de devolución"
                className="mt-1 h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
              />
            </label>
            {authorizerFields}
          </div>
          {authorizerWarning}
          {formError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs font-medium leading-5 text-danger"
            >
              {formError}
            </div>
          )}
          <p className="mt-2 flex items-center gap-1.5 text-[10px] text-subtle">
            <ShieldCheck size={12} aria-hidden="true" />
            La devolución requiere autorización de supervisor y queda auditada.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void submitReturn()}
              disabled={!canSubmitReturn}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-bold text-canvas transition-colors hover:bg-[#34d36f] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? (
                <>
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                  Registrando devolución…
                </>
              ) : (
                'Confirmar devolución'
              )}
            </button>
            <button
              type="button"
              onClick={() => setMode(null)}
              disabled={submitting}
              className="inline-flex h-11 items-center justify-center rounded-xl border border-line bg-panel px-4 text-xs font-semibold text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
            >
              Volver
            </button>
          </div>
        </div>
      );
    }

    // Detail summary reached from the folio lookup.
    return (
      <div className="rounded-2xl border border-line bg-panel-soft/40 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-ink">Venta {folioLabel(sale.folio)}</h3>
              <span
                className={[
                  'rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em]',
                  sale.status === 'COMPLETED'
                    ? 'border-accent/30 bg-accent/10 text-accent'
                    : 'border-danger/30 bg-danger/10 text-danger',
                ].join(' ')}
              >
                {sale.status === 'COMPLETED' ? 'Completada' : 'Cancelada'}
              </span>
              {fullyReturned && sale.status === 'COMPLETED' && (
                <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-warning">
                  Devuelta por completo
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {formatDateTime(sale.createdAt)} · Turno {sale.shiftId.slice(-8).toUpperCase()}
            </p>
            <p className="mt-1 text-[11px] text-muted">
              {sale.lines
                .map(
                  (line) =>
                    `${formatQuantity(line.quantity)} ${unitLabel(line.unit)} × ${line.productNameSnapshot}`,
                )
                .join(' · ')}
            </p>
            <p className="mt-1 text-[11px] text-muted">
              {sale.payments
                .map(
                  (payment) =>
                    `${paymentMethodLabel(payment.method)} ${formatCents(payment.amountCents)}`,
                )
                .join(' · ')}
            </p>
            {sale.status === 'CANCELLED' && sale.cancellationReason && (
              <p className="mt-1 text-[10px] text-danger">Motivo: {sale.cancellationReason}</p>
            )}
          </div>
          <span className="tabular text-base font-bold text-ink">
            {formatCents(sale.totalCents)}
          </span>
        </div>

        {renderReturnsHistory(returns)}

        <div className="mt-4 flex flex-wrap gap-2">
          {sale.status === 'COMPLETED' && !fullyReturned && (
            <button
              type="button"
              onClick={() => {
                resetForm();
                setMode('return');
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-warning/40 bg-warning/10 px-3.5 text-[11px] font-bold text-warning transition-colors hover:bg-warning/15"
            >
              <Undo2 size={14} aria-hidden="true" />
              Devolver productos
            </button>
          )}
          {sale.status === 'COMPLETED' && returns.length === 0 && (
            <button
              type="button"
              onClick={() => {
                resetForm();
                setMode('cancel');
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-danger/30 bg-danger/5 px-3.5 text-[11px] font-bold text-danger transition-colors hover:bg-danger/10"
            >
              <Ban size={14} aria-hidden="true" />
              Cancelar venta
            </button>
          )}
          {sale.status === 'COMPLETED' && returns.length > 0 && (
            <p className="self-center text-[10px] text-muted">
              La venta tiene devoluciones parciales; ya no puede cancelarse por completo.
            </p>
          )}
          <button
            type="button"
            onClick={closeDetail}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-panel px-3.5 text-[11px] font-semibold text-muted transition-colors hover:bg-panel-soft hover:text-ink"
          >
            Volver
          </button>
        </div>
      </div>
    );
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
        aria-labelledby="shift-sales-title"
        className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]"
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-accent">
              Turno actual
            </p>
            <h2 id="shift-sales-title" className="mt-1 text-lg font-bold tracking-tight text-ink">
              Ventas del turno
            </h2>
            <p className="mt-1 text-[11px] text-muted">
              Cancela o devuelve productos con autorización de supervisor. También puedes buscar
              ventas de otros turnos por folio.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventas del turno"
            disabled={submitting}
            className="rounded-xl p-2.5 text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
          >
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
          {detail ? (
            renderDetail(detail)
          ) : (
            <>
              <div className="mb-4 rounded-2xl border border-line bg-panel-soft/30 p-3">
                <label htmlFor="lookup-folio" className="text-[10px] font-bold uppercase tracking-[0.12em] text-muted">
                  Buscar venta por folio (cualquier turno)
                </label>
                <div className="mt-1.5 flex gap-2">
                  <input
                    id="lookup-folio"
                    value={lookupInput}
                    onChange={(event) => {
                      setLookupInput(event.target.value);
                      setLookupError(null);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void lookupByFolio();
                      }
                    }}
                    inputMode="numeric"
                    placeholder="Ej. 12"
                    className="tabular h-10 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-sm text-ink outline-none placeholder:text-subtle focus:border-accent/70"
                  />
                  <button
                    type="button"
                    onClick={() => void lookupByFolio()}
                    disabled={lookupBusy}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-[11px] font-semibold text-ink transition-colors hover:bg-panel-soft disabled:opacity-40"
                  >
                    {lookupBusy ? (
                      <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Search size={14} aria-hidden="true" />
                    )}
                    Buscar folio
                  </button>
                </div>
                {lookupError && (
                  <div
                    role="alert"
                    className="mt-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2 text-[11px] font-medium text-danger"
                  >
                    {lookupError}
                  </div>
                )}
              </div>

              {loadError && (
                <div
                  role="alert"
                  className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs font-medium text-danger"
                >
                  <span>{loadError}</span>
                  <button
                    type="button"
                    onClick={() => void loadSales()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 px-2.5 py-1.5 text-[10px] font-semibold hover:bg-danger/10"
                  >
                    <RotateCcw size={12} aria-hidden="true" />
                    Reintentar
                  </button>
                </div>
              )}

              {loading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Cargando ventas…
                </div>
              ) : sales.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-semibold text-ink">Sin ventas en este turno</p>
                  <p className="mt-1 text-xs text-muted">
                    Las ventas cobradas aparecerán aquí para poder devolverlas o cancelarlas.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-line-soft">
                  {sales.map((sale) => (
                    <li key={sale.id} className="flex flex-wrap items-start gap-3 py-3.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-ink">{folioLabel(sale.folio)}</p>
                          <span
                            className={[
                              'rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em]',
                              sale.status === 'COMPLETED'
                                ? 'border-accent/30 bg-accent/10 text-accent'
                                : 'border-danger/30 bg-danger/10 text-danger',
                            ].join(' ')}
                          >
                            {sale.status === 'COMPLETED' ? 'Completada' : 'Cancelada'}
                          </span>
                          <span className="text-[11px] text-muted">{formatTime(sale.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted">
                          {sale.lines
                            .map(
                              (line) =>
                                `${formatQuantity(line.quantity)} ${unitLabel(line.unit)} × ${line.productNameSnapshot}`,
                            )
                            .join(' · ') || 'Sin partidas'}
                        </p>
                        <p className="mt-1 text-[11px] text-muted">
                          {sale.payments
                            .map(
                              (payment) =>
                                `${paymentMethodLabel(payment.method)} ${formatCents(payment.amountCents)}`,
                            )
                            .join(' · ')}
                        </p>
                        {sale.status === 'CANCELLED' && sale.cancellationReason && (
                          <p className="mt-1 text-[10px] text-danger">
                            Motivo: {sale.cancellationReason}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <span className="tabular text-sm font-bold text-ink">
                          {formatCents(sale.totalCents)}
                        </span>
                        {sale.status === 'COMPLETED' && (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openAction(sale, 'return')}
                              disabled={openingSaleId !== null}
                              aria-label={`Devolver productos de venta ${sale.folio}`}
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-warning/30 bg-warning/5 px-3 text-[11px] font-bold text-warning transition-colors hover:bg-warning/10 disabled:opacity-40"
                            >
                              {openingSaleId === sale.id ? (
                                <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                              ) : (
                                <Undo2 size={13} aria-hidden="true" />
                              )}
                              Devolver
                            </button>
                            <button
                              type="button"
                              onClick={() => void openAction(sale, 'cancel')}
                              disabled={openingSaleId !== null}
                              aria-label={`Cancelar venta ${sale.folio}`}
                              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-danger/30 bg-danger/5 px-3 text-[11px] font-bold text-danger transition-colors hover:bg-danger/10 disabled:opacity-40"
                            >
                              <Ban size={13} aria-hidden="true" />
                              Cancelar venta
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
