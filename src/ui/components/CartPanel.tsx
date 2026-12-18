import { Check, NotebookPen, Percent, ReceiptText, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PREDEFINED_DISCOUNT_BASIS_POINTS, type CartTotals } from '../../core/domain/cart';
import { formatCents, percentOfCents } from '../../core/domain/money';
import { formatQuantity, unitLabel } from '../lib/format';
import { centsToInput, parseMoneyInput } from '../lib/money-input';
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
  const setLineDiscount = usePosStore((state) => state.setLineDiscount);
  const setGlobalDiscount = usePosStore((state) => state.setGlobalDiscount);
  const showNotice = usePosStore((state) => state.showNotice);
  const [editingDiscountId, setEditingDiscountId] = useState<string | null>(null);
  const [discountInput, setDiscountInput] = useState('');
  const [globalDiscountInput, setGlobalDiscountInput] = useState('');

  const itemCount = totals?.itemCount ?? 0;
  const appliedGlobalDiscountCents = totals?.globalDiscountCents ?? 0;
  const discountBaseCents = totals?.preGlobalAmountCents ?? 0;

  useEffect(() => {
    setGlobalDiscountInput(
      appliedGlobalDiscountCents > 0 ? centsToInput(appliedGlobalDiscountCents) : '',
    );
  }, [appliedGlobalDiscountCents]);

  const startDiscountEdit = (productId: string, currentDiscountCents: number) => {
    setEditingDiscountId(productId);
    setDiscountInput(centsToInput(currentDiscountCents));
  };

  const applyDiscount = (productId: string, maxDiscountCents: number) => {
    const parsed = parseMoneyInput(discountInput);
    if (parsed === null) {
      showNotice('Ingresa un descuento válido en pesos.', 'error');
      return;
    }
    if (parsed > maxDiscountCents) {
      showNotice(
        `El descuento no puede exceder el importe de la línea (${formatCents(maxDiscountCents)}).`,
        'error',
      );
      return;
    }
    setLineDiscount(productId, parsed);
    setEditingDiscountId(null);
    setDiscountInput('');
  };

  const applyGlobalDiscount = () => {
    const parsed = globalDiscountInput.trim() === '' ? 0 : parseMoneyInput(globalDiscountInput);
    if (parsed === null) {
      showNotice('Ingresa un descuento global válido en pesos.', 'error');
      return;
    }
    if (parsed > discountBaseCents) {
      showNotice(
        `El descuento global no puede exceder el importe del ticket (${formatCents(discountBaseCents)}).`,
        'error',
      );
      return;
    }
    setGlobalDiscount(parsed);
  };

  const applyGlobalDiscountPercent = (basisPoints: number) => {
    const next = percentOfCents(discountBaseCents, basisPoints);
    setGlobalDiscount(next);
    setGlobalDiscountInput(next > 0 ? centsToInput(next) : '');
  };

  const clearGlobalDiscount = () => {
    setGlobalDiscount(0);
    setGlobalDiscountInput('');
  };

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
                      {line.manualDiscountCents > 0 && (
                        <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">
                          <Percent size={11} aria-hidden="true" />
                          Descuento manual − {formatCents(line.manualDiscountCents)}
                        </p>
                      )}
                      {line.globalDiscountCents > 0 && (
                        <p className="mt-1 inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">
                          <Percent size={11} aria-hidden="true" />
                          Descuento global − {formatCents(line.globalDiscountCents)}
                        </p>
                      )}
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
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-medium uppercase tracking-wide text-subtle">
                        {formatQuantity(line.quantity)} {unitLabel(entry.product.unit)}
                      </span>
                      <button
                        type="button"
                        onClick={() => startDiscountEdit(line.productId, line.manualDiscountCents)}
                        aria-label={`Aplicar descuento manual a ${line.productName}`}
                        className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-line px-2 py-1 text-[10px] font-semibold text-muted transition-colors hover:border-warning/40 hover:bg-warning/10 hover:text-warning"
                      >
                        <Percent size={12} aria-hidden="true" />
                        Descuento
                      </button>
                    </div>
                  </div>
                  {editingDiscountId === line.productId && (
                    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border border-warning/30 bg-warning/5 p-2.5">
                      <label className="min-w-28 flex-1">
                        <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-warning">
                          Descuento en pesos (máx. {formatCents(line.grossCents)})
                        </span>
                        <div className="relative mt-1">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted">
                            $
                          </span>
                          <input
                            value={discountInput}
                            onChange={(event) => setDiscountInput(event.target.value)}
                            inputMode="decimal"
                            autoFocus
                            aria-label={`Descuento para ${line.productName}`}
                            className="tabular h-9 w-full rounded-lg border border-line bg-canvas pl-7 pr-2 text-right text-sm font-bold text-ink outline-none focus:border-warning/60"
                          />
                        </div>
                      </label>
                      <button
                        type="button"
                        onClick={() => applyDiscount(line.productId, line.grossCents)}
                        className="inline-flex h-9 items-center gap-1 rounded-lg bg-warning px-3 text-[11px] font-bold text-canvas transition-opacity hover:opacity-90"
                      >
                        <Check size={13} aria-hidden="true" />
                        Aplicar
                      </button>
                      <div className="flex w-full flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-semibold text-subtle">Porcentaje:</span>
                        {PREDEFINED_DISCOUNT_BASIS_POINTS.map((basisPoints) => {
                          const next = percentOfCents(line.grossCents, basisPoints);
                          return (
                            <button
                              key={basisPoints}
                              type="button"
                              onClick={() => {
                                setLineDiscount(line.productId, next);
                                setDiscountInput(centsToInput(next));
                              }}
                              aria-label={`Aplicar ${basisPoints / 100}% a ${line.productName}`}
                              className="h-7 rounded-lg border border-line bg-panel px-2 text-[10px] font-bold text-muted transition-colors hover:border-warning/40 hover:bg-warning/10 hover:text-warning"
                            >
                              {basisPoints / 100}%
                            </button>
                          );
                        })}
                      </div>
                      {line.manualDiscountCents > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setLineDiscount(line.productId, 0);
                            setEditingDiscountId(null);
                            setDiscountInput('');
                          }}
                          className="h-9 rounded-lg border border-line bg-panel px-2.5 text-[11px] font-semibold text-muted transition-colors hover:bg-panel-soft hover:text-ink"
                        >
                          Quitar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDiscountId(null);
                          setDiscountInput('');
                        }}
                        className="h-9 rounded-lg px-2 text-[11px] font-semibold text-muted transition-colors hover:bg-panel-soft hover:text-ink"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <footer className="border-t border-line bg-panel-soft/45 px-5 pb-5 pt-4">
        {cart.length > 0 && totals && (
          <div className="mb-3 rounded-2xl border border-line bg-panel p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
                <Percent size={13} aria-hidden="true" />
                Descuento global
              </span>
              {appliedGlobalDiscountCents > 0 && (
                <button
                  type="button"
                  onClick={clearGlobalDiscount}
                  className="rounded-lg px-2 py-1 text-[10px] font-semibold text-muted transition-colors hover:bg-danger/10 hover:text-danger"
                >
                  Quitar
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PREDEFINED_DISCOUNT_BASIS_POINTS.map((basisPoints) => (
                <button
                  key={basisPoints}
                  type="button"
                  disabled={discountBaseCents <= 0}
                  onClick={() => applyGlobalDiscountPercent(basisPoints)}
                  aria-label={`Aplicar ${basisPoints / 100}% de descuento global`}
                  className="h-8 rounded-lg border border-line bg-panel-soft px-2.5 text-[11px] font-bold text-muted transition-colors hover:border-warning/40 hover:bg-warning/10 hover:text-warning disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {basisPoints / 100}%
                </button>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-muted">
                  $
                </span>
                <input
                  value={globalDiscountInput}
                  onChange={(event) => setGlobalDiscountInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      applyGlobalDiscount();
                    }
                  }}
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label="Descuento global en pesos"
                  placeholder="0.00"
                  className="tabular h-9 w-full rounded-lg border border-line bg-canvas pl-7 pr-2 text-right text-sm font-bold text-ink outline-none placeholder:text-subtle focus:border-warning/60"
                />
              </div>
              <button
                type="button"
                onClick={applyGlobalDiscount}
                className="inline-flex h-9 items-center gap-1 rounded-lg bg-warning px-3 text-[11px] font-bold text-canvas transition-opacity hover:opacity-90"
              >
                <Check size={13} aria-hidden="true" />
                Aplicar
              </button>
            </div>
            <p className="mt-1.5 text-[10px] leading-4 text-subtle">
              Se reparte proporcionalmente entre las líneas antes de impuestos. Requiere autorización de supervisor al cobrar.
            </p>
          </div>
        )}
        <div className="space-y-2">
          <SummaryRow label="Subtotal" value={formatCents(totals?.subtotalCents ?? 0)} />
          <SummaryRow label="IVA" value={formatCents(totals?.taxIvaCents ?? 0)} />
          <SummaryRow label="IEPS" value={formatCents(totals?.taxIepsCents ?? 0)} />
          {(totals?.manualDiscountCents ?? 0) > 0 && (
            <SummaryRow
              label="Descuento manual"
              value={`− ${formatCents(totals?.manualDiscountCents ?? 0)}`}
            />
          )}
          {(totals?.globalDiscountCents ?? 0) > 0 && (
            <SummaryRow
              label="Descuento global"
              value={`− ${formatCents(totals?.globalDiscountCents ?? 0)}`}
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
