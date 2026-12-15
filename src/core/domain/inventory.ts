import type { InventoryMovement, Product } from './entities';
import { AppError } from './errors';

export function isLowStock(product: Pick<Product, 'active' | 'trackInventory' | 'stock' | 'minStock'>): boolean {
  return product.active && product.trackInventory && product.stock <= product.minStock;
}

/**
 * Signed stock delta for a Kardex movement. Sales always subtract the absolute
 * quantity; manual adjustments carry their own sign (negative = merma/robo).
 */
export function stockDeltaOf(movement: Pick<InventoryMovement, 'type' | 'quantity'>): number {
  switch (movement.type) {
    case 'OUT_SALE':
      return -Math.abs(movement.quantity);
    case 'ADJUSTMENT':
      return movement.quantity;
    case 'IN_PURCHASE':
    case 'RETURN':
      return Math.abs(movement.quantity);
  }
}

export interface StockAdjustmentInput {
  product: Product;
  type: InventoryMovement['type'];
  quantity: number;
}

/**
 * Validates a manual Kardex adjustment against the current stock projection.
 * `OUT_SALE` is reserved for the checkout use case.
 */
export function assertAdjustableMovement(input: StockAdjustmentInput): void {
  const { product, type, quantity } = input;
  if (type === 'OUT_SALE') {
    throw new AppError(
      'INVALID_INVENTORY_MOVEMENT',
      'Las salidas por venta solo se generan al cobrar un ticket.',
      { productId: product.id, type },
    );
  }
  if (!Number.isFinite(quantity) || quantity === 0) {
    throw new AppError('INVALID_INVENTORY_MOVEMENT', 'La cantidad del movimiento no puede ser cero.', {
      productId: product.id,
      quantity,
    });
  }
  if (type !== 'ADJUSTMENT' && quantity < 0) {
    throw new AppError(
      'INVALID_INVENTORY_MOVEMENT',
      'Las entradas y devoluciones deben tener cantidad positiva.',
      { productId: product.id, type, quantity },
    );
  }
  if (type === 'ADJUSTMENT' && quantity < 0 && product.stock + quantity < 0) {
    throw new AppError('INSUFFICIENT_STOCK', 'El ajuste dejaría el stock en negativo.', {
      productId: product.id,
      stock: product.stock,
      quantity,
    });
  }
  if (Math.abs(quantity) > 1_000_000) {
    throw new AppError('INVALID_INVENTORY_MOVEMENT', 'La cantidad excede el límite permitido.', {
      productId: product.id,
      quantity,
    });
  }
}
