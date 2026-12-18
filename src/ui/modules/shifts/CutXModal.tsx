import { Download, Printer, X } from 'lucide-react';
import { useState } from 'react';
import { isAppError } from '../../../core/domain/errors';
import { formatCents } from '../../../core/domain/money';
import { shiftSummaryToCsv } from '../../../core/domain/reporting';
import type { ShiftSummary } from '../../../core/domain/shift';
import { useEscapeKey } from '../../hooks/use-escape-key';
import { saveTextFile } from '../../lib/download';
import { formatDateTime, formatTime, paymentMethodLabel } from '../../lib/format';
import { businessNameOf, useSettingsStore } from '../../store/settings-store';

interface CutXModalProps {
  summary: ShiftSummary;
  variant?: 'X' | 'Z';
  cashierName?: string;
  onClose: () => void;
}

const MOVEMENT_LABELS: Record<string, string> = {
  WITHDRAWAL: 'Retiro',
  DEPOSIT: 'Depósito',
  EXPENSE: 'Gasto',
  SALE_CANCEL: 'Cancelación de venta',
  SALE_REFUND: 'Reembolso por devolución',
};

function errorMessage(caught: unknown, fallback: string): string {
  if (isAppError(caught)) {
    return caught.message;
  }
  return caught instanceof Error ? caught.message : fallback;
}

function formatSignedDifference(differenceCents: number): string {
  if (differenceCents > 0) {
    return `+ ${formatCents(differenceCents)}`;
  }
  if (differenceCents < 0) {
    return `− ${formatCents(Math.abs(differenceCents))}`;
  }
  return formatCents(0);
}

function ReceiptRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={['flex justify-between gap-3', strong ? 'font-black' : ''].join(' ')}>
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

