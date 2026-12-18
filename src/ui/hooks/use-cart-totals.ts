import { useMemo } from 'react';
import { calculateCart, type CartTotals } from '../../core/domain/cart';
import { cartEntriesToLines, usePosStore } from '../store/pos-store';

export function useCartTotals(): CartTotals | null {
  const cart = usePosStore((state) => state.cart);
  const globalDiscountCents = usePosStore((state) => state.globalDiscountCents);

  return useMemo(() => {
    if (cart.length === 0) {
      return null;
    }
    return calculateCart(cartEntriesToLines(cart), { globalDiscountCents });
  }, [cart, globalDiscountCents]);
}
