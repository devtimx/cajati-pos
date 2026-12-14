import { describe, expect, it } from 'vitest';
import { calculateCart, calculateCartLine } from './cart';

const tax = {
  ivaBasisPoints: 1_600,
  iepsBasisPoints: 0,
  iepsFixedCentsPerUnit: 0,
  pricesIncludeTax: true,
};

describe('calculateCart', () => {
  it('calcula una línea con descuento antes de impuestos', () => {
    const line = calculateCartLine({
      productId: 'p1',
      productName: 'Producto',
      quantity: 1,
      unitPriceCents: 11_600,
      unitCostCents: 8_000,
      discountCents: 1_160,
      tax,
    });

    expect(line.grossCents).toBe(11_600);
    expect(line.taxableAmountCents).toBe(10_440);
    expect(line.baseCents).toBe(9_000);
    expect(line.ivaCents).toBe(1_440);
    expect(line.totalCents).toBe(10_440);
  });

  it('suma varias líneas y conserva la cuadratura de centavos', () => {
    const cart = calculateCart([
      {
        productId: 'p1',
        productName: 'Producto 1',
        quantity: 2,
        unitPriceCents: 1_900,
        unitCostCents: 1_000,
        discountCents: 0,
        tax: { ...tax, iepsBasisPoints: 800 },
      },
      {
        productId: 'p2',
        productName: 'Producto 2',
        quantity: 0.25,
        unitPriceCents: 3_290,
        unitCostCents: 1_890,
        discountCents: 0,
        tax: { ...tax, ivaBasisPoints: 0 },
      },
    ]);

    expect(cart.totalCents).toBe(4_623);
    expect(cart.subtotalCents + cart.taxIepsCents + cart.taxIvaCents).toBe(cart.totalCents);
    expect(cart.lines).toHaveLength(2);
  });

  it('rechaza descuentos mayores al importe de la línea', () => {
    expect(() =>
      calculateCartLine({
        productId: 'p1',
        productName: 'Producto',
        quantity: 1,
        unitPriceCents: 100,
        unitCostCents: 50,
        discountCents: 101,
        tax,
      }),
    ).toThrowError(/descuento/i);
  });

  it('rechaza un carrito vacío', () => {
    expect(() => calculateCart([])).toThrowError(/al menos un producto/i);
  });
});
