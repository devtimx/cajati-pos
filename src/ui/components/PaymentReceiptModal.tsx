import { Check, Printer, X } from 'lucide-react';
import type { CustomerPayment } from '../../core/domain/entities';
import { formatCents } from '../../core/domain/money';
import { useEscapeKey } from '../hooks/use-escape-key';
import { formatDateTime, paymentMethodLabel } from '../lib/format';
import { businessNameOf, useSettingsStore } from '../store/settings-store';

export interface PaymentReceiptData {
  customerName: string;
  cashierName: string;
  previousDebtCents: number;
  remainingDebtCents: number;
  payment: CustomerPayment;
}

interface PaymentReceiptModalProps {
  data: PaymentReceiptData;
  onClose: () => void;
}

function ReceiptRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={['flex justify-between gap-3', strong ? 'font-black' : ''].join(' ')}>
      <span>{label}</span>
      <span className="tabular">{value}</span>
    </div>
  );
}

/** Printable acknowledgement for a customer credit payment (not a fiscal receipt). */
export function PaymentReceiptModal({ data, onClose }: PaymentReceiptModalProps) {
  const settings = useSettingsStore((state) => state.settings);
  useEscapeKey(true, onClose);
  const { payment } = data;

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
        aria-labelledby="payment-receipt-title"
        className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-y-auto rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]"
      >
        <header className="print-hidden flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-accent">
              Abono registrado
            </p>
            <h2 id="payment-receipt-title" className="mt-1 text-sm font-bold text-ink">
              Comprobante de abono
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar comprobante"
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
              <p className="mt-1 text-xs font-black uppercase tracking-wide">
                Comprobante de abono
              </p>
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="space-y-0.5">
              <ReceiptRow label="Fecha" value={formatDateTime(payment.createdAt)} />
              <ReceiptRow label="Cliente" value={data.customerName} />
              <ReceiptRow label="Registró" value={data.cashierName || '—'} />
              <ReceiptRow label="Forma de pago" value={paymentMethodLabel(payment.method)} />
              {payment.reference && <ReceiptRow label="Referencia" value={payment.reference} />}
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="space-y-1">
              <ReceiptRow label="Saldo anterior" value={formatCents(data.previousDebtCents)} />
              <ReceiptRow label="Abono" value={formatCents(payment.amountCents)} />
              <div className="mt-2 border-t border-slate-900 pt-2">
                <ReceiptRow
                  label="Saldo pendiente"
                  value={formatCents(data.remainingDebtCents)}
                  strong
                />
              </div>
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="text-center">
              <p className="text-[9px] text-slate-500">
                Documento informativo del abono; no es un comprobante fiscal.
              </p>
              <p className="mt-2 text-[9px] font-bold uppercase tracking-wide">
                Powered by CajaTi POS
              </p>
            </div>
          </article>
        </div>

        <footer className="print-hidden flex gap-2 border-t border-line px-5 py-4">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-line bg-panel-soft text-sm font-semibold text-ink transition-colors hover:bg-elevated"
          >
            <Printer size={17} aria-hidden="true" />
            Imprimir
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-accent text-sm font-bold text-canvas transition-colors hover:bg-[#34d36f]"
          >
            <Check size={17} aria-hidden="true" />
            Entendido
          </button>
        </footer>
      </div>
    </div>
  );
}
