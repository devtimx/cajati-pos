import { describe, expect, it } from 'vitest';
import type { Product, Sale } from '../../core/domain/entities';
import { usePosStore } from './pos-store';

function sale(overrides: Partial<Sale> = {}): Sale {
  return {
    id: 'sale-1',
    folio: 1,
    idempotencyKey: 'idem-1',
    shiftId: 'shift-1',
    userId: 'user-1',
    customerId: null,
    subtotalCents: 1_552,
    taxIvaCents: 248,
    taxIepsCents: 0,
    discountCents: 0,
    totalCents: 1_800,
    cashTenderedCents: 5_000,
    changeCents: 3_200,
    notes: null,
    status: 'COMPLETED',
    createdAt: new Date(1),
    lines: [],
    payments: [],
    ...overrides,
  };
}

describe('usePosStore shift summary', () => {  it('hydrates persisted counters and keeps adding completed sales', () => {
    usePosStore.getState().resetShiftSummary();
    usePosStore.getState().hydrateShiftSummary({ saleCount: 2, totalCents: 5_400 });

    expect(usePosStore.getState().shiftSummary).toEqual({
      saleCount: 2,
      totalCents: 5_400,
    });

    usePosStore.getState().recordSale(sale());

    expect(usePosStore.getState().shiftSummary).toEqual({
      saleCount: 3,
      totalCents: 7_200,
    });

    usePosStore.getState().resetShiftSummary();
    expect(usePosStore.getState().shiftSummary).toEqual({
      saleCount: 0,
      totalCents: 0,
    });
  });
});

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    barcode: null,
    sku: null,
    name: 'Producto de prueba',
    categoryId: null,
    categoryName: null,
    unit: 'PIECE',
    costCents: 1_000,
    priceCents: 1_900,
    wholesalePriceCents: null,
    wholesaleMinQty: null,
    taxIvaBasisPoints: 1_600,
    taxIepsBasisPoints: 0,
    taxIepsFixedCentsPerUnit: 0,
    pricesIncludeTax: true,
    satProductKey: '01010101',
    satUnitKey: 'H87',
    stock: 10,
    minStock: 0,
    trackInventory: true,
    active: true,
    updatedAt: new Date(1),
    syncStatus: 'LOCAL',
    ...overrides,
  };
}

describe('usePosStore manual discounts', () => {
  it('stores per-line discounts, clamps them to the line gross and adjusts when quantity drops', () => {
    const store = usePosStore.getState();
    store.clearCart();
    store.addProduct(product());

    expect(usePosStore.getState().cart[0]).toMatchObject({ quantity: 1, discountCents: 0 });

    store.setLineDiscount('prod-1', 500);
    expect(usePosStore.getState().cart[0]?.discountCents).toBe(500);

    store.setLineDiscount('prod-1', 99_999);
    expect(usePosStore.getState().cart[0]?.discountCents).toBe(1_900);

    store.setQuantity('prod-1', 2);
    store.setLineDiscount('prod-1', 3_800);
    expect(usePosStore.getState().cart[0]?.discountCents).toBe(3_800);

    store.setQuantity('prod-1', 1);
    expect(usePosStore.getState().cart[0]?.discountCents).toBe(1_900);

    store.setLineDiscount('prod-1', -100);
    expect(usePosStore.getState().cart[0]?.discountCents).toBe(0);
  });
});
