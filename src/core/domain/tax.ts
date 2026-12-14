import { AppError } from './errors';
import { assertCents, divideRoundHalfUp, percentOfCents, toQuantityMilli } from './money';

/** The product model uses -1 to represent an IVA-exempt product. */
export const IVA_EXEMPT_BASIS_POINTS = -1;

export interface TaxProfile {
  /** 1600 = 16%, 0 = 0%, -1 = exempt. */
  ivaBasisPoints: number;
  /** 800 = 8% IEPS. */
  iepsBasisPoints: number;
  /** Fixed IEPS quota in centavos per unit (e.g. sugary drinks). */
  iepsFixedCentsPerUnit: number;
  /** `true` when the shelf price already includes IEPS + IVA. */
  pricesIncludeTax: boolean;
}

export interface TaxBreakdown {
  baseCents: number;
  ivaCents: number;
  iepsCents: number;
  totalCents: number;
  ivaExempt: boolean;
}

function validateTaxProfile(profile: TaxProfile): void {
  if (!Number.isInteger(profile.ivaBasisPoints) || profile.ivaBasisPoints < -1) {
    throw new AppError('INVALID_TAX_RATE', 'La tasa de IVA no es válida.', {
      ivaBasisPoints: profile.ivaBasisPoints,
    });
  }
  if (
    !Number.isInteger(profile.iepsBasisPoints) ||
    profile.iepsBasisPoints < 0 ||
    !Number.isSafeInteger(profile.iepsFixedCentsPerUnit) ||
    profile.iepsFixedCentsPerUnit < 0
  ) {
    throw new AppError('INVALID_TAX_RATE', 'La tasa o cuota de IEPS no es válida.', {
      iepsBasisPoints: profile.iepsBasisPoints,
      iepsFixedCentsPerUnit: profile.iepsFixedCentsPerUnit,
    });
  }
}

/**
 * Splits a tax-inclusive shelf price into base, IEPS and IVA.
 *
 * Mexican tax order matters: IEPS is part of the IVA base. The result always
 * adds up exactly to the charged amount, which prevents one-cent ticket
 * differences caused by independent rounding.
 */
export function calculateTax(
  amountCents: number,
  quantity: number,
  profile: TaxProfile,
): TaxBreakdown {
  assertCents(amountCents);
  validateTaxProfile(profile);

  const quantityMilli = toQuantityMilli(quantity);
  const ivaExempt = profile.ivaBasisPoints === IVA_EXEMPT_BASIS_POINTS || profile.ivaBasisPoints === 0;
  const ivaRate = ivaExempt ? 0 : profile.ivaBasisPoints;
  const fixedIepsCents = divideRoundHalfUp(
    profile.iepsFixedCentsPerUnit * quantityMilli,
    1_000,
  );

  if (!profile.pricesIncludeTax) {
    const baseCents = amountCents;
    const iepsRateCents = percentOfCents(baseCents, profile.iepsBasisPoints);
    const iepsCents = iepsRateCents + fixedIepsCents;
    const ivaCents = ivaExempt
      ? 0
      : percentOfCents(baseCents + iepsCents, ivaRate);

    return {
      baseCents,
      ivaCents,
      iepsCents,
      totalCents: baseCents + iepsCents + ivaCents,
      ivaExempt,
    };
  }

  const amountWithIeps = ivaExempt
    ? amountCents
    : divideRoundHalfUp(amountCents * 10_000, 10_000 + ivaRate);

  const baseCents = divideRoundHalfUp(
    (amountWithIeps - fixedIepsCents) * 10_000,
    10_000 + profile.iepsBasisPoints,
  );

  if (baseCents < 0) {
    throw new AppError(
      'TAX_CONFIGURATION_INVALID',
      'El precio no alcanza a cubrir la cuota fija de IEPS configurada.',
      { amountCents, fixedIepsCents },
    );
  }

  const iepsRateCents = percentOfCents(baseCents, profile.iepsBasisPoints);
  const iepsCents = iepsRateCents + fixedIepsCents;
  const ivaCents = amountCents - amountWithIeps;
  const verifiedBase = amountWithIeps - iepsCents;

  // The reconciliation protects against accidental profile changes that make
  // the shelf price impossible to decompose into non-negative components.
  if (verifiedBase < 0 || ivaCents < 0 || iepsCents < 0) {
    throw new AppError(
      'TAX_CONFIGURATION_INVALID',
      'La configuración de impuestos no puede descomponerse con el precio actual.',
      { amountCents, profile },
    );
  }

  return {
    baseCents: verifiedBase,
    ivaCents,
    iepsCents,
    totalCents: amountCents,
    ivaExempt,
  };
}
