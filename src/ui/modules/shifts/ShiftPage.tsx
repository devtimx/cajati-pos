import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Banknote,
  CalendarDays,
  CircleDollarSign,
  Clock3,
  FileText,
  LoaderCircle,
  Lock,
  ReceiptText,
  RefreshCw,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { isAppError } from '../../../core/domain/errors';
import type { SaleReturn } from '../../../core/domain/entities';
import { formatCents } from '../../../core/domain/money';
import type { ShiftSummary } from '../../../core/domain/shift';
import type { CloseShiftResult } from '../../../core/use-cases/shifts/close-shift';
import { appContainer } from '../../composition-root';
import { useEscapeKey } from '../../hooks/use-escape-key';
import { refreshActiveShift } from '../../lib/active-shift';
import { formatDateTime, formatTime, paymentMethodLabel } from '../../lib/format';
import { parseMoneyInput } from '../../lib/money-input';
import { usePosStore } from '../../store/pos-store';
import { useSessionStore } from '../../store/session-store';
import { CashMovementModal, type CashMovementKind } from './CashMovementModal';
import { CloseShiftModal } from './CloseShiftModal';
import { CutXModal } from './CutXModal';
import { ShiftSalesModal } from './ShiftSalesModal';

interface ShiftPageProps {
  onGoToPos: () => void;
}

const MOVEMENT_LABELS: Record<string, string> = {
  WITHDRAWAL: 'Retiro',
  DEPOSIT: 'Depósito',
  EXPENSE: 'Gasto',
  SALE_CANCEL: 'Cancelación de venta',
  SALE_REFUND: 'Reembolso por devolución',
};

const MOVEMENT_TONE: Record<string, string> = {
  WITHDRAWAL: 'text-warning',
  DEPOSIT: 'text-accent',
  EXPENSE: 'text-danger',
  SALE_CANCEL: 'text-warning',
  SALE_REFUND: 'text-danger',
};

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-panel/70 px-3 py-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
        <Icon size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-subtle">
          {label}
        </p>
        <p className="tabular truncate text-base font-bold text-ink">{value}</p>
        {hint && <p className="truncate text-[10px] text-subtle">{hint}</p>}
      </div>
    </div>
  );
}

