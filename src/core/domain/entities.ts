export type UserRole = 'ADMIN' | 'SUPERVISOR' | 'CASHIER';
export type ProductUnit = 'PIECE' | 'KG' | 'LITER' | 'PACKAGE';
export type SyncStatus = 'LOCAL' | 'PENDING' | 'SYNCED';
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'VOUCHER' | 'CREDIT';
export type SaleStatus = 'COMPLETED' | 'CANCELLED';
export type ShiftStatus = 'OPEN' | 'CLOSED';
export type InventoryMovementType = 'IN_PURCHASE' | 'OUT_SALE' | 'ADJUSTMENT' | 'RETURN';
export type CashMovementType =
  | 'OPENING'
  | 'SALE'
  | 'SALE_CANCEL'
  | 'WITHDRAWAL'
  | 'DEPOSIT'
  | 'EXPENSE';

/** Local account. `pinHash` is produced by the infrastructure PinHasher port. */
export interface User {
  id: string;
  name: string;
  role: UserRole;
  active: boolean;
  pinHash: string;
  failedPinAttempts: number;
  lockedUntil: Date | null;
}

export interface Category {
  id: string;
  name: string;
  color: string;
}

export interface Product {
  id: string;
  barcode: string | null;
  sku: string | null;
  name: string;
  categoryId: string | null;
  categoryName: string | null;
  unit: ProductUnit;
  costCents: number;
  priceCents: number;
  wholesalePriceCents: number | null;
  wholesaleMinQty: number | null;
  taxIvaBasisPoints: number;
  taxIepsBasisPoints: number;
  taxIepsFixedCentsPerUnit: number;
  pricesIncludeTax: boolean;
  satProductKey: string;
  satUnitKey: string;
  stock: number;
  minStock: number;
  trackInventory: boolean;
  active: boolean;
  updatedAt: Date;
  syncStatus: SyncStatus;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  rfc: string | null;
  fiscalRegime: string | null;
  zipCode: string | null;
  creditLimitCents: number;
  currentDebtCents: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/** Abono a cuenta. `CREDIT` is intentionally not a valid payment method here. */
export interface CustomerPayment {
  id: string;
  customerId: string;
  userId: string;
  shiftId: string | null;
  amountCents: number;
  method: Exclude<PaymentMethod, 'CREDIT'>;
  reference: string | null;
  createdAt: Date;
  syncStatus: SyncStatus;
}

export interface BusinessSettings {
  businessName: string;
  rfc: string;
  address: string;
  phone: string;
  ticketFooter: string;
}

export interface CashShift {
  id: string;
  userId: string;
  openedAt: Date;
  closedAt: Date | null;
  openingCashCents: number;
  expectedCashCents: number | null;
  declaredCashCents: number | null;
  differenceCents: number | null;
  notes: string | null;
  status: ShiftStatus;
}

export interface CashMovement {
  id: string;
  shiftId: string;
  userId: string;
  type: CashMovementType;
  amountCents: number;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  createdAt: Date;
  syncStatus: SyncStatus;
}

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  authorizerUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  detailsJson: string | null;
  createdAt: Date;
}

export interface SaleLine {
  id: string;
  saleId: string;
  productId: string;
  productNameSnapshot: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number;
  discountCents: number;
  subtotalCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  totalCents: number;
}

export interface SalePayment {
  id: string;
  saleId: string;
  method: PaymentMethod;
  amountCents: number;
  reference: string | null;
}

export interface Sale {
  id: string;
  folio: number;
  idempotencyKey: string;
  shiftId: string;
  userId: string;
  customerId: string | null;
  subtotalCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  totalCents: number;
  cashTenderedCents: number;
  changeCents: number;
  notes: string | null;
  status: SaleStatus;
  createdAt: Date;
  lines: SaleLine[];
  payments: SalePayment[];
}

export interface InventoryMovement {
  id: string;
  productId: string;
  type: InventoryMovementType;
  quantity: number;
  unitCostCents: number;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  createdAt: Date;
  syncStatus: SyncStatus;
}
