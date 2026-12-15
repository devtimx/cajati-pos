import { NotebookPen, ReceiptText, Trash2 } from 'lucide-react';
import type { CartTotals } from '../../core/domain/cart';
import { formatCents } from '../../core/domain/money';
import { formatQuantity, unitLabel } from '../lib/format';
import { usePosStore } from '../store/pos-store';
import { QuantityStepper } from './QuantityStepper';

interface CartPanelProps {
  totals: CartTotals | null;
  shiftOpen: boolean;
}

function SummaryRow({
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
          strong ? 'text-lg font-bold text-ink' : 'font-medium text-ink',
          muted ? 'text-subtle' : '',
        ].join(' ')}
      >
        {value}
      </span>
    </div>
  );
}

export function CartPanel({ totals, shiftOpen }: CartPanelProps) {
  const cart = usePosStore((state) => state.cart);
  const remove = usePosStore((state) => state.remove);
  const setQuantity = usePosStore((state) => state.setQuantity);
  const openPayment = usePosStore((state) => state.openPayment);
  const clearCart = usePosStore((state) => state.clearCart);

  const itemCount = totals?.itemCount ?? 0;

  return (
    <section
      aria-label="Ticket actual"
      className="flex min-h-[620px] flex-col overflow-hidden rounded-[28px] border border-line bg-panel shadow-[var(--shadow-panel)] lg:h-full lg:min-h-0"
    >
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent/10 text-accent">
            <ReceiptText size={19} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-bold tracking-tight text-ink">Ticket actual</h2>
            <p className="mt-0.5 text-[11px] text-muted">
              {cart.length === 0
                ? 'Sin productos'
                : `${cart.length} ${cart.length === 1 ? 'producto' : 'productos'} · ${formatQuantity(itemCount)} ${itemCount === 1 ? 'artículo' : 'artículos'}`}
            </p>
          </div>
        </div>
        {cart.length > 0 && (
          <button
            type="button"
            onClick={clearCart}
            className="rounded-xl px-2.5 py-2 text-[11px] font-semibold text-muted transition-colors hover:bg-danger/10 hover:text-danger"
          >
            Vaciar
          </button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        {cart.length === 0 || !totals ? (
          <div className="flex h-full min-h-[280px] flex-col items-center justify-center px-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-3xl border border-dashed border-line bg-panel-soft text-subtle">
              <NotebookPen size={26} aria-hidden="true" />
            </div>
            <p className="mt-4 text-sm font-semibold text-ink">El ticket está vacío</p>
            <p className="mt-1 max-w-[220px] text-xs leading-5 text-muted">
              Escanea un código o toca un producto del catálogo para comenzar la venta.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line-soft">
            {totals.lines.map((line, index) => {
              const entry = cart[index];
              if (!entry) {
                return null;
              }
              const step = entry.product.unit === 'KG' ? 0.25 : 1;
              const max = entry.product.trackInventory ? entry.product.stock : 99_999;
              return (
                <li key={line.productId} className="py-3.5">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{line.productName}</p>
                      <p className="mt-1 text-[11px] text-muted">
                        <span className="tabular">{formatCents(line.unitPriceCents)}</span>
                        <span className="mx-1.5 text-line">×</span>
                        {formatQuantity(line.quantity)} {unitLabel(entry.product.unit)}
                      </p>
                      {(line.iepsCents > 0 || line.ivaExempt) && (
                        <p className="mt-1 text-[10px] text-subtle">
                          {line.iepsCents > 0
                            ? `IEPS incluido ${formatCents(line.iepsCents)}`
                            : 'Tasa 0% / exento'}
                        </p>
                      )}
                    </div>
                    <p className="tabular shrink-0 text-sm font-bold text-ink">
                      {formatCents(line.totalCents)}
                    </p>
                    <button
                      type="button"
                      aria-label={`Quitar ${line.productName}`}
                      onClick={() => remove(line.productId)}
                      className="rounded-lg p-1.5 text-subtle transition-colors hover:bg-danger/10 hover:text-danger"
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-3 pl-0">
                    <QuantityStepper
                      quantity={line.quantity}
                      step={step}
                      max={max}
                      label={line.productName}
                      onChange={(quantity) => setQuantity(line.productId, quantity)}
                    />
                    <span className="text-[10px] font-medium uppercase tracking-wide text-subtle">
                      {formatQuantity(line.quantity)} {unitLabel(entry.product.unit)}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="border-t border-line bg-panel-soft/45 px-5 pb-5 pt-4">
        <div className="space-y-2">
          <SummaryRow label="Subtotal" value={formatCents(totals?.subtotalCents ?? 0)} />
          <SummaryRow label="IVA" value={formatCents(totals?.taxIvaCents ?? 0)} />
          <SummaryRow label="IEPS" value={formatCents(totals?.taxIepsCents ?? 0)} />
          {(totals?.discountCents ?? 0) > 0 && (
            <SummaryRow
              label="Descuento"
              value={`− ${formatCents(totals?.discountCents ?? 0)}`}
            />
          )}
          <div className="!mt-3 border-t border-dashed border-line pt-3">
            <SummaryRow label="Total" value={formatCents(totals?.totalCents ?? 0)} strong />
          </div>
          <p className="pt-0.5 text-[10px] leading-4 text-subtle">
            Precios con IVA e IEPS incluidos. Impuestos desglosados para el ticket.
          </p>
        </div>

        {!shiftOpen && (
          <p className="mt-3 rounded-xl border border-warning/30 bg-warning/5 px-3 py-2 text-[11px] font-medium leading-4 text-warning">
            Abre un turno en la sección Turnos para poder cobrar.
          </p>
        )}

        <button
          type="button"
          disabled={!totals || totals.totalCents <= 0 || !shiftOpen}
          onClick={openPayment}
          className="mt-4 flex h-14 w-full items-center justify-between gap-4 rounded-2xl bg-accent px-5 text-left font-bold text-canvas shadow-[0_16px_40px_-18px_rgba(34,197,94,0.95)] transition-[background-color,transform] hover:bg-[#34d36f] active:translate-y-px disabled:cursor-not-allowed disabled:bg-panel-soft disabled:text-subtle disabled:shadow-none"
        >
          <span className="flex items-center gap-2 text-sm">
            {shiftOpen && (
              <span className="rounded-lg bg-canvas/15 px-1.5 py-0.5 text-[10px] font-black">F1</span>
            )}
            {shiftOpen ? 'Cobrar' : 'Turno cerrado'}
          </span>
          <span className="tabular text-lg">{formatCents(totals?.totalCents ?? 0)}</span>
        </button>

        {shiftOpen && (
          <div className="mt-3 hidden items-center justify-center gap-3 text-[10px] text-subtle sm:flex">
            <span><kbd className="rounded border border-line bg-canvas px-1.5 py-0.5 font-sans">F1</kbd> Cobrar</span>
            <span><kbd className="rounded border border-line bg-canvas px-1.5 py-0.5 font-sans">F2</kbd> Buscar</span>
            <span><kbd className="rounded border border-line bg-canvas px-1.5 py-0.5 font-sans">Esc</kbd> Cancelar</span>
          </div>
        )}
      </footer>
    </section>
  );
}
