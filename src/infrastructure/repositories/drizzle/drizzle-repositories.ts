import { and, asc, desc, eq, gte, inArray, like, lte, or, sql } from 'drizzle-orm';
import type {
  AuditLogEntry,
  BusinessSettings,
  CashMovement,
  CashShift,
  Category,
  Customer,
  CustomerPayment,
  InventoryMovement,
  PaymentMethod,
  Product,
  Sale,
  SaleLine,
  SalePayment,
  SaleReturn,
  SaleReturnItem,
  SaleReturnPayment,
  User,
} from '../../../core/domain/entities';
import { stockDeltaOf } from '../../../core/domain/inventory';
import type {
  AuditLogRepository,
  CashMovementRepository,
  CategoryRepository,
  CheckoutRepositories,
  CheckoutUnitOfWork,
  CustomerRepository,
  InventoryRepository,
  ProductRepository,
  ProductSearchQuery,
  SaleRepository,
  SaleReturnRepository,
  SettingsRepository,
  ShiftRepository,
  UserRepository,
} from '../../../core/ports/repositories';
import type { AppDatabase } from '../../database/drizzle-types';
import type { CheckoutTransactionSession } from '../../database/transactions';
import type { Clock } from '../../../core/ports/system';
import { SystemClock } from '../../system/system-clock';
import {
  appSettings,
  auditLogs,
  cashMovements,
  cashShifts,
  categories,
  customerPayments,
  customers,
  inventoryMovements,
  products,
  saleItems,
  salePayments,
  saleReturn,
  saleReturnItems,
  saleReturnPayments,
  sales,
  users,
} from '../../database/schema';

type ProductRow = typeof products.$inferSelect;
type SaleRow = typeof sales.$inferSelect;
type SaleItemRow = typeof saleItems.$inferSelect;
type SalePaymentRow = typeof salePayments.$inferSelect;
type SaleReturnRow = typeof saleReturn.$inferSelect;
type SaleReturnItemRow = typeof saleReturnItems.$inferSelect;
type SaleReturnPaymentRow = typeof saleReturnPayments.$inferSelect;
type ShiftRow = typeof cashShifts.$inferSelect;
type CustomerRow = typeof customers.$inferSelect;
type CustomerPaymentRow = typeof customerPayments.$inferSelect;
type UserRow = typeof users.$inferSelect;
type CashMovementRow = typeof cashMovements.$inferSelect;
type CategoryRow = typeof categories.$inferSelect;
type AuditLogRow = typeof auditLogs.$inferSelect;
type InventoryMovementRow = typeof inventoryMovements.$inferSelect;

export const SETTINGS_KEY = 'business';

/**
 * Drizzle emits joined columns without aliases, but both SQLite adapters
 * serialize rows as objects keyed by column name. Selecting `products.name`
 * and `categories.name` unaliased makes the category value overwrite the
 * product name, so the joined column needs a unique label.
 */
const productCategoryName = sql<string | null>`${categories.name}`.as('category_name');

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  businessName: 'Mi negocio',
  rfc: '',
  address: '',
  phone: '',
  ticketFooter: '¡Gracias por su compra!',
};

function mapProduct(row: ProductRow, categoryName: string | null): Product {
  return {
    id: row.id,
    barcode: row.barcode,
    sku: row.sku,
    name: row.name,
    categoryId: row.categoryId,
    categoryName,
    unit: row.unit,
    costCents: row.costCents,
    priceCents: row.priceCents,
    wholesalePriceCents: row.wholesalePriceCents,
    wholesaleMinQty: row.wholesaleMinQty,
    taxIvaBasisPoints: row.taxIvaBasisPoints,
    taxIepsBasisPoints: row.taxIepsBasisPoints,
    taxIepsFixedCentsPerUnit: row.taxIepsFixedCentsPerUnit,
    pricesIncludeTax: row.pricesIncludeTax,
    satProductKey: row.satProductKey,
    satUnitKey: row.satUnitKey,
    stock: row.stock,
    minStock: row.minStock,
    trackInventory: row.trackInventory,
    active: row.active,
    updatedAt: row.updatedAt,
    syncStatus: row.syncStatus,
  };
}

