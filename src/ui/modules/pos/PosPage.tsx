import {
  CalendarDays,
  CircleDollarSign,
  Clock3,
  LayoutGrid,
  PackageSearch,
  ReceiptText,
  ScanLine,
  Search,
  Store,
  TrendingUp,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { formatCents } from '../../../core/domain/money';
import { appContainer } from '../../composition-root';
import { CartPanel } from '../../components/CartPanel';
import { PaymentModal } from '../../components/PaymentModal';
import { ProductCard } from '../../components/ProductCard';
import { ReceiptModal } from '../../components/ReceiptModal';
import { useCartTotals } from '../../hooks/use-cart-totals';
import { useCatalog } from '../../hooks/use-catalog';
import { usePosHotkeys } from '../../hooks/use-hotkeys';
import { formatLongDate, formatQuantity, formatTime } from '../../lib/format';
import { usePosStore } from '../../store/pos-store';
import { useSessionStore } from '../../store/session-store';
import { businessNameOf, useSettingsStore } from '../../store/settings-store';

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof TrendingUp;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-panel/70 px-3 py-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
        <Icon size={17} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-subtle">
          {label}
        </p>
        <p className="tabular truncate text-sm font-bold text-ink">{value}</p>
        {hint && <p className="truncate text-[10px] text-subtle">{hint}</p>}
      </div>
    </div>
  );
}

