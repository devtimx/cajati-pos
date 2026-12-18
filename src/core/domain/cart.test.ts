import { describe, expect, it } from 'vitest';
import {
  PREDEFINED_DISCOUNT_BASIS_POINTS,
  calculateCart,
  calculateCartLine,
  cartDiscountBaseCents,
} from './cart';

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

function baseLine(
  productId: string,
  unitPriceCents: number,
  overrides: Partial<Parameters<typeof calculateCartLine>[0]> = {},
) {
  return {
    productId,
    productName: `Producto ${productId}`,
    quantity: 1,
    unitPriceCents,
    unitCostCents: 100,
    discountCents: 0,
    tax: { ...tax, ivaBasisPoints: 0 },
    ...overrides,
  };
}

describe('calculateCart global discounts', () => {
  it('reparte el descuento global por mayor residuo sin perder centavos', () => {
    const cart = calculateCart(
      [baseLine('p1', 100), baseLine('p2', 200), baseLine('p3', 300)],
      { globalDiscountCents: 10 },
    );

    expect(cart.lines.map((line) => line.globalDiscountCents)).toEqual([2, 3, 5]);
    expect(cart.globalDiscountCents).toBe(10);
    expect(cart.manualDiscountCents).toBe(0);
    expect(cart.discountCents).toBe(10);
    expect(cart.preGlobalAmountCents).toBe(600);
    expect(cart.totalCents).toBe(590);
    expect(cartDiscountBaseCents(cart.lines)).toBe(600);
  });

  it('resuelve empates de residuo por orden de línea y reparte también centavos impares', () => {
    const cart = calculateCart([baseLine('p1', 1_000), baseLine('p2', 1_000)], {
      globalDiscountCents: 1,
    });

    expect(cart.lines.map((line) => line.globalDiscountCents)).toEqual([1, 0]);
    expect(cart.totalCents).toBe(1_999);

    const equalRemainders = calculateCart(
      [baseLine('p1', 100), baseLine('p2', 100), baseLine('p3', 100)],
      { globalDiscountCents: 100 },
    );
    expect(equalRemainders.lines.map((line) => line.globalDiscountCents)).toEqual([34, 33, 33]);
    expect(equalRemainders.totalCents).toBe(200);
  });

  it('separa descuento manual y global antes de impuestos', () => {
    const cart = calculateCart(
      [
        baseLine('p1', 11_600, { discountCents: 1_600 }),
        baseLine('p2', 11_600),
      ],
      { globalDiscountCents: 2_160 },
    );

    expect(cart.manualDiscountCents).toBe(1_600);
    expect(cart.globalDiscountCents).toBe(2_160);
    expect(cart.preGlobalAmountCents).toBe(21_600);
    expect(cart.discountCents).toBe(3_760);
    expect(cart.lines[0]).toMatchObject({
      manualDiscountCents: 1_600,
      globalDiscountCents: 1_000,
      discountCents: 2_600,
      taxableAmountCents: 9_000,
      totalCents: 9_000,
    });
    expect(cart.lines[1]).toMatchObject({
      manualDiscountCents: 0,
      globalDiscountCents: 1_160,
      discountCents: 1_160,
      taxableAmountCents: 10_440,
      totalCents: 10_440,
    });
    expect(cart.totalCents).toBe(19_440);
    expect(cart.subtotalCents + cart.taxIepsCents + cart.taxIvaCents).toBe(cart.totalCents);
  });

  it('calcula IVA incluido sobre el importe después del descuento global', () => {
    const cart = calculateCart(
      [baseLine('p1', 11_600, { tax })],
      { globalDiscountCents: 1_160 },
    );

    expect(cart.lines[0]).toMatchObject({
      grossCents: 11_600,
      globalDiscountCents: 1_160,
      taxableAmountCents: 10_440,
      baseCents: 9_000,
      ivaCents: 1_440,
      totalCents: 10_440,
    });
    expect(cart.taxIvaCents).toBe(1_440);
    expect(cart.subtotalCents).toBe(9_000);
  });

  it('rechaza descuentos globales mayores al importe descontable o inválidos', () => {
    const lines = [baseLine('p1', 1_000, { discountCents: 200 }), baseLine('p2', 500)];

    expect(() => calculateCart(lines, { globalDiscountCents: 1_301 })).toThrowError(
      /descuento global/i,
    );
    expect(() => calculateCart(lines, { globalDiscountCents: -1 })).toThrowError(
      /descuento global/i,
    );
    expect(() => calculateCart(lines, { globalDiscountCents: 1.5 })).toThrowError(
      /descuento global/i,
    );
    expect(calculateCart(lines, { globalDiscountCents: 1_300 }).totalCents).toBe(0);
  });

  it('expone los porcentajes predefinidos 5, 10, 15 y 20 %', () => {
    expect(PREDEFINED_DISCOUNT_BASIS_POINTS).toEqual([500, 1_000, 1_500, 2_000]);
  });
});
