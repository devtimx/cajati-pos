import { describe, expect, it } from 'vitest';
import type { PaymentMethod, Sale, SaleLine, SaleReturn } from './entities';
import {
  allocateProportional,
  allocateReturnPayments,
  computeSaleReturnLines,
  cumulativeProratedCents,
  isSaleFullyReturned,
  returnedQuantityMilliByLine,
  toMilliQuantity,
} from './returns';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');

function createSaleLine(overrides: Partial<SaleLine> = {}): SaleLine {
  return {
    id: 'line-1',
    saleId: 'sale-1',
    productId: 'prod-1',
    productNameSnapshot: 'Refresco',
    unit: 'PIECE',
    quantity: 3,
    unitPriceCents: 1_000,
    unitCostCents: 500,
    discountCents: 100,
    subtotalCents: 900,
    taxIvaCents: 144,
    taxIepsCents: 0,
    totalCents: 1_044,
    ...overrides,
  };
}

function createSale(
  lines: SaleLine[],
  payments: Array<[PaymentMethod, number]>,
  overrides: Partial<Sale> = {},
): Sale {
  const totalCents = payments.reduce((total, [, amount]) => total + amount, 0);
  return {
    id: 'sale-1',
    folio: 1,
    idempotencyKey: 'returns-test-sale-1',
    shiftId: 'shift-1',
    userId: 'user-1',
    customerId: null,
    subtotalCents: lines.reduce((total, line) => total + line.subtotalCents, 0),
    taxIvaCents: lines.reduce((total, line) => total + line.taxIvaCents, 0),
    taxIepsCents: lines.reduce((total, line) => total + line.taxIepsCents, 0),
    discountCents: lines.reduce((total, line) => total + line.discountCents, 0),
    totalCents,
    cashTenderedCents: 0,
    changeCents: 0,
    notes: null,
    status: 'COMPLETED',
    cancelledAt: null,
    cancelledByUserId: null,
    cancellationReason: null,
    cancelledInShiftId: null,
    createdAt: FIXED_DATE,
    lines,
    payments: payments.map(([method, amountCents], index) => ({
      id: `payment-${index + 1}`,
      saleId: 'sale-1',
      method,
      amountCents,
      reference: null,
    })),
    ...overrides,
  };
}

function createReturn(overrides: Partial<SaleReturn>): SaleReturn {
  return {
    id: 'return-1',
    saleId: 'sale-1',
    shiftId: 'shift-1',
    userId: 'user-1',
    reason: 'Producto dañado',
    subtotalCents: 0,
    taxIvaCents: 0,
    taxIepsCents: 0,
    discountCents: 0,
    totalCents: 0,
    createdAt: FIXED_DATE,
    items: [],
    payments: [],
    syncStatus: 'PENDING',
    ...overrides,
  };
}

