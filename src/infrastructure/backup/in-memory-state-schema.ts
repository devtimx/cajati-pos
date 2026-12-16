import { z } from 'zod';

/**
 * Full structural validation for in-memory (demo) backups. JSON restores are
 * untrusted input, so every entity and nested sale line/payment is checked
 * before the snapshot replaces live state.
 */
const idSchema = z.string().trim().min(1).max(64);
const textSchema = z.string();
const nullableTextSchema = z.string().nullable();
const dateSchema = z.date().refine((date) => !Number.isNaN(date.getTime()), {
  message: 'Fecha inválida.',
});
const nullableDateSchema = dateSchema.nullable();
const nonNegativeIntSchema = z.number().int().min(0).safe();
const positiveIntSchema = z.number().int().positive().safe();
const signedIntSchema = z.number().int().safe();
const quantitySchema = z.number().finite();
const syncStatusSchema = z.enum(['LOCAL', 'PENDING', 'SYNCED']);
const roleSchema = z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']);
const paymentMethodSchema = z.enum(['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'CREDIT']);
const customerPaymentMethodSchema = paymentMethodSchema.exclude(['CREDIT']);

const userSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(80),
  role: roleSchema,
  active: z.boolean(),
  pinHash: z.string().min(1),
  failedPinAttempts: z.number().int().min(0).safe(),
  lockedUntil: nullableDateSchema,
});

const categorySchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(120),
  color: textSchema,
});

const productSchema = z.object({
  id: idSchema,
  barcode: nullableTextSchema,
  sku: nullableTextSchema,
  name: z.string().trim().min(1),
  categoryId: z.string().nullable(),
  categoryName: textSchema.nullable(),
  unit: z.enum(['PIECE', 'KG', 'LITER', 'PACKAGE']),
  costCents: nonNegativeIntSchema,
  priceCents: nonNegativeIntSchema,
  wholesalePriceCents: nonNegativeIntSchema.nullable(),
  wholesaleMinQty: quantitySchema.nullable(),
  taxIvaBasisPoints: signedIntSchema,
  taxIepsBasisPoints: signedIntSchema,
  taxIepsFixedCentsPerUnit: nonNegativeIntSchema,
  pricesIncludeTax: z.boolean(),
  satProductKey: z.string(),
  satUnitKey: z.string(),
  stock: quantitySchema,
  minStock: quantitySchema,
  trackInventory: z.boolean(),
  active: z.boolean(),
  updatedAt: dateSchema,
  syncStatus: syncStatusSchema,
});

const customerSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(120),
  phone: nullableTextSchema,
  rfc: nullableTextSchema,
  fiscalRegime: nullableTextSchema,
  zipCode: nullableTextSchema,
  creditLimitCents: nonNegativeIntSchema,
  currentDebtCents: nonNegativeIntSchema,
  active: z.boolean(),
  createdAt: dateSchema,
  updatedAt: dateSchema,
});

const customerPaymentSchema = z.object({
  id: idSchema,
  customerId: idSchema,
  userId: idSchema,
  shiftId: z.string().nullable(),
  amountCents: positiveIntSchema,
  method: customerPaymentMethodSchema,
  reference: nullableTextSchema,
  createdAt: dateSchema,
  syncStatus: syncStatusSchema,
});

const cashShiftSchema = z.object({
  id: idSchema,
  userId: idSchema,
  openedAt: dateSchema,
  closedAt: nullableDateSchema,
  openingCashCents: nonNegativeIntSchema,
  expectedCashCents: nonNegativeIntSchema.nullable(),
  declaredCashCents: nonNegativeIntSchema.nullable(),
  differenceCents: signedIntSchema.nullable(),
  notes: nullableTextSchema,
  status: z.enum(['OPEN', 'CLOSED']),
});

const cashMovementSchema = z.object({
  id: idSchema,
  shiftId: idSchema,
  userId: idSchema,
  type: z.enum(['OPENING', 'SALE', 'SALE_CANCEL', 'WITHDRAWAL', 'DEPOSIT', 'EXPENSE']),
  amountCents: nonNegativeIntSchema,
  referenceType: nullableTextSchema,
  referenceId: nullableTextSchema,
  notes: nullableTextSchema,
  createdAt: dateSchema,
  syncStatus: syncStatusSchema,
});

const auditLogSchema = z.object({
  id: idSchema,
  userId: z.string().nullable(),
  authorizerUserId: z.string().nullable(),
  action: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().nullable(),
  detailsJson: nullableTextSchema,
  createdAt: dateSchema,
});

const saleLineSchema = z.object({
  id: idSchema,
  saleId: idSchema,
  productId: idSchema,
  productNameSnapshot: z.string().min(1),
  quantity: quantitySchema.positive(),
  unitPriceCents: nonNegativeIntSchema,
  unitCostCents: nonNegativeIntSchema,
  discountCents: nonNegativeIntSchema,
  subtotalCents: nonNegativeIntSchema,
  taxIvaCents: nonNegativeIntSchema,
  taxIepsCents: nonNegativeIntSchema,
  totalCents: nonNegativeIntSchema,
});

const salePaymentSchema = z.object({
  id: idSchema,
  saleId: idSchema,
  method: paymentMethodSchema,
  amountCents: positiveIntSchema,
  reference: nullableTextSchema,
});

const saleSchema = z.object({
  id: idSchema,
  folio: positiveIntSchema,
  idempotencyKey: z.string().min(1),
  shiftId: idSchema,
  userId: idSchema,
  customerId: z.string().nullable(),
  subtotalCents: nonNegativeIntSchema,
  taxIvaCents: nonNegativeIntSchema,
  taxIepsCents: nonNegativeIntSchema,
  discountCents: nonNegativeIntSchema,
  totalCents: nonNegativeIntSchema,
  cashTenderedCents: nonNegativeIntSchema,
  changeCents: nonNegativeIntSchema,
  notes: nullableTextSchema,
  status: z.enum(['COMPLETED', 'CANCELLED']),
  createdAt: dateSchema,
  lines: z.array(saleLineSchema),
  payments: z.array(salePaymentSchema),
});

const inventoryMovementSchema = z.object({
  id: idSchema,
  productId: idSchema,
  type: z.enum(['IN_PURCHASE', 'OUT_SALE', 'ADJUSTMENT', 'RETURN']),
  quantity: quantitySchema,
  unitCostCents: nonNegativeIntSchema,
  referenceType: nullableTextSchema,
  referenceId: nullableTextSchema,
  notes: nullableTextSchema,
  createdAt: dateSchema,
  syncStatus: syncStatusSchema,
});

const businessSettingsSchema = z.object({
  businessName: textSchema,
  rfc: textSchema,
  address: textSchema,
  phone: textSchema,
  ticketFooter: textSchema,
});

export const inMemoryStateSchema = z.object({
  users: z.array(userSchema),
  categories: z.array(categorySchema),
  products: z.array(productSchema),
  customers: z.array(customerSchema),
  customerPayments: z.array(customerPaymentSchema),
  shifts: z.array(cashShiftSchema),
  sales: z.array(saleSchema),
  inventoryMovements: z.array(inventoryMovementSchema),
  cashMovements: z.array(cashMovementSchema),
  auditLogs: z.array(auditLogSchema),
  settings: businessSettingsSchema,
  nextFolio: z.number().int().positive().safe(),
});

export type InMemoryStateSnapshot = z.infer<typeof inMemoryStateSchema>;
