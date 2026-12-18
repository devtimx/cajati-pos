import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const timestamps = {
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
};

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    pinHash: text('pin_hash').notNull(),
    passwordHash: text('password_hash'),
    role: text('role', { enum: ['ADMIN', 'SUPERVISOR', 'CASHIER'] }).notNull(),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    failedPinAttempts: integer('failed_pin_attempts').notNull().default(0),
    lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
    ...timestamps,
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('LOCAL'),
  },
  (table) => [index('users_role_idx').on(table.role)],
);

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  color: text('color').notNull().default('#3b82f6'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});

export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    barcode: text('barcode').unique(),
    sku: text('sku'),
    name: text('name').notNull(),
    categoryId: text('category_id').references(() => categories.id),
    unit: text('unit', { enum: ['PIECE', 'KG', 'LITER', 'PACKAGE'] })
      .notNull()
      .default('PIECE'),
    costCents: integer('cost_cents').notNull().default(0),
    priceCents: integer('price_cents').notNull(),
    wholesalePriceCents: integer('wholesale_price_cents'),
    wholesaleMinQty: real('wholesale_min_qty'),
    // Basis points avoid floating rates: 1600 = 16%, 0 = 0%, -1 = exempt.
    taxIvaBasisPoints: integer('tax_iva_basis_points').notNull().default(1_600),
    taxIepsBasisPoints: integer('tax_ieps_basis_points').notNull().default(0),
    taxIepsFixedCentsPerUnit: integer('tax_ieps_fixed_cents_per_unit').notNull().default(0),
    pricesIncludeTax: integer('prices_include_tax', { mode: 'boolean' }).notNull().default(true),
    satProductKey: text('sat_product_key').notNull().default('01010101'),
    satUnitKey: text('sat_unit_key').notNull().default('H87'),
    stock: real('stock').notNull().default(0),
    minStock: real('min_stock').notNull().default(0),
    trackInventory: integer('track_inventory', { mode: 'boolean' }).notNull().default(true),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('LOCAL'),
  },
  (table) => [
    index('products_name_idx').on(table.name),
    index('products_sku_idx').on(table.sku),
    index('products_category_idx').on(table.categoryId),
    index('products_active_idx').on(table.active),
  ],
);

export const customers = sqliteTable(
  'customers',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    phone: text('phone'),
    rfc: text('rfc'),
    fiscalRegime: text('fiscal_regime'),
    zipCode: text('zip_code'),
    creditLimitCents: integer('credit_limit_cents').notNull().default(0),
    currentDebtCents: integer('current_debt_cents').notNull().default(0),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
    ...timestamps,
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('LOCAL'),
  },
  (table) => [index('customers_name_idx').on(table.name), index('customers_rfc_idx').on(table.rfc)],
);

export const cashShifts = sqliteTable(
  'cash_shifts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    openedAt: integer('opened_at', { mode: 'timestamp_ms' }).notNull(),
    closedAt: integer('closed_at', { mode: 'timestamp_ms' }),
    openingCashCents: integer('opening_cash_cents').notNull(),
    expectedCashCents: integer('expected_cash_cents'),
    declaredCashCents: integer('declared_cash_cents'),
    differenceCents: integer('difference_cents'),
    notes: text('notes'),
    status: text('status', { enum: ['OPEN', 'CLOSED'] }).notNull().default('OPEN'),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('LOCAL'),
  },
  (table) => [
    index('cash_shifts_user_idx').on(table.userId),
    index('cash_shifts_status_idx').on(table.status),
  ],
);

export const cashMovements = sqliteTable(
  'cash_movements',
  {
    id: text('id').primaryKey(),
    shiftId: text('shift_id')
      .notNull()
      .references(() => cashShifts.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type', {
      enum: [
        'OPENING',
        'SALE',
        'SALE_CANCEL',
        'SALE_REFUND',
        'WITHDRAWAL',
        'DEPOSIT',
        'EXPENSE',
      ],
    }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    referenceType: text('reference_type'),
    referenceId: text('reference_id'),
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('LOCAL'),
  },
  (table) => [index('cash_movements_shift_idx').on(table.shiftId)],
);