function BreakdownRow({
  label,
  value,
  strong = false,
  muted = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className={muted ? 'text-subtle' : 'text-muted'}>{label}</span>
      <span
        className={[
          'tabular',
          strong ? 'text-base font-bold text-ink' : 'font-medium text-ink',
          muted ? 'text-subtle' : '',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

export function ShiftPage({ onGoToPos }: ShiftPageProps) {
  const activeShift = useSessionStore((state) => state.activeShift);
  const hydrated = useSessionStore((state) => state.hydrated);
  const setActiveShift = useSessionStore((state) => state.setActiveShift);
  const clearCart = usePosStore((state) => state.clearCart);
  const resetShiftSummary = usePosStore((state) => state.resetShiftSummary);
  const showNotice = usePosStore((state) => state.showNotice);
  const userId = useSessionStore((state) => state.user)?.id ?? '';
  const userName = useSessionStore((state) => state.user)?.name ?? '';

  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openingInput, setOpeningInput] = useState('');
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [movementKind, setMovementKind] = useState<CashMovementKind | null>(null);
  const [cutXOpen, setCutXOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [salesOpen, setSalesOpen] = useState(false);
  const [closedSummary, setClosedSummary] = useState<ShiftSummary | null>(null);

  const activeShiftId = activeShift?.id ?? null;

  const reloadSummary = useCallback(async () => {
    if (!activeShiftId) {
      setSummary(null);
      setLoadError(null);
      setLoadingSummary(false);
      return;
    }
    setLoadingSummary(true);
    setLoadError(null);
    try {
      const next = await appContainer.getShiftSummary.execute({
        shiftId: activeShiftId,
        userId,
      });
      setSummary(next);
    } catch (caught) {
      setLoadError(errorMessage(caught, 'No se pudo cargar el resumen del turno.'));
    } finally {
      setLoadingSummary(false);
    }
  }, [activeShiftId, userId]);

  useEffect(() => {
    void reloadSummary();
  }, [reloadSummary]);

  const handleOpenShift = async () => {
    if (opening) {
      return;
    }
    const trimmed = openingInput.trim();
    const openingCashCents = trimmed === '' ? 0 : parseMoneyInput(trimmed);
    if (openingCashCents === null) {
      setOpenError('Ingresa un importe válido para el fondo inicial.');
      return;
    }
    setOpening(true);
    setOpenError(null);
    try {
      const shift = await appContainer.openShift.execute({
        userId,
        openingCashCents,
      });
      setActiveShift(shift);
      resetShiftSummary();
      setSummary(null);
      setOpeningInput('');
      showNotice('Turno abierto. Ya puedes cobrar en Caja.', 'success');
    } catch (caught) {
      setOpenError(errorMessage(caught, 'No se pudo abrir el turno.'));
    } finally {
      setOpening(false);
    }
  };

  const handleClosed = (result: CloseShiftResult) => {
    setCloseOpen(false);
    setClosedSummary(result.summary);
    setActiveShift(null);
    setSummary(null);
    clearCart();
    resetShiftSummary();
    showNotice('Turno cerrado correctamente. Se generó el corte Z.', 'success');
  };

  const handleMovementSaved = () => {
    void reloadSummary();
    showNotice('Movimiento de caja registrado.', 'success');
  };

  const handleSaleCancelled = (sale: { folio: number }) => {
    setSalesOpen(false);
    void reloadSummary();
    void refreshActiveShift(userId);
    showNotice(`Venta #${sale.folio} cancelada.`, 'success');
  };

  const handleSaleReturned = (sale: { folio: number }, saleReturn: SaleReturn) => {
    setSalesOpen(false);
    void reloadSummary();
    void refreshActiveShift(userId);
    showNotice(
      `Devolución registrada en la venta #${sale.folio} por ${formatCents(saleReturn.totalCents)}.`,
      'success',
    );
  };

  useEscapeKey(!opening && !movementKind && !cutXOpen && !closeOpen && !salesOpen, () => {
    setOpeningInput('');
    setOpenError(null);
  });

  if (!hydrated) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center p-6">
        <div className="flex items-center gap-2 text-sm text-muted">
          <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          Cargando turno…
        </div>
      </main>
    );
  }

  if (!activeShift) {
    return (
      <>
        <main className="flex min-w-0 flex-1 items-start justify-center p-3 sm:p-6 lg:overflow-y-auto">
          <section className="mt-2 w-full max-w-lg rounded-[28px] border border-line bg-panel p-6 shadow-[var(--shadow-panel)] sm:p-8">
            <div className="flex items-start gap-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/10 text-accent">
                <Wallet size={22} aria-hidden="true" />
              </span>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-subtle">
                  Control de caja
                </p>
                <h1 className="mt-1 text-xl font-bold tracking-tight text-ink">
                  Abre tu turno de caja
                </h1>
                <p className="mt-2 text-xs leading-5 text-muted">
                  Hola {userName}. Ingresa el fondo inicial en efectivo para
                  comenzar a vender y llevar el control de la caja.
                </p>
              </div>
            </div>

            <div className="mt-6">
              <label
                htmlFor="opening-cash"
                className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted"
              >
                Fondo inicial
              </label>
              <div className="relative mt-1.5">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted">
                  $
                </span>
                <input
                  id="opening-cash"
                  value={openingInput}
                  onChange={(event) => {
                    setOpeningInput(event.target.value);
                    setOpenError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void handleOpenShift();
                    }
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  autoFocus
                  placeholder="0.00"
                  className="tabular h-14 w-full rounded-xl border border-line bg-canvas pl-8 pr-4 text-right text-xl font-bold text-ink outline-none transition-colors placeholder:text-subtle focus:border-accent/70"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-subtle">
                Si la caja no tiene efectivo inicial, deja el campo vacío o en 0.00.
              </p>
            </div>

            {openError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-danger/30 bg-danger/5 px-3 py-2.5 text-xs font-medium leading-5 text-danger"
              >
                {openError}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleOpenShift()}
              disabled={opening}
              className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent px-5 text-sm font-bold text-canvas shadow-[0_16px_40px_-18px_rgba(34,197,94,0.95)] transition-colors hover:bg-[#34d36f] disabled:cursor-not-allowed disabled:bg-panel-soft disabled:text-subtle disabled:shadow-none"
            >
              {opening ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Abriendo turno…
                </>
              ) : (
                'Abrir turno'
              )}
            </button>

            <div className="mt-5 flex items-start gap-2 rounded-xl border border-line bg-panel-soft/40 px-3 py-2.5 text-[11px] leading-4 text-muted">
              <Lock size={14} className="mt-0.5 shrink-0 text-subtle" aria-hidden="true" />
              <span>
                Solo puede existir un turno abierto por usuario. Al abrirlo se registra el fondo
                inicial, el movimiento <span className="font-semibold text-ink">OPENING</span> y la
                auditoría correspondiente.
              </span>
            </div>
          </section>
        </main>

        {closedSummary && (
          <CutXModal summary={closedSummary} variant="Z" cashierName={userName} onClose={() => setClosedSummary(null)} />
        )}
      </>
    );
  }

  const expectedCashCents = summary?.expectedCashCents ?? activeShift.openingCashCents;
  const totalTaxCents = (summary?.taxIvaCents ?? 0) + (summary?.taxIepsCents ?? 0);
  const paymentsWithActivity =
    summary?.payments.filter((payment) => payment.count > 0 || payment.amountCents > 0) ?? [];

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-5 lg:min-h-0 lg:overflow-y-auto">
        <header className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
                Turno actual
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-accent">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden="true" />
                Abierto
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays size={13} aria-hidden="true" />
                Abierto {formatDateTime(activeShift.openedAt)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Wallet size={13} aria-hidden="true" />
                Fondo {formatCents(activeShift.openingCashCents)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock3 size={13} aria-hidden="true" />
                {userName}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onGoToPos}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-bold text-canvas transition-colors hover:bg-[#34d36f]"
            >
              Ir a caja
            </button>
            <button
              type="button"
              onClick={() => setSalesOpen(true)}
              disabled={!summary}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-4 text-xs font-semibold text-ink transition-colors hover:bg-panel-soft disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ReceiptText size={15} aria-hidden="true" />
              Ventas del turno
            </button>
            <button
              type="button"
              onClick={() => setCutXOpen(true)}
              disabled={!summary}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-4 text-xs font-semibold text-ink transition-colors hover:bg-panel-soft disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FileText size={15} aria-hidden="true" />
              Corte X
            </button>
            <button
              type="button"
              onClick={() => setCloseOpen(true)}
              disabled={!summary}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-danger/40 bg-danger/5 px-4 text-xs font-bold text-danger transition-colors hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Lock size={15} aria-hidden="true" />
              Cerrar turno
            </button>
          </div>
        </header>

        {loadError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-danger/30 bg-danger/5 px-4 py-3 text-xs font-medium text-danger"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void reloadSummary()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-danger/10"
            >
              <RefreshCw size={13} aria-hidden="true" />
              Reintentar
            </button>
          </div>
        )}

        <div className="grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            icon={Banknote}
            label="Efectivo esperado"
            value={formatCents(expectedCashCents)}
            hint="Fondo + ventas + movimientos"
          />
          <StatCard
            icon={CircleDollarSign}
            label="Ventas del turno"
            value={formatCents(summary?.grossSalesCents ?? 0)}
            hint="Total con impuestos"
          />
          <StatCard
            icon={ReceiptText}
            label="Tickets"
            value={String(summary?.salesCount ?? 0)}
            hint="Ventas completadas"
          />
          <StatCard
            icon={TrendingUp}
            label="Impuestos"
            value={formatCents(totalTaxCents)}
            hint="IVA + IEPS"
          />
        </div>

        <div className="grid min-h-0 gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
          <section
            aria-label="Movimientos de caja"
            className="flex flex-col overflow-hidden rounded-[28px] border border-line bg-panel shadow-[var(--shadow-panel)]"
          >
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent/10 text-accent">
                  <Banknote size={19} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm font-bold tracking-tight text-ink">
                    Movimientos de caja
                  </h2>
                  <p className="mt-0.5 text-[11px] text-muted">
                    Retiros, depósitos y gastos ajenos a ventas
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setMovementKind('WITHDRAWAL')}
                  disabled={!summary}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-panel-soft px-3 text-[11px] font-semibold text-ink transition-colors hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowUpFromLine size={14} aria-hidden="true" />
                  Retiro
                </button>
                <button
                  type="button"
                  onClick={() => setMovementKind('DEPOSIT')}
                  disabled={!summary}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-panel-soft px-3 text-[11px] font-semibold text-ink transition-colors hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowDownToLine size={14} aria-hidden="true" />
                  Depósito
                </button>
                <button
                  type="button"
                  onClick={() => setMovementKind('EXPENSE')}
                  disabled={!summary}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-line bg-panel-soft px-3 text-[11px] font-semibold text-ink transition-colors hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ReceiptText size={14} aria-hidden="true" />
                  Gasto
                </button>
              </div>
            </header>

            <div className="min-h-[240px] flex-1 px-5 py-2">
              {!summary && loadingSummary ? (
                <div className="space-y-3 py-4">
                  {Array.from({ length: 3 }, (_, index) => (
                    <div
                      key={index}
                      className="h-14 animate-pulse rounded-2xl border border-line bg-panel-soft/50"
                    />
                  ))}
                </div>
              ) : !summary ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center">
                  <p className="text-sm font-semibold text-ink">Resumen no disponible</p>
                  <button
                    type="button"
                    onClick={() => void reloadSummary()}
                    className="mt-3 rounded-xl border border-line bg-panel-soft px-3.5 py-2 text-xs font-semibold text-ink hover:bg-elevated"
                  >
                    Reintentar carga
                  </button>
                </div>
              ) : summary.movements.length === 0 ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-6 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-dashed border-line bg-panel-soft text-subtle">
                    <Banknote size={24} aria-hidden="true" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-ink">Sin movimientos todavía</p>
                  <p className="mt-1 max-w-xs text-xs leading-5 text-muted">
                    Las ventas en efectivo se suman automáticamente al esperado. Usa los botones
                    superiores para registrar retiros, depósitos o gastos.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-line-soft">
                  {summary.movements.map((movement) => {
                    const isInflow = movement.type === 'DEPOSIT';
                    return (
                      <li key={movement.id} className="flex items-start gap-3 py-3">
                        <span
                          className={[
                            'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-panel-soft',
                            MOVEMENT_TONE[movement.type] ?? 'text-muted',
                          ].join(' ')}
                        >
                          {movement.type === 'DEPOSIT' ? (
                            <ArrowDownToLine size={16} aria-hidden="true" />
                          ) : movement.type === 'EXPENSE' ? (
                            <ReceiptText size={16} aria-hidden="true" />
                          ) : (
                            <ArrowUpFromLine size={16} aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-ink">
                            {MOVEMENT_LABELS[movement.type] ?? movement.type}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            {formatTime(movement.createdAt)}
                            {movement.notes ? ` · ${movement.notes}` : ''}
                          </p>
                        </div>
                        <span
                          className={[
                            'tabular shrink-0 text-sm font-bold',
                            MOVEMENT_TONE[movement.type] ?? 'text-ink',
                          ].join(' ')}
                        >
                          {isInflow ? '+' : '−'} {formatCents(movement.amountCents)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            <section
              aria-label="Resumen del turno"
              className="rounded-[28px] border border-line bg-panel p-5 shadow-[var(--shadow-panel)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-sm font-bold tracking-tight text-ink">Efectivo y pagos</h2>
                <button
                  type="button"
                  onClick={() => void reloadSummary()}
                  disabled={loadingSummary}
                  aria-label="Actualizar resumen"
                  className="rounded-lg p-2 text-muted transition-colors hover:bg-panel-soft hover:text-ink disabled:opacity-40"
                >
                  <RefreshCw
                    size={15}
                    className={loadingSummary ? 'animate-spin' : ''}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {!summary ? (
                <p className="mt-4 text-xs text-muted">Cargando resumen del turno…</p>
              ) : (
                <div className="mt-4 space-y-5">
                  <div className="space-y-2">
                    <BreakdownRow
                      label="Fondo inicial"
                      value={formatCents(activeShift.openingCashCents)}
                    />
                    <BreakdownRow
                      label="Ventas en efectivo"
                      value={formatCents(summary.cashSalesCents + summary.refundCashCents)}
                    />
                    {summary.refundCashCents > 0 && (
                      <BreakdownRow
                        label="Reembolsos en efectivo"
                        value={`− ${formatCents(summary.refundCashCents)}`}
                      />
                    )}
                    {summary.returnsCents > 0 && (
                      <BreakdownRow
                        label="Devoluciones (netas en ventas)"
                        value={`− ${formatCents(summary.returnsCents)}`}
                        muted
                      />
                    )}
                    {summary.depositsCents > 0 && (
                      <BreakdownRow
                        label="Depósitos"
                        value={`+ ${formatCents(summary.depositsCents)}`}
                      />
                    )}
                    {summary.withdrawalsCents > 0 && (
                      <BreakdownRow
                        label="Retiros"
                        value={`− ${formatCents(summary.withdrawalsCents)}`}
                      />
                    )}
                    {summary.expensesCents > 0 && (
                      <BreakdownRow
                        label="Gastos"
                        value={`− ${formatCents(summary.expensesCents)}`}
                      />
                    )}
                    <div className="!mt-3 border-t border-dashed border-line pt-3">
                      <BreakdownRow
                        label="Efectivo esperado"
                        value={formatCents(summary.expectedCashCents)}
                        strong
                      />
                    </div>
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-subtle">
                      Métodos de pago
                    </p>
                    <div className="mt-2 space-y-2">
                      {paymentsWithActivity.length === 0 ? (
                        <p className="text-xs text-subtle">Sin pagos registrados.</p>
                      ) : (
                        paymentsWithActivity.map((payment) => (
                          <BreakdownRow
                            key={payment.method}
                            label={`${paymentMethodLabel(payment.method)} (${payment.count})`}
                            value={formatCents(payment.amountCents)}
                          />
                        ))
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-subtle">
                      Impuestos del turno
                    </p>
                    <div className="mt-2 space-y-2">
                      <BreakdownRow label="IVA" value={formatCents(summary.taxIvaCents)} />
                      <BreakdownRow label="IEPS" value={formatCents(summary.taxIepsCents)} />
                      {summary.discountCents > 0 && (
                        <BreakdownRow
                          label="Descuentos"
                          value={formatCents(summary.discountCents)}
                        />
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>
          </aside>
        </div>
      </main>

      {movementKind && summary && (
        <CashMovementModal
          type={movementKind}
          shiftId={activeShift.id}
          userId={userId}
          availableCashCents={summary.expectedCashCents}
          onClose={() => setMovementKind(null)}
          onSaved={handleMovementSaved}
        />
      )}
      {salesOpen && (
        <ShiftSalesModal
          shiftId={activeShift.id}
          userId={userId}
          onClose={() => setSalesOpen(false)}
          onCancelled={handleSaleCancelled}
          onReturned={handleSaleReturned}
        />
      )}
      {cutXOpen && summary && (
        <CutXModal summary={summary} variant="X" cashierName={userName} onClose={() => setCutXOpen(false)} />
      )}
      {closeOpen && (
        <CloseShiftModal
          shiftId={activeShift.id}
          userId={userId}
          onClose={() => setCloseOpen(false)}
          onClosed={handleClosed}
        />
      )}
      {closedSummary && (
        <CutXModal summary={closedSummary} variant="Z" cashierName={userName} onClose={() => setClosedSummary(null)} />
      )}
    </>
  );
}
