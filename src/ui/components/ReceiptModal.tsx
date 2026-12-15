import { Check, Printer, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ProductUnit, Sale } from '../../core/domain/entities';
import { formatCents } from '../../core/domain/money';
import { appContainer } from '../composition-root';
import { formatDateTime, formatQuantity, paymentMethodLabel, unitLabel } from '../lib/format';
import { businessNameOf, useSettingsStore } from '../store/settings-store';

interface ReceiptModalProps {
  sale: Sale;
  onClose: () => void;
}

export function ReceiptModal({ sale, onClose }: ReceiptModalProps) {
  const settings = useSettingsStore((state) => state.settings);
  // Sale lines do not persist a unit snapshot yet; resolve the product unit for
  // display so bulk-weight lines do not print as "pza".
  const [unitsByProduct, setUnitsByProduct] = useState<Record<string, ProductUnit>>({});
  const [cashierName, setCashierName] = useState<string>('');

  useEffect(() => {
    let active = true;
    appContainer.products
      .search()
      .then((products) => {
        if (active) {
          setUnitsByProduct(
            Object.fromEntries(products.map((product) => [product.id, product.unit])),
          );
        }
      })
      .catch(() => undefined);
    appContainer.users
      .findById(sale.userId)
      .then((user) => {
        if (active) {
          setCashierName(user?.name ?? '');
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [sale.userId]);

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
        aria-labelledby="receipt-title"
        className="flex max-h-[94dvh] w-full max-w-lg flex-col overflow-y-auto rounded-t-[30px] border border-line bg-panel shadow-2xl sm:rounded-[30px]"
      >
        <header className="print-hidden flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-accent">
              Venta completada
            </p>
            <h2 id="receipt-title" className="mt-1 text-sm font-bold text-ink">
              Ticket #{sale.folio.toString().padStart(6, '0')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ticket"
            className="rounded-xl p-2.5 text-muted transition-colors hover:bg-panel-soft hover:text-ink"
          >
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto bg-[#e9e4d8] p-3 sm:p-5">
          <article className="receipt-print mx-auto w-full max-w-sm rounded-sm bg-white px-5 py-6 font-mono text-[11px] leading-5 text-slate-900 shadow-[0_20px_60px_-35px_rgba(0,0,0,0.9)]">
            <div className="text-center">
              <p className="text-base font-black uppercase tracking-wide">{businessNameOf(settings)}</p>
              {settings?.rfc && <p className="mt-0.5 text-[10px]">RFC: {settings.rfc}</p>}
              {settings?.address && <p className="text-[10px]">{settings.address}</p>}
              <p className="text-[10px]">Caja principal · Terminal 01</p>
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="space-y-0.5">
              <div className="flex justify-between gap-3">
                <span>Ticket</span>
                <span className="font-bold">#{sale.folio.toString().padStart(6, '0')}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span>Fecha</span>
                <span>{formatDateTime(sale.createdAt)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span>Cajero</span>
                <span>{cashierName || '—'}</span>
              </div>
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="space-y-2">
              {sale.lines.map((line) => (
                <div key={line.id}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 flex-1">{line.productNameSnapshot}</span>
                    <span className="tabular shrink-0 font-bold">{formatCents(line.totalCents)}</span>
                  </div>
                  <div className="tabular text-[10px] text-slate-500">
                    {formatQuantity(line.quantity)} {unitLabel(unitsByProduct[line.productId] ?? 'PIECE')} × {formatCents(line.unitPriceCents)}
                  </div>
                </div>
              ))}
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="space-y-1">
              <div className="flex justify-between gap-3">
                <span>Subtotal</span>
                <span className="tabular">{formatCents(sale.subtotalCents)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span>IVA</span>
                <span className="tabular">{formatCents(sale.taxIvaCents)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span>IEPS</span>
                <span className="tabular">{formatCents(sale.taxIepsCents)}</span>
              </div>
              {sale.discountCents > 0 && (
                <div className="flex justify-between gap-3">
                  <span>Descuento</span>
                  <span className="tabular">− {formatCents(sale.discountCents)}</span>
                </div>
              )}
              <div className="mt-2 flex justify-between gap-3 border-t border-slate-900 pt-2 text-base font-black">
                <span>Total</span>
                <span className="tabular">{formatCents(sale.totalCents)}</span>
              </div>
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="space-y-1">
              {sale.payments.map((payment) => (
                <div key={payment.id} className="flex justify-between gap-3">
                  <span>{paymentMethodLabel(payment.method)}</span>
                  <span className="tabular">{formatCents(payment.amountCents)}</span>
                </div>
              ))}
              {sale.cashTenderedCents > 0 && (
                <>
                  <div className="flex justify-between gap-3">
                    <span>Efectivo recibido</span>
                    <span className="tabular">{formatCents(sale.cashTenderedCents)}</span>
                  </div>
                  <div className="flex justify-between gap-3 font-bold">
                    <span>Cambio</span>
                    <span className="tabular">{formatCents(sale.changeCents)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="my-4 border-t border-dashed border-slate-400" />

            <div className="text-center">
              <p className="font-bold">{settings?.ticketFooter || '¡Gracias por su compra!'}</p>
              <p className="mt-1 text-[9px] text-slate-500">
                Este ticket no es un comprobante fiscal.
              </p>
              <p className="mt-3 text-[9px] font-bold uppercase tracking-wide">
                Powered by CajaTi POS
              </p>
              <p className="text-[9px] text-slate-500">DevTiMx</p>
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
            Nueva venta
          </button>
        </footer>
      </div>
    </div>
  );
}
