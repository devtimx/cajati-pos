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
  | 'SALE_NOT_FOUND'
  | 'SALE_NOT_CANCELLABLE'
  | 'RETURN_QUANTITY_EXCEEDED'
  | 'SALE_FULLY_RETURNED'
  | 'CASH_TENDER_INVALID'
  | 'CREDIT_REQUIRES_CUSTOMER'
  | 'CUSTOMER_NOT_FOUND'
  | 'CREDIT_LIMIT_EXCEEDED'
  | 'TAX_CONFIGURATION_INVALID'
  | 'SHIFT_ALREADY_OPEN'
  | 'SHIFT_ACCESS_DENIED'
  | 'INSUFFICIENT_CASH'
  | 'CASH_MOVEMENT_NOTES_REQUIRED'
  | 'PERMISSION_DENIED'
  | 'INVALID_PIN'
  | 'INVALID_PASSWORD'
  | 'INVALID_PASSWORD_FORMAT'
  | 'USER_LOCKED'
  | 'USER_ALREADY_EXISTS'
  | 'LAST_ADMIN_REQUIRED'
  | 'SELF_DEACTIVATION'
  | 'INVALID_PIN_FORMAT'
  | 'INVALID_CREDIT_LIMIT'
  | 'CUSTOMER_INACTIVE'
  | 'CUSTOMER_HAS_DEBT'
  | 'CUSTOMER_PAYMENT_EXCEEDS_DEBT'
  | 'CUSTOMER_PAYMENT_SHIFT_REQUIRED'
  | 'CATEGORY_NOT_FOUND'
  | 'PRODUCT_DUPLICATE'
  | 'INVALID_INVENTORY_MOVEMENT'
  | 'INVALID_CSV'
  | 'INVALID_REPORT_RANGE'
  | 'INVALID_BACKUP'
  | 'BACKUP_CREATE_FAILED'
  | 'BACKUP_RESTORE_FAILED'
  | 'BACKUP_NOT_AVAILABLE'
  | 'BACKUP_PASSPHRASE_REQUIRED'
  | 'INVALID_BACKUP_PASSPHRASE'
  | 'INVALID_BACKUP_RECOVERY_CODE'
  | 'INVALID_BACKUP_SIGNATURE'
  | 'BACKUP_SIGNATURE_REQUIRED'
  | 'SETUP_ALREADY_COMPLETED'
  | 'SETTINGS_NOT_FOUND';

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
