/**
 * Parses a user-entered peso amount into integer centavos without using
 * floating-point rounding for the final stored value.
 */
export function parseMoneyInput(value: string): number | null {
  const cleaned = value.replace(/[^\d.,-]/g, '').replace(/,/g, '.');
  if (!cleaned || cleaned === '-' || cleaned === '.') {
    return null;
  }

  const [wholePart = '0', ...decimalParts] = cleaned.split('.');
  const whole = Number(wholePart);
  const decimal = decimalParts.join('').slice(0, 3).padEnd(3, '0');
  if (!Number.isFinite(whole) || !Number.isFinite(Number(decimal))) {
    return null;
  }

  const cents = Math.round(whole * 100) + Math.round(Number(`0.${decimal}`) * 100);
  return cents >= 0 ? cents : null;
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2);
}
