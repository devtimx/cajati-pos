import { describe, expect, it } from 'vitest';
import type { Product, Sale } from '../../core/domain/entities';
import { cartEntriesToLines, usePosStore } from './pos-store';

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
    cancelledAt: null,
    cancelledByUserId: null,
    cancellationReason: null,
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

describe('usePosStore global discounts', () => {
  it('clamps the global discount to the discounted ticket base and resets on clear/sale', () => {
    const store = usePosStore.getState();
    store.clearCart();
    store.addProduct(product({ id: 'prod-1', priceCents: 1_900 }));
    store.addProduct(product({ id: 'prod-2', priceCents: 1_000, name: 'Producto 2' }));

    store.setGlobalDiscount(500);
    expect(usePosStore.getState().globalDiscountCents).toBe(500);

    store.setGlobalDiscount(99_999);
    expect(usePosStore.getState().globalDiscountCents).toBe(2_900);

    store.setGlobalDiscount(-50);
    expect(usePosStore.getState().globalDiscountCents).toBe(0);

    store.setGlobalDiscount(2_000);
    store.setLineDiscount('prod-1', 1_500);
    store.setLineDiscount('prod-2', 1_000);
    expect(usePosStore.getState().globalDiscountCents).toBe(400);

    store.setLineDiscount('prod-1', 0);
    expect(usePosStore.getState().globalDiscountCents).toBe(400);

    store.setQuantity('prod-1', 2);
    expect(usePosStore.getState().globalDiscountCents).toBe(400);

    store.setLineDiscount('prod-1', 0);
    store.setLineDiscount('prod-2', 0);
    store.setGlobalDiscount(4_800);
    expect(usePosStore.getState().globalDiscountCents).toBe(4_800);

    store.remove('prod-2');
    expect(usePosStore.getState().globalDiscountCents).toBe(3_800);

    store.setGlobalDiscount(1_000);
    store.recordSale(sale());
    expect(usePosStore.getState().globalDiscountCents).toBe(0);
    expect(usePosStore.getState().cart).toEqual([]);
  });

  it('maps cart entries to agnostic domain lines with tax profile', () => {
    const lines = cartEntriesToLines([
      {
        product: product({
          id: 'prod-1',
          priceCents: 1_900,
          costCents: 1_150,
          taxIvaBasisPoints: 1_600,
          taxIepsBasisPoints: 800,
          taxIepsFixedCentsPerUnit: 0,
          pricesIncludeTax: true,
        }),
        quantity: 2,
        discountCents: 300,
      },
    ]);

    expect(lines).toEqual([
      {
        productId: 'prod-1',
        productName: 'Producto de prueba',
        quantity: 2,
        unitPriceCents: 1_900,
        unitCostCents: 1_150,
        discountCents: 300,
        tax: {
          ivaBasisPoints: 1_600,
          iepsBasisPoints: 800,
          iepsFixedCentsPerUnit: 0,
          pricesIncludeTax: true,
        },
      },
    ]);
  });
});
