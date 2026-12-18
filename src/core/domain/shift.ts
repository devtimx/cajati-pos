import type {
  CashMovement,
  CashMovementType,
  CashShift,
  PaymentMethod,
  Sale,
  SaleReturn,
} from './entities';

export const PAYMENT_METHOD_ORDER: readonly PaymentMethod[] = [
  'CASH',
  'CARD',
  'TRANSFER',
  'VOUCHER',
  'CREDIT',
];

export interface ShiftPaymentTotal {
  method: PaymentMethod;
  count: number;
  amountCents: number;
}

export interface ShiftSummary {
  shift: CashShift;
  salesCount: number;
  grossSalesCents: number;
  cashSalesCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  payments: ShiftPaymentTotal[];
  movements: CashMovement[];
  withdrawalsCents: number;
  depositsCents: number;
  expensesCents: number;
  /** Partial returns processed during the shift. */
  returnsCents: number;
  /** Cash refunded through `SALE_REFUND` movements (partial returns and cross-shift cancellations). */
  refundCashCents: number;
  expectedCashCents: number;
  generatedAt: Date;
}

function sumMovements(movements: readonly CashMovement[], type: CashMovementType): number {
  return movements
    .filter((movement) => movement.type === type)
    .reduce((total, movement) => total + movement.amountCents, 0);
}

/**
 * Cash drawn from the drawer during the shift. `OPENING` is intentionally
 * excluded because `openingCashCents` already represents it; counting both
 * would double the expected cash.
 */
export function cashSalesOf(sales: readonly Sale[]): number {
  return sales
    .filter((sale) => sale.status === 'COMPLETED')
    .flatMap((sale) => sale.payments)
    .filter((payment) => payment.method === 'CASH')
    .reduce((total, payment) => total + payment.amountCents, 0);
}

export function calculateExpectedCash(
  shift: CashShift,
  sales: readonly Sale[],
  movements: readonly CashMovement[],
): number {
  return (
    shift.openingCashCents +
    cashSalesOf(sales) +
    sumMovements(movements, 'DEPOSIT') -
    sumMovements(movements, 'WITHDRAWAL') -
    sumMovements(movements, 'EXPENSE') -
    sumMovements(movements, 'SALE_REFUND')
  );
}

export function summarizeShift(
  shift: CashShift,
  sales: readonly Sale[],
  movements: readonly CashMovement[],
  generatedAt: Date,
  saleReturns: readonly SaleReturn[] = [],
): ShiftSummary {
  const completedSales = sales.filter((sale) => sale.status === 'COMPLETED');
  // `SALE_CANCEL` is informational: cancelled sales are already excluded from
  // the completed totals and from `cashSalesOf`, so it must never be summed
  // again by `calculateExpectedCash`. `SALE_REFUND` is a real cash outflow and
  // is explicitly subtracted.
  const operationalMovements = movements.filter(
    (movement) =>
      movement.type === 'WITHDRAWAL' ||
      movement.type === 'DEPOSIT' ||
      movement.type === 'EXPENSE' ||
      movement.type === 'SALE_CANCEL' ||
      movement.type === 'SALE_REFUND',
  );

  const paymentTotals = new Map<PaymentMethod, ShiftPaymentTotal>();
  for (const method of PAYMENT_METHOD_ORDER) {
    paymentTotals.set(method, { method, count: 0, amountCents: 0 });
  }
  for (const sale of completedSales) {
    for (const payment of sale.payments) {
      const entry = paymentTotals.get(payment.method);
      if (entry) {
        entry.count += 1;
        entry.amountCents += payment.amountCents;
      }
    }
  }
  for (const saleReturn of saleReturns) {
    for (const payment of saleReturn.payments) {
      const entry = paymentTotals.get(payment.method);
      if (entry) {
        entry.count -= 1;
        entry.amountCents -= payment.amountCents;
      }
    }
  }

  const returnsCents = saleReturns.reduce((total, saleReturn) => total + saleReturn.totalCents, 0);
  const refundCashCents = sumMovements(operationalMovements, 'SALE_REFUND');

  return {
    shift,
    salesCount: completedSales.length,
    grossSalesCents:
      completedSales.reduce((total, sale) => total + sale.totalCents, 0) - returnsCents,
    cashSalesCents: cashSalesOf(completedSales) - refundCashCents,
    taxIvaCents:
      completedSales.reduce((total, sale) => total + sale.taxIvaCents, 0) -
      saleReturns.reduce((total, saleReturn) => total + saleReturn.taxIvaCents, 0),
    taxIepsCents:
      completedSales.reduce((total, sale) => total + sale.taxIepsCents, 0) -
      saleReturns.reduce((total, saleReturn) => total + saleReturn.taxIepsCents, 0),
    discountCents:
      completedSales.reduce((total, sale) => total + sale.discountCents, 0) -
      saleReturns.reduce((total, saleReturn) => total + saleReturn.discountCents, 0),
    payments: PAYMENT_METHOD_ORDER.map(
      (method) => paymentTotals.get(method) ?? { method, count: 0, amountCents: 0 },
    ),
    movements: operationalMovements,
    withdrawalsCents: sumMovements(operationalMovements, 'WITHDRAWAL'),
    depositsCents: sumMovements(operationalMovements, 'DEPOSIT'),
    expensesCents: sumMovements(operationalMovements, 'EXPENSE'),
    returnsCents,
    refundCashCents,
    expectedCashCents: calculateExpectedCash(shift, completedSales, operationalMovements),
    generatedAt,
  };
}
