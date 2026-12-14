export type AppErrorCode =
  | 'EMPTY_CART'
  | 'INVALID_QUANTITY'
  | 'INVALID_PRICE'
  | 'INVALID_DISCOUNT'
  | 'INVALID_TAX_RATE'
  | 'INVALID_PAYMENT_AMOUNT'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_INACTIVE'
  | 'INSUFFICIENT_STOCK'
  | 'SHIFT_NOT_FOUND'
  | 'SHIFT_NOT_OPEN'
  | 'SHIFT_USER_MISMATCH'
  | 'USER_NOT_FOUND'
  | 'USER_INACTIVE'
  | 'PAYMENT_AMOUNT_MISMATCH'
  | 'CASH_TENDER_INVALID'
  | 'CREDIT_REQUIRES_CUSTOMER'
  | 'CUSTOMER_NOT_FOUND'
  | 'CREDIT_LIMIT_EXCEEDED'
  | 'TAX_CONFIGURATION_INVALID';

/**
 * Transport-agnostic application error. `code` is the stable contract that a
 * future REST adapter can map to RFC 9457 Problem Details.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: AppErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
