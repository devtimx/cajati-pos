import type { PaymentMethod, Sale, SaleLine, SaleReturn } from './entities';
import { AppError } from './errors';

/**
 * Pure integer math for partial returns.
 *
 * Amounts are prorated using cumulative returned quantities: the amount for a
 * return is `cumulative(newQty) - cumulative(alreadyReturnedQty)` where each
 * cumulative share uses exact BigInt half-up rounding. This guarantees that
 * returning the whole line through any sequence of partial returns adds up
 * exactly to the original line amount (no drifting cents).
 */
export function toMilliQuantity(quantity: number): number {
  const milli = Math.round(quantity * 1_000);
  if (!Number.isFinite(quantity) || quantity <= 0 || milli <= 0) {
    throw new AppError('INVALID_QUANTITY', 'La cantidad debe ser mayor a cero.', { quantity });
  }
  return milli;
}

export function cumulativeProratedCents(
  totalCents: number,
  totalQuantityMilli: number,
  cumulativeQuantityMilli: number,
): number {
  if (
    !Number.isSafeInteger(totalCents) ||
    totalCents < 0 ||
    !Number.isSafeInteger(totalQuantityMilli) ||
    totalQuantityMilli <= 0 ||
    !Number.isSafeInteger(cumulativeQuantityMilli) ||
    cumulativeQuantityMilli < 0
  ) {
    throw new Error('cumulativeProratedCents recibió operandos inválidos.');
  }
  if (cumulativeQuantityMilli >= totalQuantityMilli) {
    return totalCents;
  }
  const numerator = 2n * BigInt(totalCents) * BigInt(cumulativeQuantityMilli);
  const denominator = 2n * BigInt(totalQuantityMilli);
  return Number((numerator + BigInt(totalQuantityMilli)) / denominator);
}

/**
 * Splits `totalCents` proportionally across `weights` using BigInt largest
 * remainder. The returned shares always sum exactly to `totalCents` and never
 * exceed their weight when `totalCents <= sum(weights)`.
 */
export function allocateProportional(totalCents: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
    throw new Error('allocateProportional recibió un total inválido.');
  }
  const safeWeights = weights.map((weight) => {
    if (!Number.isSafeInteger(weight) || weight < 0) {
      throw new Error('allocateProportional recibió pesos inválidos.');
    }
    return weight;
  });
  const sum = safeWeights.reduce((total, weight) => total + weight, 0);
  if (sum <= 0) {
    if (totalCents === 0) {
      return safeWeights.map(() => 0);
    }
    throw new Error('allocateProportional requiere pesos positivos.');
  }
  if (totalCents > sum) {
    throw new Error('allocateProportional no puede repartir más que la suma de pesos.');
  }
  const bigTotal = BigInt(totalCents);
  const bigSum = BigInt(sum);
  const shares = safeWeights.map((weight, index) => {
    const numerator = bigTotal * BigInt(weight);
    return {
      index,
      cents: Number(numerator / bigSum),
      remainder: numerator % bigSum,
    };
  });
  let remaining = totalCents - shares.reduce((total, share) => total + share.cents, 0);
  const byRemainder = [...shares].sort((left, right) => {
    if (left.remainder === right.remainder) {
      return left.index - right.index;
    }
    return left.remainder > right.remainder ? -1 : 1;
  });
  for (const share of byRemainder) {
    if (remaining <= 0) {
      break;
    }
    if (share.cents < safeWeights[share.index]!) {
      share.cents += 1;
      remaining -= 1;
    }
  }
  const allocated = safeWeights.map(() => 0);
  for (const share of shares) {
    allocated[share.index] = share.cents;
  }
  return allocated;
}

/** Total returned quantity (milli-units) per sale line across existing returns. */
export function returnedQuantityMilliByLine(
  saleReturns: readonly SaleReturn[],
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const saleReturn of saleReturns) {
    for (const item of saleReturn.items) {
      const milli = Math.round(item.quantity * 1_000);
      totals.set(item.saleLineId, (totals.get(item.saleLineId) ?? 0) + milli);
    }
  }
  return totals;
}

export function isSaleFullyReturned(
  sale: Sale,
  saleReturns: readonly SaleReturn[],
): boolean {
  const returned = returnedQuantityMilliByLine(saleReturns);
  return (
    sale.lines.length > 0 &&
    sale.lines.every((line) => {
      const total = Math.round(line.quantity * 1_000);
      return (returned.get(line.id) ?? 0) >= total;
    })
  );
}

export interface SaleReturnItemDraft {
  saleLine: SaleLine;
  quantity: number;
  quantityMilli: number;
  newlyReturnedMilli: number;
  discountCents: number;
  subtotalCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  totalCents: number;
}