describe('returns domain math', () => {
  it('convierte cantidades a mili-unidades y rechaza cantidades inválidas', () => {
    expect(toMilliQuantity(1)).toBe(1_000);
    expect(toMilliQuantity(0.25)).toBe(250);
    expect(toMilliQuantity(1.5)).toBe(1_500);
    expect(toMilliQuantity(0.001)).toBe(1);

    for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 0.000_1]) {
      expect(() => toMilliQuantity(invalid)).toThrow();
    }
  });

  it('prorratea por cantidad acumulada con redondeo mitad hacia arriba en BigInt', () => {
    expect(cumulativeProratedCents(100, 3_000, 1_000)).toBe(33);
    expect(cumulativeProratedCents(100, 3_000, 2_000)).toBe(67);
    expect(cumulativeProratedCents(100, 3_000, 3_000)).toBe(100);
    expect(cumulativeProratedCents(101, 2_000, 1_000)).toBe(51);
    expect(cumulativeProratedCents(195, 3_000, 1_000)).toBe(65);
    expect(cumulativeProratedCents(0, 1_500, 700)).toBe(0);

    // Sum of cumulative steps always equals the exact original total.
    const total = 1_044;
    const quantity = 3_000;
    let previous = 0;
    let sum = 0;
    for (let index = 1; index <= 3_000; index += 1) {
      const current = cumulativeProratedCents(total, quantity, index);
      sum += current - previous;
      previous = current;
    }
    expect(sum).toBe(total);
    expect(previous).toBe(total);
  });

  it('reparte un monto proporcionalmente con el método del mayor residuo', () => {
    expect(allocateProportional(100, [100, 100, 100])).toEqual([34, 33, 33]);
    expect(allocateProportional(5, [2, 10])).toEqual([1, 4]);
    expect(allocateProportional(0, [5, 5])).toEqual([0, 0]);
    expect(allocateProportional(300, [100, 200])).toEqual([100, 200]);
    expect(allocateProportional(7, [0, 10, 10])).toEqual([0, 4, 3]);

    expect(() => allocateProportional(10, [1, 2])).toThrow();
    expect(() => allocateProportional(1, [0, 0])).toThrow();
    expect(() => allocateProportional(1, [-1, 2])).toThrow();
    expect(() => allocateProportional(-1, [1])).toThrow();
  });

  it('reembolsa por método proporcionalmente al pago original y agrupa métodos repetidos', () => {
    const sale = createSale([createSaleLine()], [
      ['CASH', 1_000],
      ['CARD', 2_000],
      ['CASH', 500],
    ]);

    expect(allocateReturnPayments(sale, 0)).toEqual([]);
    expect(allocateReturnPayments(sale, 3_500)).toEqual([
      { method: 'CASH', amountCents: 1_500 },
      { method: 'CARD', amountCents: 2_000 },
    ]);
    expect(allocateReturnPayments(sale, 1_000)).toEqual([
      { method: 'CASH', amountCents: 429 },
      { method: 'CARD', amountCents: 571 },
    ]);
    expect(() => allocateReturnPayments(sale, 3_501)).toThrow();
  });

  it('acumula cantidades devueltas por línea y detecta la devolución total', () => {
    const lineA = createSaleLine({ id: 'line-a', quantity: 2 });
    const lineB = createSaleLine({ id: 'line-b', quantity: 1 });
    const sale = createSale([lineA, lineB], [['CASH', 3_132]]);
    const partial = createReturn({
      id: 'return-1',
      items: [
        {
          id: 'item-1',
          returnId: 'return-1',
          saleLineId: 'line-a',
          productId: 'prod-1',
          productNameSnapshot: 'Refresco',
          unit: 'PIECE',
          quantity: 1.5,
          unitPriceCents: 1_000,
          unitCostCents: 500,
          discountCents: 50,
          subtotalCents: 450,
          taxIvaCents: 72,
          taxIepsCents: 0,
          totalCents: 522,
        },
      ],
    });

    expect(Array.from(returnedQuantityMilliByLine([partial]).entries())).toEqual([['line-a', 1_500]]);
    expect(isSaleFullyReturned(sale, [])).toBe(false);
    expect(isSaleFullyReturned(sale, [partial])).toBe(false);

    const rest = createReturn({
      id: 'return-2',
      items: [
        {
          ...partial.items[0]!,
          id: 'item-2',
          returnId: 'return-2',
          saleLineId: 'line-a',
          quantity: 0.5,
        },
        {
          ...partial.items[0]!,
          id: 'item-3',
          returnId: 'return-2',
          saleLineId: 'line-b',
          quantity: 1,
        },
      ],
    });
    expect(isSaleFullyReturned(sale, [partial, rest])).toBe(true);
    expect(isSaleFullyReturned(sale, [])).toBe(false);
  });

  it('calcula devoluciones parciales sucesivas sin desviar centavos y completa exacto el total', () => {
    const line = createSaleLine();
    const sale = createSale([line], [['CASH', 1_044]]);

    const first = computeSaleReturnLines(sale, [], [{ saleLineId: line.id, quantity: 1 }])[0]!;
    expect(first).toMatchObject({
      quantity: 1,
      quantityMilli: 1_000,
      newlyReturnedMilli: 1_000,
      discountCents: 33,
      subtotalCents: 300,
      taxIvaCents: 48,
      totalCents: 348,
    });
    const firstReturn = createReturn({
      id: 'return-1',
      items: [{ id: 'item-1', returnId: 'return-1', ...toItemFields(first) }],
    });

    const second = computeSaleReturnLines(sale, [firstReturn], [
      { saleLineId: line.id, quantity: 1 },
    ])[0]!;
    expect(second).toMatchObject({
      discountCents: 34,
      subtotalCents: 300,
      taxIvaCents: 48,
      totalCents: 348,
    });
    const secondReturn = createReturn({
      id: 'return-2',
      items: [{ id: 'item-2', returnId: 'return-2', ...toItemFields(second) }],
    });

    const third = computeSaleReturnLines(sale, [firstReturn, secondReturn], [
      { saleLineId: line.id, quantity: 1 },
    ])[0]!;
    expect(third).toMatchObject({
      discountCents: 33,
      subtotalCents: 300,
      taxIvaCents: 48,
      totalCents: 348,
    });

    const totals = [first, second, third];
    expect(totals.reduce((total, item) => total + item.totalCents, 0)).toBe(line.totalCents);
    expect(totals.reduce((total, item) => total + item.subtotalCents, 0)).toBe(line.subtotalCents);
    expect(totals.reduce((total, item) => total + item.discountCents, 0)).toBe(line.discountCents);
    expect(totals.reduce((total, item) => total + item.taxIvaCents, 0)).toBe(line.taxIvaCents);

    const allAtOnce = computeSaleReturnLines(sale, [], [
      { saleLineId: line.id, quantity: line.quantity },
    ])[0]!;
    expect(allAtOnce).toMatchObject({
      discountCents: line.discountCents,
      subtotalCents: line.subtotalCents,
      taxIvaCents: line.taxIvaCents,
      taxIepsCents: line.taxIepsCents,
      totalCents: line.totalCents,
    });
  });

  it('reconcilia subtotal + impuestos = total en devoluciones parciales con centavos nones', () => {
    const line = createSaleLine({
      id: 'line-taxed',
      quantity: 2,
      subtotalCents: 3_033,
      taxIvaCents: 524,
      taxIepsCents: 243,
      discountCents: 0,
      totalCents: 3_800,
    });
    const sale = createSale([line], [['CASH', 3_800]]);

    const first = computeSaleReturnLines(sale, [], [
      { saleLineId: line.id, quantity: 1 },
    ])[0]!;
    expect(first).toMatchObject({
      subtotalCents: 1_516,
      taxIvaCents: 262,
      taxIepsCents: 122,
      totalCents: 1_900,
    });
    expect(first.subtotalCents + first.taxIvaCents + first.taxIepsCents).toBe(first.totalCents);

    const firstReturn = createReturn({
      id: 'return-1',
      items: [{ id: 'item-1', returnId: 'return-1', ...toItemFields(first) }],
    });
    const second = computeSaleReturnLines(sale, [firstReturn], [
      { saleLineId: line.id, quantity: 1 },
    ])[0]!;
    expect(second).toMatchObject({
      subtotalCents: 1_517,
      taxIvaCents: 262,
      taxIepsCents: 121,
      totalCents: 1_900,
    });
    expect(second.subtotalCents + second.taxIvaCents + second.taxIepsCents).toBe(second.totalCents);
    expect(first.totalCents + second.totalCents).toBe(line.totalCents);
    expect(first.subtotalCents + second.subtotalCents).toBe(line.subtotalCents);
    expect(first.taxIvaCents + second.taxIvaCents).toBe(line.taxIvaCents);
    expect(first.taxIepsCents + second.taxIepsCents).toBe(line.taxIepsCents);
  });

  it('rechaza líneas desconocidas, repetidas o cantidades que exceden lo vendido', () => {
    const line = createSaleLine({ quantity: 2 });
    const sale = createSale([line], [['CASH', 696]]);
    const expectCode = (work: () => unknown, code: string) => {
      try {
        work();
      } catch (error) {
        expect(error).toMatchObject({ code });
        return;
      }
      throw new Error(`Expected operation to reject with ${code}`);
    };

    expectCode(
      () => computeSaleReturnLines(sale, [], [{ saleLineId: 'line-inexistente', quantity: 1 }]),
      'RETURN_QUANTITY_EXCEEDED',
    );
    expectCode(
      () => computeSaleReturnLines(sale, [], [{ saleLineId: line.id, quantity: 3 }]),
      'RETURN_QUANTITY_EXCEEDED',
    );
    expectCode(
      () =>
        computeSaleReturnLines(sale, [], [
          { saleLineId: line.id, quantity: 1 },
          { saleLineId: line.id, quantity: 1 },
        ]),
      'INVALID_QUANTITY',
    );

    const previousReturn = createReturn({
      id: 'return-1',
      items: [
        {
          id: 'item-1',
          returnId: 'return-1',
          saleLineId: line.id,
          productId: 'prod-1',
          productNameSnapshot: 'Refresco',
          unit: 'PIECE',
          quantity: 1.5,
          unitPriceCents: 1_000,
          unitCostCents: 500,
          discountCents: 50,
          subtotalCents: 450,
          taxIvaCents: 72,
          taxIepsCents: 0,
          totalCents: 522,
        },
      ],
    });
    expectCode(
      () =>
        computeSaleReturnLines(sale, [previousReturn], [{ saleLineId: line.id, quantity: 0.501 }]),
      'RETURN_QUANTITY_EXCEEDED',
    );
    expect(
      computeSaleReturnLines(sale, [previousReturn], [{ saleLineId: line.id, quantity: 0.5 }])[0],
    ).toMatchObject({ quantity: 0.5, quantityMilli: 500 });
  });
});

function toItemFields(draft: ReturnType<typeof computeSaleReturnLines>[number]) {
  return {
    saleLineId: draft.saleLine.id,
    productId: draft.saleLine.productId,
    productNameSnapshot: draft.saleLine.productNameSnapshot,
    unit: draft.saleLine.unit,
    quantity: draft.quantity,
    unitPriceCents: draft.saleLine.unitPriceCents,
    unitCostCents: draft.saleLine.unitCostCents,
    discountCents: draft.discountCents,
    subtotalCents: draft.subtotalCents,
    taxIvaCents: draft.taxIvaCents,
    taxIepsCents: draft.taxIepsCents,
    totalCents: draft.totalCents,
  };
}
