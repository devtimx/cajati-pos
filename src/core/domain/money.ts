import { AppError } from './errors';

/** All monetary values in CajaTi POS are integer centavos. */
export type Cents = number;

/** Quantities are stored with three decimal places (milli-units). */
export const QUANTITY_SCALE = 1_000;

export function assertCents(value: number, field = 'amountCents'): asserts value is Cents {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError('INVALID_PRICE', `${field} debe ser un entero no negativo en centavos.`, {
      field,
      value,
    });
  }
}

/**
 * Integer half-up division. Using integer arithmetic keeps tax and change
 * calculations deterministic across JavaScript engines.
 */
export function divideRoundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new Error('divideRoundHalfUp recibió operandos inválidos.');
  }

  const sign = numerator < 0 ? -1 : 1;
  const absolute = Math.abs(numerator);
  const rounded = Math.floor((2 * absolute + denominator) / (2 * denominator));
  return sign * rounded;
}

export function toQuantityMilli(quantity: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new AppError('INVALID_QUANTITY', 'La cantidad debe ser mayor a cero.', { quantity });
  }

  const milli = Math.round(quantity * QUANTITY_SCALE);
  if (milli <= 0 || milli > Number.MAX_SAFE_INTEGER) {
    throw new AppError('INVALID_QUANTITY', 'La cantidad no es válida.', { quantity });
  }
  return milli;
}

export function percentOfCents(baseCents: number, basisPoints: number): number {
  return divideRoundHalfUp(baseCents * basisPoints, 10_000);
}

export function formatCents(cents: Cents, options?: { withSymbol?: boolean }): string {
  const formatter = new Intl.NumberFormat('es-MX', {
    style: options?.withSymbol === false ? 'decimal' : 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return formatter.format(cents / 100);
}
