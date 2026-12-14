export type UserRole = 'ADMIN' | 'SUPERVISOR' | 'CASHIER';
export type ProductUnit = 'PIECE' | 'KG' | 'LITER' | 'PACKAGE';
export type SyncStatus = 'LOCAL' | 'PENDING' | 'SYNCED';
export type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER' | 'VOUCHER' | 'CREDIT';
export type SaleStatus = 'COMPLETED' | 'CANCELLED';
export type ShiftStatus = 'OPEN' | 'CLOSED';
export type InventoryMovementType = 'IN_PURCHASE' | 'OUT_SALE' | 'ADJUSTMENT' | 'RETURN';

export interface User {
  id: string;
  name: string;
  role: UserRole;
  active: boolean;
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
  createdAt: Date;
}

export interface CashShift {
  id: string;
  userId: string;
  openedAt: Date;
  closedAt: Date | null;
  openingCashCents: number;
  expectedCashCents: number | null;
  declaredCashCents: number | null;
  status: ShiftStatus;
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