function mapSaleLine(row: SaleItemRow): SaleLine {
  return {
    id: row.id,
    saleId: row.saleId,
    productId: row.productId,
    productNameSnapshot: row.productNameSnapshot,
    unit: row.unit,
    quantity: row.quantity,
    unitPriceCents: row.unitPriceCents,
    unitCostCents: row.unitCostCents,
    discountCents: row.discountCents,
    subtotalCents: row.subtotalCents,
    taxIvaCents: row.taxIvaCents,
    taxIepsCents: row.taxIepsCents,
    totalCents: row.totalCents,
  };
}

function mapSalePayment(row: SalePaymentRow): SalePayment {
  return {
    id: row.id,
    saleId: row.saleId,
    method: row.method,
    amountCents: row.amountCents,
    reference: row.reference,
  };
}

function mapSale(row: SaleRow, items: SaleItemRow[], payments: SalePaymentRow[]): Sale {
  return {
    id: row.id,
    folio: row.folio,
    idempotencyKey: row.idempotencyKey,
    shiftId: row.shiftId,
    userId: row.userId,
    customerId: row.customerId,
    subtotalCents: row.subtotalCents,
    taxIvaCents: row.taxIvaCents,
    taxIepsCents: row.taxIepsCents,
    discountCents: row.discountCents,
    totalCents: row.totalCents,
    cashTenderedCents: row.cashTenderedCents,
    changeCents: row.changeCents,
    notes: row.notes,
    status: row.status,
    cancelledAt: row.cancelledAt,
    cancelledByUserId: row.cancelledByUserId,
    cancellationReason: row.cancellationReason,
    cancelledInShiftId: row.cancelledInShiftId ?? null,
    createdAt: row.createdAt,
    lines: items.map(mapSaleLine),
    payments: payments.map(mapSalePayment),
  };
}

function mapSaleReturnItem(row: SaleReturnItemRow): SaleReturnItem {
  return {
    id: row.id,
    returnId: row.returnId,
    saleLineId: row.saleLineId,
    productId: row.productId,
    productNameSnapshot: row.productNameSnapshot,
    unit: row.unit,
    quantity: row.quantity,
    unitPriceCents: row.unitPriceCents,
    unitCostCents: row.unitCostCents,
    discountCents: row.discountCents,
    subtotalCents: row.subtotalCents,
    taxIvaCents: row.taxIvaCents,
    taxIepsCents: row.taxIepsCents,
    totalCents: row.totalCents,
  };
}

function mapSaleReturnPayment(row: SaleReturnPaymentRow): SaleReturnPayment {
  return {
    id: row.id,
    returnId: row.returnId,
    method: row.method,
    amountCents: row.amountCents,
    reference: row.reference,
  };
}

function mapSaleReturn(
  row: SaleReturnRow,
  items: SaleReturnItemRow[],
  payments: SaleReturnPaymentRow[],
): SaleReturn {
  return {
    id: row.id,
    saleId: row.saleId,
    shiftId: row.shiftId,
    userId: row.userId,
    reason: row.reason,
    subtotalCents: row.subtotalCents,
    taxIvaCents: row.taxIvaCents,
    taxIepsCents: row.taxIepsCents,
    discountCents: row.discountCents,
    totalCents: row.totalCents,
    createdAt: row.createdAt,
    items: items.map(mapSaleReturnItem),
    payments: payments.map(mapSaleReturnPayment),
    syncStatus: row.syncStatus,
  };
}

function mapShift(row: ShiftRow): CashShift {
  return {
    id: row.id,
    userId: row.userId,
    openedAt: row.openedAt,
    closedAt: row.closedAt,
    openingCashCents: row.openingCashCents,
    expectedCashCents: row.expectedCashCents,
    declaredCashCents: row.declaredCashCents,
    differenceCents: row.differenceCents,
    notes: row.notes,
    status: row.status,
  };
}

function mapCashMovement(row: CashMovementRow): CashMovement {
  return {
    id: row.id,
    shiftId: row.shiftId,
    userId: row.userId,
    type: row.type,
    amountCents: row.amountCents,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    notes: row.notes,
    createdAt: row.createdAt,
    syncStatus: row.syncStatus,
  };
}

function mapCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    rfc: row.rfc,
    fiscalRegime: row.fiscalRegime,
    zipCode: row.zipCode,
    creditLimitCents: row.creditLimitCents,
    currentDebtCents: row.currentDebtCents,
    active: row.active,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapCustomerPayment(row: CustomerPaymentRow): CustomerPayment {
  return {
    id: row.id,
    customerId: row.customerId,
    userId: row.userId,
    shiftId: row.shiftId,
    amountCents: row.amountCents,
    method: row.method,
    reference: row.reference,
    createdAt: row.createdAt,
    syncStatus: row.syncStatus,
  };
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    active: row.active,
    pinHash: row.pinHash,
    passwordHash: row.passwordHash ?? null,
    failedPinAttempts: row.failedPinAttempts,
    lockedUntil: row.lockedUntil,
  };
}

function mapCategory(row: CategoryRow): Category {
  return { id: row.id, name: row.name, color: row.color };
}

function mapAuditLog(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    userId: row.userId,
    authorizerUserId: row.authorizerUserId,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    detailsJson: row.detailsJson,
    createdAt: row.createdAt,
  };
}

function mapInventoryMovement(row: InventoryMovementRow): InventoryMovement {
  return {
    id: row.id,
    productId: row.productId,
    type: row.type,
    quantity: row.quantity,
    unitCostCents: row.unitCostCents,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    notes: row.notes,
    createdAt: row.createdAt,
    syncStatus: row.syncStatus,
  };
}

function sanitizeLikeText(text: string): string {
  return text.trim().replace(/[%_]/g, '');
}

export class DrizzleProductRepository implements ProductRepository {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<Product | null> {
    const [row] = await this.db
      .select({ product: products, categoryName: productCategoryName })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(eq(products.id, id))
      .limit(1);
    return row ? mapProduct(row.product, row.categoryName) : null;
  }

  async findByIds(ids: readonly string[]): Promise<Product[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.db
      .select({ product: products, categoryName: productCategoryName })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(inArray(products.id, [...ids]));
    return rows.map((row) => mapProduct(row.product, row.categoryName));
  }

  async search(query?: ProductSearchQuery): Promise<Product[]> {
    const conditions = [eq(products.active, true)];
    if (query?.categoryId) {
      conditions.push(eq(products.categoryId, query.categoryId));
    }
    const text = query?.text ? sanitizeLikeText(query.text) : '';
    if (text) {
      const pattern = `%${text}%`;
      const searchCondition = or(
        like(products.name, pattern),
        like(products.sku, pattern),
        like(products.barcode, pattern),
      );
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }

    const rows = await this.db
      .select({ product: products, categoryName: productCategoryName })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(and(...conditions))
      .orderBy(asc(products.name));
    return rows.map((row) => mapProduct(row.product, row.categoryName));
  }

  async listAll(): Promise<Product[]> {
    const rows = await this.db
      .select({ product: products, categoryName: productCategoryName })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .orderBy(asc(products.name));
    return rows.map((row) => mapProduct(row.product, row.categoryName));
  }

  async save(product: Product): Promise<void> {
    await this.db.insert(products).values({
      id: product.id,
      barcode: product.barcode,
      sku: product.sku,
      name: product.name,
      categoryId: product.categoryId,
      unit: product.unit,
      costCents: product.costCents,
      priceCents: product.priceCents,
      wholesalePriceCents: product.wholesalePriceCents,
      wholesaleMinQty: product.wholesaleMinQty,
      taxIvaBasisPoints: product.taxIvaBasisPoints,
      taxIepsBasisPoints: product.taxIepsBasisPoints,
      taxIepsFixedCentsPerUnit: product.taxIepsFixedCentsPerUnit,
      pricesIncludeTax: product.pricesIncludeTax,
      satProductKey: product.satProductKey,
      satUnitKey: product.satUnitKey,
      stock: product.stock,
      minStock: product.minStock,
      trackInventory: product.trackInventory,
      active: product.active,
      createdAt: product.updatedAt,
      updatedAt: product.updatedAt,
      syncStatus: product.syncStatus,
    });
  }

