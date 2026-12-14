import {
  Apple,
  Coffee,
  Cookie,
  Milk,
  Package,
  Plus,
  Sandwich,
  ShoppingBasket,
  SprayCan,
  type LucideIcon,
} from 'lucide-react';
import { formatCents } from '../../core/domain/money';
import type { Product } from '../../core/domain/entities';
import { formatQuantity, taxLabel, unitLabel } from '../lib/format';
import { usePosStore } from '../store/pos-store';

const CATEGORY_STYLES: Record<string, { color: string; icon: LucideIcon }> = {
  'cat-bebidas': { color: '#38bdf8', icon: Coffee },
  'cat-botanas': { color: '#f59e0b', icon: Cookie },
  'cat-panaderia': { color: '#fbbf24', icon: Sandwich },
  'cat-lacteos': { color: '#93c5fd', icon: Milk },
  'cat-despensa': { color: '#a78bfa', icon: ShoppingBasket },
  'cat-limpieza': { color: '#2dd4bf', icon: SprayCan },
  'cat-frutas': { color: '#4ade80', icon: Apple },
};

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const addProduct = usePosStore((state) => state.addProduct);
  const inCart = usePosStore(
    (state) => state.cart.find((entry) => entry.product.id === product.id)?.quantity ?? 0,
  );

  const style = CATEGORY_STYLES[product.categoryId ?? ''] ?? {
    color: '#94a3b8',
    icon: Package,
  };
  const CategoryIcon = style.icon;
  const outOfStock = product.trackInventory && product.stock <= 0;
  const lowStock = product.trackInventory && !outOfStock && product.stock <= product.minStock;

  return (
    <button
      type="button"
      disabled={outOfStock}
      onClick={() => addProduct(product)}
      aria-label={`Agregar ${product.name} al ticket`}
      className="group relative flex min-h-[156px] flex-col rounded-3xl border border-line bg-panel p-4 text-left transition-[transform,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:border-accent/45 hover:bg-panel-soft active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0 disabled:hover:border-line disabled:hover:bg-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
          style={{ backgroundColor: `${style.color}1c`, color: style.color }}
          aria-hidden="true"
        >
          <CategoryIcon size={20} />
        </span>
        <span
          className={[
            'rounded-full px-2 py-1 text-[10px] font-bold',
            outOfStock
              ? 'bg-danger/10 text-danger'
              : lowStock
                ? 'bg-warning/10 text-warning'
                : 'bg-panel-soft text-muted',
          ].join(' ')}
        >
          {outOfStock
            ? 'Agotado'
            : product.trackInventory
              ? `${formatQuantity(product.stock)} ${unitLabel(product.unit)}`
              : 'Sin inventario'}
        </span>
      </div>

      <div className="mt-3 flex-1">
        <h3 className="line-clamp-2 text-sm font-semibold leading-5 text-ink">{product.name}</h3>
        <p className="mt-1 truncate text-[11px] text-subtle">
          {product.sku ?? product.barcode ?? 'Sin SKU'}
          <span className="mx-1.5 text-line">·</span>
          {taxLabel(product)}
        </p>
      </div>

      <div className="mt-3 flex items-end justify-between gap-2">
        <p className="tabular text-lg font-bold tracking-tight text-ink">
          {formatCents(product.priceCents)}
        </p>
        <span
          className={[
            'flex h-8 w-8 items-center justify-center rounded-full transition-colors',
            outOfStock
              ? 'bg-panel-soft text-subtle'
              : inCart > 0
                ? 'bg-accent text-canvas'
                : 'bg-panel-soft text-muted group-hover:bg-accent group-hover:text-canvas',
          ].join(' ')}
          aria-hidden="true"
        >
          <Plus size={16} strokeWidth={2.5} />
        </span>
      </div>

      {inCart > 0 && (
        <span className="absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-canvas bg-accent px-1.5 text-[10px] font-black text-canvas">
          {formatQuantity(inCart)}
        </span>
      )}
    </button>
  );
}