export function CutXModal({ summary, variant = 'X', cashierName, onClose }: CutXModalProps) {
  const settings = useSettingsStore((state) => state.settings);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  useEscapeKey(!exporting, onClose);

  const { shift } = summary;
  const isZ = variant === 'Z';
  const differenceCents = shift.differenceCents ?? 0;
  const differenceLabel =
    differenceCents > 0 ? 'Sobrante' : differenceCents < 0 ? 'Faltante' : 'Cuadre';
  const differenceClass =
    differenceCents > 0
      ? 'text-emerald-700'
      : differenceCents < 0
        ? 'text-red-700'
        : 'text-slate-700';

  const paymentsWithActivity = summary.payments.filter(
    (payment) => payment.count > 0 || payment.amountCents > 0,
  );

  const exportCsv = async () => {
    if (exporting) {
      return;
    }
    setExporting(true);
    setExportNotice(null);
    setExportError(null);
    try {
      const stamp = (isZ && shift.closedAt ? shift.closedAt : summary.generatedAt)
        .toISOString()
        .slice(0, 10);
      const fileName = `corte-${variant.toLowerCase()}-${shift.id.slice(-8)}-${stamp}.csv`;
      const saved = await saveTextFile(fileName, shiftSummaryToCsv(summary), 'text/csv');
      if (saved.status === 'cancelled') {
        setExportError('Guardado cancelado. El archivo CSV no se escribió.');
        return;
      }
      setExportNotice(`Corte exportado: ${fileName}`);
    } catch (caught) {
      setExportError(errorMessage(caught, 'No se pudo exportar el corte a CSV.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cut-title"
        className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]"
      >
        <header className="print-hidden flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-accent">
              {isZ ? 'Cierre definitivo' : 'Consulta parcial · solo lectura'}
            </p>
            <h2 id="cut-title" className="mt-1 text-sm font-bold text-ink">
              {isZ ? 'Corte Z' : 'Corte X'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar corte"
            className="rounded-xl p-2.5 text-muted transition-colors hover:bg-panel-soft hover:text-ink"
          >
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto bg-[#e9e4d8] p-3 sm:p-5">
          <article className="receipt-print mx-auto w-full max-w-sm rounded-sm bg-white px-5 py-6 font-mono text-[11px] leading-5 text-slate-900 shadow-[0_20px_60px_-35px_rgba(0,0,0,0.9)]">
            <div className="text-center">
              <p className="text-base font-black uppercase tracking-wide">
                {businessNameOf(settings)}
              </p>
              <p className="mt-0.5 text-[10px]">RFC: XAXX010101000</p>
              <p className="mt-1 text-xs font-black uppercase tracking-wide">
                {isZ ? 'Corte Z — Cierre de turno' : 'Corte X — Parcial'}
              </p>
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="space-y-0.5">
              <ReceiptRow label="Cajero" value={cashierName ?? summary.shift.userId} />
              <ReceiptRow label="Apertura" value={formatDateTime(shift.openedAt)} />
              <ReceiptRow
                label={isZ ? 'Cierre' : 'Generado'}
                value={formatDateTime(isZ && shift.closedAt ? shift.closedAt : summary.generatedAt)}
              />
              <ReceiptRow label="Turno" value={shift.id.slice(-8).toUpperCase()} />
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <p className="mb-1 font-bold uppercase tracking-wide">Ventas</p>
            <div className="space-y-1">
              <ReceiptRow label="Tickets" value={String(summary.salesCount)} />
              <ReceiptRow label="Total vendido" value={formatCents(summary.grossSalesCents)} />
              {summary.returnsCents > 0 && (
                <ReceiptRow label="Devoluciones" value={formatCents(summary.returnsCents)} />
              )}
              <ReceiptRow label="IVA" value={formatCents(summary.taxIvaCents)} />
              <ReceiptRow label="IEPS" value={formatCents(summary.taxIepsCents)} />
              {summary.discountCents > 0 && (
                <ReceiptRow label="Descuentos" value={formatCents(summary.discountCents)} />
              )}
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <p className="mb-1 font-bold uppercase tracking-wide">Métodos de pago</p>
            <div className="space-y-1">
              {paymentsWithActivity.length === 0 ? (
                <p className="text-slate-500">Sin pagos registrados.</p>
              ) : (
                paymentsWithActivity.map((payment) => (
                  <ReceiptRow
                    key={payment.method}
                    label={`${paymentMethodLabel(payment.method)} (${payment.count})`}
                    value={formatCents(payment.amountCents)}
                  />
                ))
              )}
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <p className="mb-1 font-bold uppercase tracking-wide">Efectivo</p>
            <div className="space-y-1">
              <ReceiptRow label="Fondo inicial" value={formatCents(shift.openingCashCents)} />
              <ReceiptRow
                label="Ventas en efectivo"
                value={formatCents(summary.cashSalesCents + summary.refundCashCents)}
              />
              {summary.refundCashCents > 0 && (
                <ReceiptRow
                  label="Reembolsos en efectivo"
                  value={`− ${formatCents(summary.refundCashCents)}`}
                />
              )}
              {summary.depositsCents > 0 && (
                <ReceiptRow label="Depósitos" value={`+ ${formatCents(summary.depositsCents)}`} />
              )}
              {summary.withdrawalsCents > 0 && (
                <ReceiptRow label="Retiros" value={`− ${formatCents(summary.withdrawalsCents)}`} />
              )}
              {summary.expensesCents > 0 && (
                <ReceiptRow label="Gastos" value={`− ${formatCents(summary.expensesCents)}`} />
              )}
              <div className="mt-2 border-t border-slate-900 pt-2">
                <ReceiptRow
                  label="Efectivo esperado"
                  value={formatCents(summary.expectedCashCents)}
                  strong
                />
              </div>
            </div>

            {isZ && (
              <>
                <div className="my-4 border-t border-dashed border-slate-400" />
                <p className="mb-1 font-bold uppercase tracking-wide">Arqueo</p>
                <div className="space-y-1">
                  <ReceiptRow
                    label="Efectivo declarado"
                    value={formatCents(shift.declaredCashCents ?? 0)}
                  />
                  <div className={['flex justify-between gap-3 font-black', differenceClass].join(' ')}>
                    <span>{differenceLabel}</span>
                    <span className="tabular">{formatSignedDifference(differenceCents)}</span>
                  </div>
                </div>
                {shift.notes && (
                  <p className="mt-3 rounded border border-slate-300 px-2 py-1.5 text-[10px] leading-4">
                    Notas: {shift.notes}
                  </p>
                )}
              </>
            )}

            {summary.movements.length > 0 && (
              <>
                <div className="my-4 border-t border-dashed border-slate-400" />
                <p className="mb-1 font-bold uppercase tracking-wide">Movimientos de caja</p>
                <div className="space-y-1.5">
                  {summary.movements.map((movement) => (
                    <div key={movement.id}>
                      <div className="flex justify-between gap-3">
                        <span>
                          {formatTime(movement.createdAt)} ·{' '}
                          {MOVEMENT_LABELS[movement.type] ?? movement.type}
                        </span>
                        <span className="tabular">{formatCents(movement.amountCents)}</span>
                      </div>
                      {movement.notes && (
                        <p className="text-[10px] text-slate-500">{movement.notes}</p>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="text-center">
              <p className="text-[9px] text-slate-500">
                {isZ
                  ? 'Turno cerrado. Este documento resume la operación del turno.'
                  : 'Corte informativo. El turno continúa abierto.'}
              </p>
              <p className="mt-2 text-[9px] font-bold uppercase tracking-wide">
                Powered by CajaTi POS
              </p>
            </div>
          </article>
        </div>

        {(exportError || exportNotice) && (
          <div className="print-hidden border-t border-line px-5 py-2.5">
            {exportError ? (
              <p role="alert" className="text-[11px] font-medium text-danger">
                {exportError}
              </p>
            ) : (
              <p role="status" className="text-[11px] text-accent">
                {exportNotice}
              </p>
            )}
          </div>
        )}

        <footer className="print-hidden flex flex-wrap gap-2 border-t border-line px-5 py-4">
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exporting}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-ink transition-colors hover:bg-panel-soft disabled:opacity-40"
          >
            <Download size={16} aria-hidden="true" />
            {exporting ? 'Exportando…' : 'CSV'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-line bg-panel-soft px-3 text-xs font-semibold text-ink transition-colors hover:bg-elevated"
          >
            <Printer size={16} aria-hidden="true" />
            Imprimir
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-3 text-xs font-bold text-canvas transition-colors hover:bg-[#34d36f]"
          >
            {isZ ? 'Entendido' : 'Cerrar'}
          </button>
        </footer>
      </div>
    </div>
  );
}
