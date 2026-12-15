import { AppError } from './errors';

/** Security policy for local PIN access. */
export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;
export const MAX_FAILED_PIN_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 5;

export function isValidPinFormat(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_MIN_LENGTH},${PIN_MAX_LENGTH}}$`).test(pin);
}

export function assertValidPinFormat(pin: string): void {
  if (!isValidPinFormat(pin)) {
    throw new AppError(
      'INVALID_PIN_FORMAT',
      `El PIN debe tener entre ${PIN_MIN_LENGTH} y ${PIN_MAX_LENGTH} dígitos numéricos.`,
      { length: pin.length },
    );
  }
}

export function isLocked(user: { lockedUntil: Date | null }, now: Date): boolean {
  return user.lockedUntil !== null && user.lockedUntil.getTime() > now.getTime();
}

export function nextLockUntil(now: Date): Date {
  return new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000);
}

export function remainingLockSeconds(user: { lockedUntil: Date | null }, now: Date): number {
  if (!user.lockedUntil) {
    return 0;
  }
  return Math.max(0, Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1_000));
}