export interface SaleReturnLineRequest {
  saleLineId: string;
  quantity: number;
}

/**
 * Computes the prorated amounts of a return without mutating state. Throws
 * `RETURN_QUANTITY_EXCEEDED` when a requested line exceeds its sold quantity.
 */
export function computeSaleReturnLines(
  sale: Sale,
  existingReturns: readonly SaleReturn[],
  requestedLines: readonly SaleReturnLineRequest[],
): SaleReturnItemDraft[] {
  const returned = returnedQuantityMilliByLine(existingReturns);
  const linesById = new Map(sale.lines.map((line) => [line.id, line]));
  const requestedByLine = new Map<string, { quantity: number; quantityMilli: number }>();

  for (const requested of requestedLines) {
    if (requestedByLine.has(requested.saleLineId)) {
      throw new AppError('INVALID_QUANTITY', 'No se puede repetir la misma línea en una devolución.', {
        saleLineId: requested.saleLineId,
      });
    }
    const saleLine = linesById.get(requested.saleLineId);
    if (!saleLine) {
      throw new AppError('RETURN_QUANTITY_EXCEEDED', 'La línea no pertenece a la venta.', {
        saleLineId: requested.saleLineId,
      });
    }
    const requestedMilli = toMilliQuantity(requested.quantity);
    const soldMilli = Math.round(saleLine.quantity * 1_000);
    const already = returned.get(saleLine.id) ?? 0;
    if (already + requestedMilli > soldMilli) {
      throw new AppError(
        'RETURN_QUANTITY_EXCEEDED',
        'La cantidad a devolver excede la cantidad vendida.',
        {
          saleLineId: saleLine.id,
          soldQuantity: saleLine.quantity,
          alreadyReturnedMilli: already,
          requestedMilli: already + requestedMilli,
        },
      );
    }
    requestedByLine.set(requested.saleLineId, {
      quantity: requested.quantity,
      quantityMilli: requestedMilli,
    });
  }

  return requestedLines.map((requested) => {
    const saleLine = linesById.get(requested.saleLineId)!;
    const requestedDraft = requestedByLine.get(requested.saleLineId)!;
    const soldMilli = Math.round(saleLine.quantity * 1_000);
    const alreadyMilli = returned.get(saleLine.id) ?? 0;
    const previousCumulative = alreadyMilli;
    const nextCumulative = alreadyMilli + requestedDraft.quantityMilli;
    const share = (totalCents: number): number =>
      cumulativeProratedCents(totalCents, soldMilli, nextCumulative) -
      cumulativeProratedCents(totalCents, soldMilli, previousCumulative);
    const totalCents = share(saleLine.totalCents);
    const taxIvaCents = share(saleLine.taxIvaCents);
    const taxIepsCents = share(saleLine.taxIepsCents);
    // Subtotal absorbs rounding so each return reconciles
    // (subtotal + IVA + IEPS = total) while cumulative taxes stay exact,
    // matching the tax-inclusive convention used by `calculateTax`.
    const subtotalCents = totalCents - taxIvaCents - taxIepsCents;

    return {
      saleLine,
      quantity: requestedDraft.quantity,
      quantityMilli: requestedDraft.quantityMilli,
      newlyReturnedMilli: nextCumulative - previousCumulative,
      discountCents: share(saleLine.discountCents),
      subtotalCents,
      taxIvaCents,
      taxIepsCents,
      totalCents,
    };
  });
}

export interface SaleReturnPaymentDraft {
  method: PaymentMethod;
  amountCents: number;
}

/**
 * Refunds a return amount back through the original sale's payment methods in
 * proportion to their weights. Multiple payments with the same method are
 * merged into a single refund row per method, in first-appearance order.
 */
export function allocateReturnPayments(
  sale: Sale,
  refundTotalCents: number,
): SaleReturnPaymentDraft[] {
  const methodOrder: PaymentMethod[] = [];
  const totalsByMethod = new Map<PaymentMethod, number>();
  for (const payment of sale.payments) {
    if (!totalsByMethod.has(payment.method)) {
      methodOrder.push(payment.method);
      totalsByMethod.set(payment.method, 0);
    }
    totalsByMethod.set(
      payment.method,
      (totalsByMethod.get(payment.method) ?? 0) + payment.amountCents,
    );
  }
  const weights = methodOrder.map((method) => totalsByMethod.get(method) ?? 0);
  const shares = allocateProportional(refundTotalCents, weights);
  return methodOrder
    .map((method, index) => ({ method, amountCents: shares[index] ?? 0 }))
    .filter((payment) => payment.amountCents > 0);
}