export function PosPage() {
  const { products, loading, reload } = useCatalog();
  const cart = usePosStore((state) => state.cart);
  const search = usePosStore((state) => state.search);
  const categoryId = usePosStore((state) => state.categoryId);
  const paymentOpen = usePosStore((state) => state.paymentOpen);
  const receiptOpen = usePosStore((state) => state.receiptOpen);
  const lastSale = usePosStore((state) => state.lastSale);
  const shiftSummary = usePosStore((state) => state.shiftSummary);
  const setSearch = usePosStore((state) => state.setSearch);
  const setCategoryId = usePosStore((state) => state.setCategoryId);
  const addProduct = usePosStore((state) => state.addProduct);
  const showNotice = usePosStore((state) => state.showNotice);
  const closePayment = usePosStore((state) => state.closePayment);
  const closeReceipt = usePosStore((state) => state.closeReceipt);

  const activeShift = useSessionStore((state) => state.activeShift);
  const hydrated = useSessionStore((state) => state.hydrated);
  const sessionUser = useSessionStore((state) => state.user);
  const settings = useSettingsStore((state) => state.settings);
  const shiftOpen = activeShift?.status === 'OPEN';

  const totals = useCartTotals();
  usePosHotkeys();

  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const unsubscribeCompleted = appContainer.eventBus.subscribe('sale.completed', (event) => {
      void reload();
      const lowStock = event.payload.lowStockProducts;
      if (lowStock.length > 0) {
        const names = lowStock
          .slice(0, 2)
          .map((product) => product.name)
          .join(', ');
        const extra = lowStock.length > 2 ? ` y ${lowStock.length - 2} más` : '';
        showNotice(`Stock bajo después de la venta: ${names}${extra}.`, 'info');
      }
    });
    const unsubscribeCancelled = appContainer.eventBus.subscribe('sale.cancelled', () => {
      void reload();
    });
    return () => {
      unsubscribeCompleted();
      unsubscribeCancelled();
    };
  }, [reload, showNotice]);

  const categories = useMemo(() => {
    const byId = new Map<string, { id: string; name: string; count: number }>();
    for (const product of products) {
      if (!product.categoryId || !product.categoryName) {
        continue;
      }
      const current = byId.get(product.categoryId);
      if (current) {
        current.count += 1;
      } else {
        byId.set(product.categoryId, {
          id: product.categoryId,
          name: product.categoryName,
          count: 1,
        });
      }
    }
    return [...byId.values()].sort((left, right) => left.name.localeCompare(right.name, 'es-MX'));
  }, [products]);

  const visibleProducts = useMemo(() => {
    const text = search.trim().toLocaleLowerCase('es-MX');
    return products.filter((product) => {
      if (categoryId && product.categoryId !== categoryId) {
        return false;
      }
      if (!text) {
        return true;
      }
      return [product.name, product.sku, product.barcode]
        .filter((value): value is string => Boolean(value))
        .some((value) => value.toLocaleLowerCase('es-MX').includes(text));
    });
  }, [products, categoryId, search]);

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') {
      return;
    }
    const text = search.trim().toLocaleLowerCase('es-MX');
    if (!text) {
      return;
    }

    const exactMatch = products.find((product) =>
      [product.barcode, product.sku].some(
        (value) => value?.toLocaleLowerCase('es-MX') === text,
      ),
    );
    const target = exactMatch ?? (visibleProducts.length === 1 ? visibleProducts[0] : null);

    if (target) {
      event.preventDefault();
      addProduct(target);
      setSearch('');
      return;
    }

    if (visibleProducts.length === 0) {
      showNotice(`No se encontraron productos para "${search.trim()}".`, 'error');
    } else {
      showNotice('Selecciona uno de los resultados o escanea un código completo.', 'info');
    }
  };

  const averageTicketCents =
    shiftSummary.saleCount > 0 ? Math.round(shiftSummary.totalCents / shiftSummary.saleCount) : 0;
  const cartItemCount = cart.reduce((total, entry) => total + entry.quantity, 0);

  return (
    <>
      <main className="flex min-w-0 flex-1 flex-col gap-4 p-3 sm:p-5 lg:min-h-0 lg:overflow-hidden">
        <header className="flex shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-lg font-bold tracking-tight text-ink sm:text-xl">
                  {businessNameOf(settings)}
                </h1>
                <span
                  className={[
                    'hidden items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] sm:flex',
                    shiftOpen
                      ? 'border-accent/30 bg-accent/10 text-accent'
                      : 'border-warning/30 bg-warning/10 text-warning',
                  ].join(' ')}
                >
                  <span
                    className={['h-1.5 w-1.5 rounded-full', shiftOpen ? 'bg-accent' : 'bg-warning'].join(' ')}
                    aria-hidden="true"
                  />
                  {!hydrated ? 'Cargando turno…' : shiftOpen ? 'Turno abierto' : 'Sin turno'}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Store size={13} aria-hidden="true" />
                  Caja 01 · Sucursal Centro
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays size={13} aria-hidden="true" />
                  {formatLongDate(now)}
                </span>
                <span className="tabular inline-flex items-center gap-1.5">
                  <Clock3 size={13} aria-hidden="true" />
                  {formatTime(now)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 xl:w-[430px]">
            <StatCard
              icon={ReceiptText}
              label="Ventas"
              value={formatQuantity(shiftSummary.saleCount)}
              hint="Turno actual"
            />
            <StatCard
              icon={CircleDollarSign}
              label="Vendido"
              value={formatCents(shiftSummary.totalCents)}
              hint="IVA incluido"
            />
            <StatCard
              icon={TrendingUp}
              label="Promedio"
              value={formatCents(averageTicketCents)}
              hint="Por ticket"
            />
          </div>

          <div className="hidden items-center gap-2 rounded-2xl border border-line bg-panel/70 px-3 py-2.5 xl:flex">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-panel-soft text-muted">
              <UserRound size={17} aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold text-ink">{sessionUser?.name ?? 'Sin sesión'}</p>
              <p className="text-[10px] uppercase tracking-wide text-subtle">
                {sessionUser?.role === 'CASHIER'
                  ? 'Cajera'
                  : sessionUser?.role === 'ADMIN'
                    ? 'Administrador'
                    : sessionUser?.role === 'SUPERVISOR'
                      ? 'Supervisor'
                      : ''}
              </p>
            </div>
          </div>
        </header>

        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
          <section aria-label="Catálogo de productos" className="flex min-h-0 flex-col gap-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">
                  {search.trim() ? (
                    <ScanLine size={18} aria-hidden="true" />
                  ) : (
                    <Search size={18} aria-hidden="true" />
                  )}
                </span>
                <input
                  id="product-search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Buscar producto, SKU o escanear código…"
                  aria-label="Buscar producto"
                  autoComplete="off"
                  className="h-12 w-full rounded-2xl border border-line bg-panel pl-11 pr-24 text-sm text-ink outline-none transition-colors placeholder:text-subtle focus:border-accent/60 [&::-webkit-search-cancel-button]:hidden"
                />
                <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      aria-label="Limpiar búsqueda"
                      className="rounded-lg p-2 text-subtle transition-colors hover:bg-panel-soft hover:text-ink"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  )}
                  <kbd className="hidden rounded-md border border-line bg-panel-soft px-2 py-1 font-sans text-[10px] text-subtle sm:block">
                    F2
                  </kbd>
                </div>
              </div>

              <div className="flex items-center gap-2 rounded-2xl border border-line bg-panel px-3.5 py-2.5 sm:h-12">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-subtle">
                  Ticket
                </span>
                <span className="tabular text-sm font-bold text-ink">
                  {formatQuantity(cartItemCount)}
                </span>
                <span className="text-[10px] text-muted">
                  {cartItemCount === 1 ? 'artículo' : 'artículos'}
                </span>
              </div>
            </div>

            <div className="no-scrollbar -mx-0.5 flex gap-2 overflow-x-auto px-0.5 pb-0.5">
              <button
                type="button"
                onClick={() => setCategoryId(null)}
                aria-pressed={categoryId === null}
                className={[
                  'inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[11px] font-semibold transition-colors',
                  categoryId === null
                    ? 'border-accent/60 bg-accent/12 text-accent'
                    : 'border-line bg-panel text-muted hover:bg-panel-soft hover:text-ink',
                ].join(' ')}
              >
                <LayoutGrid size={14} aria-hidden="true" />
                Todo
                <span className="tabular text-[10px] opacity-70">{products.length}</span>
              </button>
              {categories.map((category) => {
                const active = categoryId === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setCategoryId(active ? null : category.id)}
                    aria-pressed={active}
                    className={[
                      'inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[11px] font-semibold transition-colors',
                      active
                        ? 'border-accent/60 bg-accent/12 text-accent'
                        : 'border-line bg-panel text-muted hover:bg-panel-soft hover:text-ink',
                    ].join(' ')}
                  >
                    {category.name}
                    <span className="tabular text-[10px] opacity-70">{category.count}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 px-0.5">
              <p className="text-[11px] text-subtle">
                {loading
                  ? 'Cargando catálogo…'
                  : `${visibleProducts.length} ${visibleProducts.length === 1 ? 'producto' : 'productos'} disponibles`}
              </p>
              <p className="hidden items-center gap-1.5 text-[10px] text-subtle sm:flex">
                <ScanLine size={13} aria-hidden="true" />
                Escanea y presiona Enter para agregar
              </p>
            </div>

            <div className="min-h-0 flex-1 lg:overflow-y-auto lg:pr-1">
              {loading ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {Array.from({ length: 8 }, (_, index) => (
                    <div
                      key={index}
                      className="h-[156px] animate-pulse rounded-3xl border border-line bg-panel/60"
                    />
                  ))}
                </div>
              ) : visibleProducts.length === 0 ? (
                <div className="flex min-h-[280px] flex-col items-center justify-center rounded-3xl border border-dashed border-line bg-panel/40 px-6 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-panel-soft text-subtle">
                    <PackageSearch size={24} aria-hidden="true" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-ink">Sin resultados</p>
                  <p className="mt-1 max-w-xs text-xs leading-5 text-muted">
                    Ajusta la búsqueda o cambia de categoría. También puedes escanear el código de
                    barras del producto.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setCategoryId(null);
                    }}
                    className="mt-4 rounded-xl border border-line bg-panel px-4 py-2 text-xs font-semibold text-ink transition-colors hover:bg-panel-soft"
                  >
                    Ver todo el catálogo
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 pb-1 sm:grid-cols-3 xl:grid-cols-4">
                  {visibleProducts.map((product) => (
                    <ProductCard key={product.id} product={product} />
                  ))}
                </div>
              )}
            </div>
          </section>

          <CartPanel totals={totals} shiftOpen={shiftOpen} />
        </div>
      </main>

      {paymentOpen && totals && activeShift && shiftOpen && (
        <PaymentModal
          totalCents={totals.totalCents}
          discountCents={totals.discountCents}
          globalDiscountCents={totals.globalDiscountCents}
          shiftId={activeShift.id}
          onClose={closePayment}
        />
      )}
      {receiptOpen && lastSale && <ReceiptModal sale={lastSale} onClose={closeReceipt} />}
    </>
  );
}
