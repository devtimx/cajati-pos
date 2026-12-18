import { describe, expect, it } from 'vitest';
import type { CashMovement, CashShift, PaymentMethod, Sale } from './entities';
import { calculateExpectedCash, summarizeShift } from './shift';

const GENERATED_AT = new Date('2026-12-14T18:00:00.000Z');

function createShift(overrides: Partial<CashShift> = {}): CashShift {
  return {
    id: 'shift-1',
    userId: 'user-1',
    openedAt: new Date('2026-12-14T09:00:00.000Z'),
    closedAt: null,
    openingCashCents: 50_000,
    expectedCashCents: null,
    declaredCashCents: null,
    differenceCents: null,
    notes: null,
    status: 'OPEN',
    ...overrides,
  };
}

function createSale(
  id: string,
  payments: Array<[PaymentMethod, number]>,
  overrides: Partial<Sale> = {},
): Sale {
  const totalCents = payments.reduce((total, [, amount]) => total + amount, 0);
  return {
    id,
    folio: Number(id.replace(/\D/g, '')) || 1,
    idempotencyKey: `key-${id}`,
    shiftId: 'shift-1',
    userId: 'user-1',
    customerId: null,
    subtotalCents: totalCents - 1_000,
    taxIvaCents: 800,
    taxIepsCents: 200,
    discountCents: 0,
    totalCents,
    cashTenderedCents: 0,
    changeCents: 0,
    notes: null,
    status: 'COMPLETED',
    cancelledAt: null,
    cancelledByUserId: null,
    cancellationReason: null,
    createdAt: new Date('2026-12-14T10:00:00.000Z'),
    lines: [],
    payments: payments.map(([method, amountCents], index) => ({
      id: `${id}-payment-${index}`,
      saleId: id,
      method,
      amountCents,
      reference: null,
    })),
    ...overrides,
  };
}

function createMovement(
  id: string,
  type: CashMovement['type'],
  amountCents: number,
): CashMovement {
  return {
    id,
    shiftId: 'shift-1',
    userId: 'user-1',
    type,
    amountCents,
    referenceType: null,
    referenceId: null,
    notes: type === 'EXPENSE' ? 'Pago a proveedor' : null,
    createdAt: new Date('2026-12-14T11:00:00.000Z'),
    syncStatus: 'PENDING',
  };
}

describe('calculateExpectedCash', () => {
  it('suma fondo, ventas de efectivo, depósitos y resta retiros y gastos', () => {
    const shift = createShift();
    const sales = [createSale('sale-1', [['CASH', 19_000]]), createSale('sale-2', [['CARD', 57_000]])];
    const movements = [
      createMovement('move-opening', 'OPENING', 50_000),
      createMovement('move-deposit', 'DEPOSIT', 10_000),
      createMovement('move-withdrawal', 'WITHDRAWAL', 20_000),
      createMovement('move-expense', 'EXPENSE', 5_000),
    ];

    expect(calculateExpectedCash(shift, sales, movements)).toBe(54_000);
  });

  it('excluye ventas canceladas y el movimiento OPENING', () => {
    const shift = createShift();
    const sales = [
      createSale('sale-1', [['CASH', 10_000]]),
      createSale('sale-2', [['CASH', 25_000]], { status: 'CANCELLED' }),
    ];

    expect(calculateExpectedCash(shift, sales, [createMovement('open', 'OPENING', 50_000)])).toBe(
      60_000,
    );
  });

  it('puede quedar negativo cuando los movimientos superan el disponible', () => {
    const shift = createShift({ openingCashCents: 5_000 });
    const movements = [createMovement('withdrawal', 'WITHDRAWAL', 8_000)];

    expect(calculateExpectedCash(shift, [], movements)).toBe(-3_000);
  });
});

describe('summarizeShift', () => {
  it('desglosa ventas, impuestos y pagos por método', () => {
    const shift = createShift();
    const sales = [
      createSale('sale-1', [['CASH', 10_000]]),
      createSale('sale-2', [
        ['CASH', 5_000],
        ['CARD', 5_000],
      ]),
      createSale('sale-3', [['CREDIT', 7_000]]),
      createSale('sale-4', [['CASH', 99_000]], { status: 'CANCELLED' }),
    ];
    const movements = [
      createMovement('open', 'OPENING', 50_000),
      createMovement('deposit', 'DEPOSIT', 2_000),
      createMovement('withdrawal', 'WITHDRAWAL', 1_000),
      createMovement('expense', 'EXPENSE', 500),
    ];

    const summary = summarizeShift(shift, sales, movements, GENERATED_AT);

    expect(summary.salesCount).toBe(3);
    expect(summary.grossSalesCents).toBe(27_000);
    expect(summary.cashSalesCents).toBe(15_000);
    expect(summary.taxIvaCents).toBe(2_400);
    expect(summary.taxIepsCents).toBe(600);
    expect(summary.movements.map((movement) => movement.type)).toEqual([
      'DEPOSIT',
      'WITHDRAWAL',
      'EXPENSE',
    ]);
    expect(summary.depositsCents).toBe(2_000);
    expect(summary.withdrawalsCents).toBe(1_000);
    expect(summary.expensesCents).toBe(500);
    expect(summary.expectedCashCents).toBe(65_500);
    expect(summary.generatedAt).toBe(GENERATED_AT);

    expect(summary.payments).toEqual([
      { method: 'CASH', count: 2, amountCents: 15_000 },
      { method: 'CARD', count: 1, amountCents: 5_000 },
      { method: 'TRANSFER', count: 0, amountCents: 0 },
      { method: 'VOUCHER', count: 0, amountCents: 0 },
      { method: 'CREDIT', count: 1, amountCents: 7_000 },
    ]);
  });

  it('muestra SALE_CANCEL como informativo sin restarlo dos veces del efectivo esperado', () => {
    const shift = createShift();
    const sales = [
      createSale('sale-1', [['CASH', 5_000]]),
      createSale('sale-2', [['CASH', 10_000]], { status: 'CANCELLED' }),
    ];
    const movements = [
      createMovement('open', 'OPENING', 50_000),
      createMovement('cancel', 'SALE_CANCEL', 10_000),
      createMovement('deposit', 'DEPOSIT', 1_000),
    ];

    const summary = summarizeShift(shift, sales, movements, GENERATED_AT);

    expect(summary.salesCount).toBe(1);
    expect(summary.grossSalesCents).toBe(5_000);
    expect(summary.cashSalesCents).toBe(5_000);
    expect(summary.movements.map((movement) => movement.type)).toEqual([
      'SALE_CANCEL',
      'DEPOSIT',
    ]);
    expect(summary.depositsCents).toBe(1_000);
    expect(summary.expectedCashCents).toBe(56_000);
  });
});
