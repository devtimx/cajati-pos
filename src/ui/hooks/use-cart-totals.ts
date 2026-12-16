import { useMemo } from 'react';
import { calculateCart, type CartTotals } from '../../core/domain/cart';
import { usePosStore } from '../store/pos-store';

export function useCartTotals(): CartTotals | null {
  const cart = usePosStore((state) => state.cart);

  return useMemo(() => {
    if (cart.length === 0) {
      return null;
    }
    return calculateCart(
      cart.map(({ product, quantity, discountCents }) => ({
        productId: product.id,
        productName: product.name,
        quantity,
        unitPriceCents: product.priceCents,
        unitCostCents: product.costCents,
        discountCents,
        tax: {
          ivaBasisPoints: product.taxIvaBasisPoints,
          iepsBasisPoints: product.taxIepsBasisPoints,
          iepsFixedCentsPerUnit: product.taxIepsFixedCentsPerUnit,
          pricesIncludeTax: product.pricesIncludeTax,
        },
      })),
    );
  }, [cart]);
}