  async update(product: Product): Promise<void> {
    await this.db
      .update(products)
      .set({
        barcode: product.barcode,
        sku: product.sku,
        name: product.name,
        categoryId: product.categoryId,
        unit: product.unit,
        costCents: product.costCents,
        priceCents: product.priceCents,
        wholesalePriceCents: product.wholesalePriceCents,
        wholesaleMinQty: product.wholesaleMinQty,
        taxIvaBasisPoints: product.taxIvaBasisPoints,
        taxIepsBasisPoints: product.taxIepsBasisPoints,
        taxIepsFixedCentsPerUnit: product.taxIepsFixedCentsPerUnit,
        pricesIncludeTax: product.pricesIncludeTax,
        satProductKey: product.satProductKey,
        satUnitKey: product.satUnitKey,
        minStock: product.minStock,
        trackInventory: product.trackInventory,
        active: product.active,
        updatedAt: product.updatedAt,
        syncStatus: product.syncStatus,
      })
      .where(eq(products.id, product.id));
  }
}

export class DrizzleCategoryRepository implements CategoryRepository {
  constructor(
    private readonly db: AppDatabase,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  async list(): Promise<Category[]> {
    const rows = await this.db.select().from(categories).orderBy(asc(categories.name));
    return rows.map(mapCategory);
  }

  async save(category: Category): Promise<void> {
    const now = this.clock.now();
    await this.db.insert(categories).values({
      id: category.id,
      name: category.name,
      color: category.color,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export class DrizzleSaleRepository implements SaleRepository {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<Sale | null> {
    const [row] = await this.db.select().from(sales).where(eq(sales.id, id)).limit(1);
    if (!row) {
      return null;
    }
    const [sale] = await this.hydrate([row]);
    return sale ?? null;
  }

  async findByFolio(folio: number): Promise<Sale | null> {
    const [row] = await this.db.select().from(sales).where(eq(sales.folio, folio)).limit(1);
    if (!row) {
      return null;
    }
    const [sale] = await this.hydrate([row]);
    return sale ?? null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<Sale | null> {
    const [row] = await this.db
      .select()
      .from(sales)
      .where(eq(sales.idempotencyKey, idempotencyKey))
      .limit(1);
    if (!row) {
      return null;
    }
    const [sale] = await this.hydrate([row]);
    return sale ?? null;
  }

  async listByShiftId(shiftId: string): Promise<Sale[]> {
    const rows = await this.db
      .select()
      .from(sales)
      .where(eq(sales.shiftId, shiftId))
      .orderBy(asc(sales.createdAt), asc(sales.folio));
    return this.hydrate(rows);
  }

  async listBetween(from: Date, to: Date): Promise<Sale[]> {
    const rows = await this.db
      .select()
      .from(sales)
      .where(and(gte(sales.createdAt, from), lte(sales.createdAt, to)))
      .orderBy(asc(sales.createdAt), asc(sales.folio));
    return this.hydrate(rows);
  }

  private async hydrate(rows: SaleRow[]): Promise<Sale[]> {
    if (rows.length === 0) {
      return [];
    }

    const saleIds = rows.map((row) => row.id);
    const [items, payments] = await Promise.all([
      this.db
        .select()
        .from(saleItems)
        .where(inArray(saleItems.saleId, saleIds))
        .orderBy(asc(saleItems.id)),
      this.db
        .select()
        .from(salePayments)
        .where(inArray(salePayments.saleId, saleIds))
        .orderBy(asc(salePayments.id)),
    ]);

    return rows.map((row) =>
      mapSale(
        row,
        items.filter((item) => item.saleId === row.id),
        payments.filter((payment) => payment.saleId === row.id),
      ),
    );
  }

  async nextFolio(): Promise<number> {
    const [row] = await this.db
      .select({ maxFolio: sql<number>`coalesce(max(${sales.folio}), 0)` })
      .from(sales);
    return Number(row?.maxFolio ?? 0) + 1;
  }

  async save(sale: Sale): Promise<void> {
    await this.db.insert(sales).values({
      id: sale.id,
      folio: sale.folio,
      idempotencyKey: sale.idempotencyKey,
      shiftId: sale.shiftId,
      userId: sale.userId,
      customerId: sale.customerId,
      subtotalCents: sale.subtotalCents,
      taxIvaCents: sale.taxIvaCents,
      taxIepsCents: sale.taxIepsCents,
      discountCents: sale.discountCents,
      totalCents: sale.totalCents,
      cashTenderedCents: sale.cashTenderedCents,
      changeCents: sale.changeCents,
      notes: sale.notes,
      status: sale.status,
      cancelledAt: sale.cancelledAt,
      cancelledByUserId: sale.cancelledByUserId,
      cancellationReason: sale.cancellationReason,
      cancelledInShiftId: sale.cancelledInShiftId ?? null,
      createdAt: sale.createdAt,
      syncStatus: 'PENDING',
    });

    await this.db.insert(saleItems).values(
      sale.lines.map((line) => ({
        id: line.id,
        saleId: line.saleId,
        productId: line.productId,
        productNameSnapshot: line.productNameSnapshot,
        unit: line.unit,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
        unitCostCents: line.unitCostCents,
        discountCents: line.discountCents,
        subtotalCents: line.subtotalCents,
        taxIvaCents: line.taxIvaCents,
        taxIepsCents: line.taxIepsCents,
        totalCents: line.totalCents,
      })),
    );

    await this.db.insert(salePayments).values(
      sale.payments.map((payment) => ({
        id: payment.id,
        saleId: payment.saleId,
        method: payment.method satisfies PaymentMethod,
        amountCents: payment.amountCents,
        reference: payment.reference,
      })),
    );
  }

  async update(sale: Sale): Promise<void> {
    await this.db
      .update(sales)
      .set({
        status: sale.status,
        cancelledAt: sale.cancelledAt,
        cancelledByUserId: sale.cancelledByUserId,
        cancellationReason: sale.cancellationReason,
        cancelledInShiftId: sale.cancelledInShiftId ?? null,
        syncStatus: 'PENDING',
      })
      .where(eq(sales.id, sale.id));
  }
}

export class DrizzleSaleReturnRepository implements SaleReturnRepository {
  constructor(private readonly db: AppDatabase) {}

  async save(record: SaleReturn): Promise<void> {
    await this.db.insert(saleReturn).values({
      id: record.id,
      saleId: record.saleId,
      shiftId: record.shiftId,
      userId: record.userId,
      reason: record.reason,
      subtotalCents: record.subtotalCents,
      taxIvaCents: record.taxIvaCents,
      taxIepsCents: record.taxIepsCents,
      discountCents: record.discountCents,
      totalCents: record.totalCents,
      createdAt: record.createdAt,
      syncStatus: record.syncStatus,
    });
    if (record.items.length > 0) {
      await this.db.insert(saleReturnItems).values(
        record.items.map((item) => ({
          id: item.id,
          returnId: item.returnId,
          saleLineId: item.saleLineId,
          productId: item.productId,
          productNameSnapshot: item.productNameSnapshot,
          unit: item.unit,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          unitCostCents: item.unitCostCents,
          discountCents: item.discountCents,
          subtotalCents: item.subtotalCents,
          taxIvaCents: item.taxIvaCents,
          taxIepsCents: item.taxIepsCents,
          totalCents: item.totalCents,
        })),
      );
    }
    if (record.payments.length > 0) {
      await this.db.insert(saleReturnPayments).values(
        record.payments.map((payment) => ({
          id: payment.id,
          returnId: payment.returnId,
          method: payment.method,
          amountCents: payment.amountCents,
          reference: payment.reference,
        })),
      );
    }
  }

  async findById(id: string): Promise<SaleReturn | null> {
    const [row] = await this.db
      .select()
      .from(saleReturn)
      .where(eq(saleReturn.id, id))
      .limit(1);
    if (!row) {
      return null;
    }
    const [hydrated] = await this.hydrate([row]);
    return hydrated ?? null;
  }

  async listBySaleId(saleId: string): Promise<SaleReturn[]> {
    const rows = await this.db
      .select()
      .from(saleReturn)
      .where(eq(saleReturn.saleId, saleId))
      .orderBy(asc(saleReturn.createdAt), asc(saleReturn.id));
    return this.hydrate(rows);
  }

  async listByShiftId(shiftId: string): Promise<SaleReturn[]> {
    const rows = await this.db
      .select()
      .from(saleReturn)
      .where(eq(saleReturn.shiftId, shiftId))
      .orderBy(asc(saleReturn.createdAt), asc(saleReturn.id));
    return this.hydrate(rows);
  }

  async listBetween(from: Date, to: Date): Promise<SaleReturn[]> {
    const rows = await this.db
      .select()
      .from(saleReturn)
      .where(and(gte(saleReturn.createdAt, from), lte(saleReturn.createdAt, to)))
      .orderBy(asc(saleReturn.createdAt), asc(saleReturn.id));
    return this.hydrate(rows);
  }

  private async hydrate(rows: SaleReturnRow[]): Promise<SaleReturn[]> {
    if (rows.length === 0) {
      return [];
    }
    const returnIds = rows.map((row) => row.id);
    const [items, payments] = await Promise.all([
      this.db
        .select()
        .from(saleReturnItems)
        .where(inArray(saleReturnItems.returnId, returnIds))
        .orderBy(asc(saleReturnItems.id)),
      this.db
        .select()
        .from(saleReturnPayments)
        .where(inArray(saleReturnPayments.returnId, returnIds))
        .orderBy(asc(saleReturnPayments.id)),
    ]);
    return rows.map((row) =>
      mapSaleReturn(
        row,
        items.filter((item) => item.returnId === row.id),
        payments.filter((payment) => payment.returnId === row.id),
      ),
    );
  }
}

export class DrizzleShiftRepository implements ShiftRepository {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<CashShift | null> {
    const [row] = await this.db.select().from(cashShifts).where(eq(cashShifts.id, id)).limit(1);
    return row ? mapShift(row) : null;
  }

  async findOpenByUserId(userId: string): Promise<CashShift | null> {
    const [row] = await this.db
      .select()
      .from(cashShifts)
      .where(and(eq(cashShifts.userId, userId), eq(cashShifts.status, 'OPEN')))
      .limit(1);
    return row ? mapShift(row) : null;
  }

  async save(shift: CashShift): Promise<void> {
    await this.db.insert(cashShifts).values({
      id: shift.id,
      userId: shift.userId,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt,
      openingCashCents: shift.openingCashCents,
      expectedCashCents: shift.expectedCashCents,
      declaredCashCents: shift.declaredCashCents,
      differenceCents: shift.differenceCents,
      notes: shift.notes,
      status: shift.status,
      syncStatus: 'PENDING',
    });
  }

  async update(shift: CashShift): Promise<void> {
    await this.db
      .update(cashShifts)
      .set({
        closedAt: shift.closedAt,
        expectedCashCents: shift.expectedCashCents,
        declaredCashCents: shift.declaredCashCents,
        differenceCents: shift.differenceCents,
        notes: shift.notes,
        status: shift.status,
        syncStatus: 'PENDING',
      })
      .where(eq(cashShifts.id, shift.id));
  }
}

export class DrizzleCashMovementRepository implements CashMovementRepository {
  constructor(private readonly db: AppDatabase) {}

  async append(movement: CashMovement): Promise<void> {
    await this.db.insert(cashMovements).values({
      id: movement.id,
      shiftId: movement.shiftId,
      userId: movement.userId,
      type: movement.type,
      amountCents: movement.amountCents,
      referenceType: movement.referenceType,
      referenceId: movement.referenceId,
      notes: movement.notes,
      createdAt: movement.createdAt,
      syncStatus: movement.syncStatus,
    });
  }

  async listByShiftId(shiftId: string): Promise<CashMovement[]> {
    const rows = await this.db
      .select()
      .from(cashMovements)
      .where(eq(cashMovements.shiftId, shiftId))
      .orderBy(asc(cashMovements.createdAt), asc(cashMovements.id));
    return rows.map(mapCashMovement);
  }
}

export class DrizzleAuditLogRepository implements AuditLogRepository {
  constructor(private readonly db: AppDatabase) {}

  async append(entry: AuditLogEntry): Promise<void> {
    await this.db.insert(auditLogs).values({
      id: entry.id,
      userId: entry.userId,
      authorizerUserId: entry.authorizerUserId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      detailsJson: entry.detailsJson,
      createdAt: entry.createdAt,
    });
  }

  async listRecent(limit = 50): Promise<AuditLogEntry[]> {
    const rows = await this.db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);
    return rows.map(mapAuditLog);
  }
}

export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(
    private readonly db: AppDatabase,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  async findById(id: string): Promise<Customer | null> {
    const [row] = await this.db.select().from(customers).where(eq(customers.id, id)).limit(1);
    return row ? mapCustomer(row) : null;
  }

  async list(): Promise<Customer[]> {
    const rows = await this.db
      .select()
      .from(customers)
      .where(eq(customers.active, true))
      .orderBy(asc(customers.name));
    return rows.map(mapCustomer);
  }

  async listAll(): Promise<Customer[]> {
    const rows = await this.db.select().from(customers).orderBy(asc(customers.name));
    return rows.map(mapCustomer);
  }

  async save(customer: Customer): Promise<void> {
    await this.db.insert(customers).values({
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      rfc: customer.rfc,
      fiscalRegime: customer.fiscalRegime,
      zipCode: customer.zipCode,
      creditLimitCents: customer.creditLimitCents,
      currentDebtCents: customer.currentDebtCents,
      active: customer.active,
      createdAt: customer.createdAt,
      updatedAt: customer.updatedAt,
      syncStatus: 'PENDING',
    });
  }

  async update(customer: Customer): Promise<void> {
    await this.db
      .update(customers)
      .set({
        name: customer.name,
        phone: customer.phone,
        rfc: customer.rfc,
        fiscalRegime: customer.fiscalRegime,
        zipCode: customer.zipCode,
        creditLimitCents: customer.creditLimitCents,
        currentDebtCents: customer.currentDebtCents,
        active: customer.active,
        updatedAt: customer.updatedAt,
        syncStatus: 'PENDING',
      })
      .where(eq(customers.id, customer.id));
  }

  async addDebt(customerId: string, amountCents: number): Promise<void> {
    await this.db
      .update(customers)
      .set({
        currentDebtCents: sql`${customers.currentDebtCents} + ${amountCents}`,
        updatedAt: this.clock.now(),
        syncStatus: 'PENDING',
      })
      .where(eq(customers.id, customerId));
  }

  async reduceDebt(customerId: string, amountCents: number): Promise<void> {
    await this.db
      .update(customers)
      .set({
        currentDebtCents: sql`max(0, ${customers.currentDebtCents} - ${amountCents})`,
        updatedAt: this.clock.now(),
        syncStatus: 'PENDING',
      })
      .where(eq(customers.id, customerId));
  }

  async applyPayment(payment: CustomerPayment): Promise<void> {
    await this.db.insert(customerPayments).values({
      id: payment.id,
      customerId: payment.customerId,
      userId: payment.userId,
      shiftId: payment.shiftId,
      amountCents: payment.amountCents,
      method: payment.method,
      reference: payment.reference,
      createdAt: payment.createdAt,
      syncStatus: payment.syncStatus,
    });
    await this.db
      .update(customers)
      .set({
        currentDebtCents: sql`max(0, ${customers.currentDebtCents} - ${payment.amountCents})`,
        updatedAt: payment.createdAt,
        syncStatus: 'PENDING',
      })
      .where(eq(customers.id, payment.customerId));
  }

  async listPayments(customerId: string): Promise<CustomerPayment[]> {
    const rows = await this.db
      .select()
      .from(customerPayments)
      .where(eq(customerPayments.customerId, customerId))
      .orderBy(desc(customerPayments.createdAt));
    return rows.map(mapCustomerPayment);
  }
}

export class DrizzleUserRepository implements UserRepository {
  constructor(
    private readonly db: AppDatabase,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  async findById(id: string): Promise<User | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ? mapUser(row) : null;
  }

  async findByName(name: string): Promise<User | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(sql`lower(${users.name}) = lower(${name.trim()})`)
      .limit(1);
    return row ? mapUser(row) : null;
  }

  async list(): Promise<User[]> {
    const rows = await this.db.select().from(users).orderBy(asc(users.name));
    return rows.map(mapUser);
  }

  async save(user: User): Promise<void> {
    const now = this.clock.now();
    await this.db.insert(users).values({
      id: user.id,
      name: user.name,
      pinHash: user.pinHash,
      passwordHash: user.passwordHash ?? null,
      role: user.role,
      active: user.active,
      failedPinAttempts: user.failedPinAttempts,
      lockedUntil: user.lockedUntil,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'PENDING',
    });
  }

  async update(user: User): Promise<void> {
    await this.db
      .update(users)
      .set({
        name: user.name,
        pinHash: user.pinHash,
        passwordHash: user.passwordHash ?? null,
        role: user.role,
        active: user.active,
        failedPinAttempts: user.failedPinAttempts,
        lockedUntil: user.lockedUntil,
        updatedAt: this.clock.now(),
        syncStatus: 'PENDING',
      })
      .where(eq(users.id, user.id));
  }
}

export class DrizzleInventoryRepository implements InventoryRepository {
  constructor(private readonly db: AppDatabase) {}

  async applyMovements(movements: readonly InventoryMovement[]): Promise<void> {
    for (const movement of movements) {
      await this.db.insert(inventoryMovements).values({
        id: movement.id,
        productId: movement.productId,
        type: movement.type,
        quantity: movement.quantity,
        unitCostCents: movement.unitCostCents,
        referenceType: movement.referenceType,
        referenceId: movement.referenceId,
        notes: movement.notes,
        createdAt: movement.createdAt,
        syncStatus: movement.syncStatus,
      });

      const delta = stockDeltaOf(movement);
      await this.db
        .update(products)
        .set({
          stock: sql`${products.stock} + ${delta}`,
          updatedAt: movement.createdAt,
          syncStatus: 'PENDING',
        })
        .where(eq(products.id, movement.productId));
    }
  }

  async listMovements(productId?: string): Promise<InventoryMovement[]> {
    const rows = await this.db
      .select()
      .from(inventoryMovements)
      .where(productId ? eq(inventoryMovements.productId, productId) : undefined)
      .orderBy(desc(inventoryMovements.createdAt));
    return rows.map(mapInventoryMovement);
  }
}

export class DrizzleSettingsRepository implements SettingsRepository {
  constructor(
    private readonly db: AppDatabase,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  async get(): Promise<BusinessSettings> {
    const [row] = await this.db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, SETTINGS_KEY))
      .limit(1);
    if (!row) {
      return { ...DEFAULT_BUSINESS_SETTINGS };
    }
    try {
      const parsed = JSON.parse(row.value) as Partial<BusinessSettings>;
      return { ...DEFAULT_BUSINESS_SETTINGS, ...parsed };
    } catch {
      return { ...DEFAULT_BUSINESS_SETTINGS };
    }
  }

  async save(settings: BusinessSettings): Promise<void> {
    const now = this.clock.now();
    await this.db
      .insert(appSettings)
      .values({
        key: SETTINGS_KEY,
        value: JSON.stringify(settings),
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: JSON.stringify(settings), updatedAt: now },
      });
  }
}

/**
 * Serializes checkout transactions.
 *
 * With a native `CheckoutTransactionSession` (Tauri), Rust runs
 * `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` on one checked-out connection, so the
 * reads and writes of the callback are truly atomic. Without one, it falls
 * back to issuing the protocol through the proxy, which is only safe for
 * drivers that multiplex a single physical connection (web/Wasm/OPFS).
 */
export class DrizzleCheckoutUnitOfWork implements CheckoutUnitOfWork {
  private queue: Promise<unknown> = Promise.resolve();
  readonly repositories: CheckoutRepositories;

  constructor(
    private readonly db: AppDatabase,
    private readonly transactions?: CheckoutTransactionSession,
    clock: Clock = new SystemClock(),
  ) {
    this.repositories = {
      products: new DrizzleProductRepository(db),
      categories: new DrizzleCategoryRepository(db, clock),
      sales: new DrizzleSaleRepository(db),
      saleReturns: new DrizzleSaleReturnRepository(db),
      shifts: new DrizzleShiftRepository(db),
      customers: new DrizzleCustomerRepository(db, clock),
      users: new DrizzleUserRepository(db, clock),
      inventory: new DrizzleInventoryRepository(db),
      cashMovements: new DrizzleCashMovementRepository(db),
      auditLogs: new DrizzleAuditLogRepository(db),
      settings: new DrizzleSettingsRepository(db, clock),
    };
  }

  run<T>(work: (repositories: CheckoutRepositories) => Promise<T>): Promise<T> {
    if (this.transactions) {
      return this.transactions.run(() => work(this.repositories));
    }
    return this.runThroughProxy(work);
  }

  private runThroughProxy<T>(
    work: (repositories: CheckoutRepositories) => Promise<T>,
  ): Promise<T> {
    const transaction = this.queue.then(async () => {
      await this.db.run(sql.raw('BEGIN IMMEDIATE'));
      try {
        const result = await work(this.repositories);
        await this.db.run(sql.raw('COMMIT'));
        return result;
      } catch (error) {
        try {
          await this.db.run(sql.raw('ROLLBACK'));
        } catch {
          // Preserve the original failure; Rollback can fail if BEGIN never ran.
        }
        throw error;
      }
    });

    this.queue = transaction.catch(() => undefined);
    return transaction;
  }
}