export const sales = sqliteTable(
  'sales',
  {
    id: text('id').primaryKey(),
    folio: integer('folio').notNull().unique(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    shiftId: text('shift_id')
      .notNull()
      .references(() => cashShifts.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    customerId: text('customer_id').references(() => customers.id),
    subtotalCents: integer('subtotal_cents').notNull(),
    taxIvaCents: integer('tax_iva_cents').notNull(),
    taxIepsCents: integer('tax_ieps_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),
    cashTenderedCents: integer('cash_tendered_cents').notNull().default(0),
    changeCents: integer('change_cents').notNull().default(0),
    notes: text('notes'),
    status: text('status', { enum: ['COMPLETED', 'CANCELLED'] }).notNull().default('COMPLETED'),
    cancelledAt: integer('cancelled_at', { mode: 'timestamp_ms' }),
    cancelledByUserId: text('cancelled_by_user_id').references(() => users.id),
    cancellationReason: text('cancellation_reason'),
    cancelledInShiftId: text('cancelled_in_shift_id').references(() => cashShifts.id),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('LOCAL'),
  },
  (table) => [
    index('sales_shift_idx').on(table.shiftId),
    index('sales_customer_idx').on(table.customerId),
    index('sales_created_at_idx').on(table.createdAt),
    index('sales_status_idx').on(table.status),
  ],
);

export const saleItems = sqliteTable(
  'sale_items',
  {
    id: text('id').primaryKey(),
    saleId: text('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    unit: text('unit', { enum: ['PIECE', 'KG', 'LITER', 'PACKAGE'] })
      .notNull()
      .default('PIECE'),
    quantity: real('quantity').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    unitCostCents: integer('unit_cost_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    subtotalCents: integer('subtotal_cents').notNull(),
    taxIvaCents: integer('tax_iva_cents').notNull(),
    taxIepsCents: integer('tax_ieps_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
  },
  (table) => [
    index('sale_items_sale_idx').on(table.saleId),
    index('sale_items_product_idx').on(table.productId),
  ],
);

export const salePayments = sqliteTable(
  'sale_payments',
  {
    id: text('id').primaryKey(),
    saleId: text('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    method: text('method', {
      enum: ['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'CREDIT'],
    }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    reference: text('reference'),
  },
  (table) => [index('sale_payments_sale_idx').on(table.saleId)],
);

export const saleReturn = sqliteTable(
  'sale_returns',
  {
    id: text('id').primaryKey(),
    saleId: text('sale_id')
      .notNull()
      .references(() => sales.id),
    shiftId: text('shift_id')
      .notNull()
      .references(() => cashShifts.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
    taxIvaCents: integer('tax_iva_cents').notNull(),
    taxIepsCents: integer('tax_ieps_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('PENDING'),
  },
  (table) => [
    index('sale_returns_sale_idx').on(table.saleId),
    index('sale_returns_shift_idx').on(table.shiftId),
    index('sale_returns_created_idx').on(table.createdAt),
  ],
);

export const saleReturnItems = sqliteTable(
  'sale_return_items',
  {
    id: text('id').primaryKey(),
    returnId: text('return_id')
      .notNull()
      .references(() => saleReturn.id, { onDelete: 'cascade' }),
    saleLineId: text('sale_line_id')
      .notNull()
      .references(() => saleItems.id),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    productNameSnapshot: text('product_name_snapshot').notNull(),
    unit: text('unit', { enum: ['PIECE', 'KG', 'LITER', 'PACKAGE'] })
      .notNull()
      .default('PIECE'),
    quantity: real('quantity').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    unitCostCents: integer('unit_cost_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    subtotalCents: integer('subtotal_cents').notNull(),
    taxIvaCents: integer('tax_iva_cents').notNull(),
    taxIepsCents: integer('tax_ieps_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
  },
  (table) => [
    index('sale_return_items_return_idx').on(table.returnId),
    index('sale_return_items_sale_line_idx').on(table.saleLineId),
  ],
);

export const saleReturnPayments = sqliteTable(
  'sale_return_payments',
  {
    id: text('id').primaryKey(),
    returnId: text('return_id')
      .notNull()
      .references(() => saleReturn.id, { onDelete: 'cascade' }),
    method: text('method', {
      enum: ['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'CREDIT'],
    }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    reference: text('reference'),
  },
  (table) => [index('sale_return_payments_return_idx').on(table.returnId)],
);

export const inventoryMovements = sqliteTable(
  'inventory_movements',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    type: text('type', {
      enum: ['IN_PURCHASE', 'OUT_SALE', 'ADJUSTMENT', 'RETURN'],
    }).notNull(),
    quantity: real('quantity').notNull(),
    unitCostCents: integer('unit_cost_cents').notNull().default(0),
    referenceType: text('reference_type'),
    referenceId: text('reference_id'),
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('PENDING'),
  },
  (table) => [
    index('inventory_movements_product_idx').on(table.productId),
    index('inventory_movements_reference_idx').on(table.referenceType, table.referenceId),
    index('inventory_movements_created_idx').on(table.createdAt),
  ],
);

export const customerPayments = sqliteTable(
  'customer_payments',
  {
    id: text('id').primaryKey(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    shiftId: text('shift_id').references(() => cashShifts.id),
    amountCents: integer('amount_cents').notNull(),
    method: text('method', {
      enum: ['CASH', 'CARD', 'TRANSFER', 'VOUCHER'],
    }).notNull(),
    reference: text('reference'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    syncStatus: text('sync_status', { enum: ['LOCAL', 'PENDING', 'SYNCED'] })
      .notNull()
      .default('PENDING'),
  },
  (table) => [index('customer_payments_customer_idx').on(table.customerId)],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id),
    authorizerUserId: text('authorizer_user_id').references(() => users.id),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    detailsJson: text('details_json'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('audit_logs_action_idx').on(table.action),
    index('audit_logs_created_idx').on(table.createdAt),
  ],
);

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
});
