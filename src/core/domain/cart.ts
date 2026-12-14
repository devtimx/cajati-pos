import { AppError } from './errors';
import { assertCents, divideRoundHalfUp, toQuantityMilli } from './money';
import { calculateTax, type TaxBreakdown, type TaxProfile } from './tax';

export interface CartLineInput {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number;
  discountCents: number;
  tax: TaxProfile;
}

export interface CalculatedCartLine extends CartLineInput, TaxBreakdown {
  grossCents: number;
  taxableAmountCents: number;
}

export interface CartTotals {
  lines: CalculatedCartLine[];
  subtotalCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  totalCents: number;
  itemCount: number;
}

function calculateLineGross(unitPriceCents: number, quantity: number): number {
  assertCents(unitPriceCents, 'unitPriceCents');
  return divideRoundHalfUp(unitPriceCents * toQuantityMilli(quantity), 1_000);
}

export function calculateCartLine(input: CartLineInput): CalculatedCartLine {
  assertCents(input.unitPriceCents, 'unitPriceCents');
  assertCents(input.unitCostCents, 'unitCostCents');
  assertCents(input.discountCents, 'discountCents');

  const grossCents = calculateLineGross(input.unitPriceCents, input.quantity);
  if (input.discountCents > grossCents) {
    throw new AppError('INVALID_DISCOUNT', 'El descuento no puede exceder el importe de la línea.', {
      productId: input.productId,
      grossCents,
      discountCents: input.discountCents,
    });
  }

  const taxableAmountCents = grossCents - input.discountCents;
  const taxes = calculateTax(taxableAmountCents, input.quantity, input.tax);

  return {
    ...input,
    ...taxes,
    grossCents,
    taxableAmountCents,
  };
}

export function calculateCart(lines: readonly CartLineInput[]): CartTotals {
  if (lines.length === 0) {
    throw new AppError('EMPTY_CART', 'El ticket debe tener al menos un producto.');
  }

  const calculatedLines = lines.map(calculateCartLine);

  return calculatedLines.reduce<CartTotals>(
    (totals, line) => ({
      lines: [...totals.lines, line],
      subtotalCents: totals.subtotalCents + line.baseCents,
      taxIvaCents: totals.taxIvaCents + line.ivaCents,
      taxIepsCents: totals.taxIepsCents + line.iepsCents,
      discountCents: totals.discountCents + line.discountCents,
      totalCents: totals.totalCents + line.totalCents,
      itemCount: totals.itemCount + line.quantity,
    }),
    {
      lines: [],
      subtotalCents: 0,
      taxIvaCents: 0,
      taxIepsCents: 0,
      discountCents: 0,
      totalCents: 0,
      itemCount: 0,
    },
  );
}
