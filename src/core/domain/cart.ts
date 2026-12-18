import { AppError } from './errors';
import { assertCents, divideRoundHalfUp, toQuantityMilli } from './money';
import { calculateTax, type TaxBreakdown, type TaxProfile } from './tax';

export interface CartLineInput {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number;
  /** Manual per-line discount in centavos before ticket-level allocation. */
  discountCents: number;
  tax: TaxProfile;
}

export interface CalculatedCartLine extends Omit<CartLineInput, 'discountCents'>, TaxBreakdown {
  grossCents: number;
  manualDiscountCents: number;
  globalDiscountCents: number;
  /** Effective discount: manual per-line plus the allocated global share. */
  discountCents: number;
  taxableAmountCents: number;
}

export interface CartTotals {
  lines: CalculatedCartLine[];
  subtotalCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  manualDiscountCents: number;
  globalDiscountCents: number;
  /** Sum of gross minus manual discounts, before the ticket-level discount. */
  preGlobalAmountCents: number;
  discountCents: number;
  totalCents: number;
  itemCount: number;
}

export interface CalculateCartOptions {
  /** Ticket-level discount allocated proportionally before taxes. */
  globalDiscountCents?: number;
}

/** Predefined percentage shortcuts exposed by the POS UI (basis points). */
export const PREDEFINED_DISCOUNT_BASIS_POINTS = [500, 1_000, 1_500, 2_000] as const;

function calculateLineGross(unitPriceCents: number, quantity: number): number {
  assertCents(unitPriceCents, 'unitPriceCents');
  return divideRoundHalfUp(unitPriceCents * toQuantityMilli(quantity), 1_000);
}

function buildLine(
  input: CartLineInput,
  grossCents: number,
  manualDiscountCents: number,
  globalDiscountCents: number,
): CalculatedCartLine {
  const taxableAmountCents = grossCents - manualDiscountCents - globalDiscountCents;
  const taxes = calculateTax(taxableAmountCents, input.quantity, input.tax);

  return {
    productId: input.productId,
    productName: input.productName,
    quantity: input.quantity,
    unitPriceCents: input.unitPriceCents,
    unitCostCents: input.unitCostCents,
    tax: input.tax,
    ...taxes,
    grossCents,
    manualDiscountCents,
    globalDiscountCents,
    discountCents: manualDiscountCents + globalDiscountCents,
    taxableAmountCents,
  };
}

function validateLineManualDiscount(input: CartLineInput, grossCents: number): void {
  assertCents(input.discountCents, 'discountCents');
  if (input.discountCents > grossCents) {
    throw new AppError('INVALID_DISCOUNT', 'El descuento no puede exceder el importe de la línea.', {
      productId: input.productId,
      grossCents,
      discountCents: input.discountCents,
    });
  }
}

export function calculateCartLine(input: CartLineInput): CalculatedCartLine {
  assertCents(input.unitPriceCents, 'unitPriceCents');
  assertCents(input.unitCostCents, 'unitCostCents');

  const grossCents = calculateLineGross(input.unitPriceCents, input.quantity);
  validateLineManualDiscount(input, grossCents);
  return buildLine(input, grossCents, input.discountCents, 0);
}

/**
 * Allocates `globalDiscountCents` proportionally to each line's amount after
 * manual discounts using pure integer math. Cents are distributed by largest
 * remainder (ties resolved by line order) so the sum always equals the
 * requested discount and no line is discounted below zero.
 */
function allocateGlobalDiscount(bases: readonly number[], globalDiscountCents: number): number[] {
  if (globalDiscountCents === 0) {
    return bases.map(() => 0);
  }

  const totalBase = bases.reduce((total, base) => total + base, 0);
  const bigTotal = BigInt(totalBase);
  const bigGlobal = BigInt(globalDiscountCents);

  const shares = bases.map((base, index) => {
    const numerator = bigGlobal * BigInt(base);
    return {
      index,
      cents: Number(numerator / bigTotal),
      remainder: numerator % bigTotal,
    };
  });

  let remaining = globalDiscountCents - shares.reduce((total, share) => total + share.cents, 0);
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
    share.cents += 1;
    remaining -= 1;
  }

  const allocated = bases.map(() => 0);
  for (const share of shares) {
    allocated[share.index] = share.cents;
  }
  return allocated;
}

/** Amount over which a ticket-level discount can be applied. */
export function cartDiscountBaseCents(lines: readonly CalculatedCartLine[]): number {
  return lines.reduce((total, line) => total + line.grossCents - line.manualDiscountCents, 0);
}

export function calculateCart(
  lines: readonly CartLineInput[],
  options: CalculateCartOptions = {},
): CartTotals {
  if (lines.length === 0) {
    throw new AppError('EMPTY_CART', 'El ticket debe tener al menos un producto.');
  }

  const globalDiscountCents = options.globalDiscountCents ?? 0;
  if (!Number.isSafeInteger(globalDiscountCents) || globalDiscountCents < 0) {
    throw new AppError('INVALID_DISCOUNT', 'El descuento global no es válido.', {
      globalDiscountCents,
    });
  }

  const prepared = lines.map((input) => {
    assertCents(input.unitPriceCents, 'unitPriceCents');
    assertCents(input.unitCostCents, 'unitCostCents');
    const grossCents = calculateLineGross(input.unitPriceCents, input.quantity);
    validateLineManualDiscount(input, grossCents);
    return {
      input,
      grossCents,
      baseCents: grossCents - input.discountCents,
    };
  });

  const bases = prepared.map((line) => line.baseCents);
  const preGlobalAmountCents = bases.reduce((total, base) => total + base, 0);
  if (globalDiscountCents > preGlobalAmountCents) {
    throw new AppError('INVALID_DISCOUNT', 'El descuento global no puede exceder el importe del ticket.', {
      globalDiscountCents,
      availableCents: preGlobalAmountCents,
    });
  }

  const allocations = allocateGlobalDiscount(bases, globalDiscountCents);
  const calculatedLines = prepared.map((line, index) =>
    buildLine(line.input, line.grossCents, line.input.discountCents, allocations[index] ?? 0),
  );

  let subtotalCents = 0;
  let taxIvaCents = 0;
  let taxIepsCents = 0;
  let manualDiscountCents = 0;
  let appliedGlobalDiscountCents = 0;
  let discountCents = 0;
  let totalCents = 0;
  let itemCount = 0;

  for (const line of calculatedLines) {
    subtotalCents += line.baseCents;
    taxIvaCents += line.ivaCents;
    taxIepsCents += line.iepsCents;
    manualDiscountCents += line.manualDiscountCents;
    appliedGlobalDiscountCents += line.globalDiscountCents;
    discountCents += line.discountCents;
    totalCents += line.totalCents;
    itemCount += line.quantity;
  }

  return {
    lines: calculatedLines,
    subtotalCents,
    taxIvaCents,
    taxIepsCents,
    manualDiscountCents,
    globalDiscountCents: appliedGlobalDiscountCents,
    preGlobalAmountCents,
    discountCents,
    totalCents,
    itemCount,
  };
}
