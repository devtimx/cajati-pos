import { and, asc, eq, inArray, like, or, sql } from 'drizzle-orm';
import type {
  CashShift,
  Customer,
  InventoryMovement,
  PaymentMethod,
  Product,
  Sale,
  SaleLine,
  SalePayment,
  User,
} from '../../../core/domain/entities';
import type {
  CheckoutRepositories,
  CheckoutUnitOfWork,
  CustomerRepository,
  InventoryRepository,
  ProductRepository,
  ProductSearchQuery,
  SaleRepository,
  ShiftRepository,
  UserRepository,
} from '../../../core/ports/repositories';
import type { AppDatabase } from '../../database/drizzle-types';
import {
  cashShifts,
  categories,
  customers,
  inventoryMovements,
  products,
  saleItems,
  salePayments,
  sales,
  users,
} from '../../database/schema';

type ProductRow = typeof products.$inferSelect;
type SaleRow = typeof sales.$inferSelect;
type SaleItemRow = typeof saleItems.$inferSelect;
type SalePaymentRow = typeof salePayments.$inferSelect;
type ShiftRow = typeof cashShifts.$inferSelect;
type CustomerRow = typeof customers.$inferSelect;
type UserRow = typeof users.$inferSelect;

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
    createdAt: row.createdAt,
    lines: items.map(mapSaleLine),
    payments: payments.map(mapSalePayment),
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
    status: row.status,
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
    createdAt: row.createdAt,
  };
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    role: row.role,
    active: row.active,
  };
}

function sanitizeLikeText(text: string): string {
  return text.trim().replace(/[%_]/g, '');
}

export class DrizzleProductRepository implements ProductRepository {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<Product | null> {
    const [row] = await this.db
      .select({ product: products, categoryName: categories.name })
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
      .select({ product: products, categoryName: categories.name })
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
      .select({ product: products, categoryName: categories.name })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(and(...conditions))
      .orderBy(asc(products.name));
    return rows.map((row) => mapProduct(row.product, row.categoryName));
  }
}

export class DrizzleSaleRepository implements SaleRepository {
  constructor(private readonly db: AppDatabase) {}

  async findByIdempotencyKey(idempotencyKey: string): Promise<Sale | null> {
    const [row] = await this.db
      .select()
      .from(sales)
      .where(eq(sales.idempotencyKey, idempotencyKey))
      .limit(1);
    if (!row) {
      return null;
    }

    const [items, payments] = await Promise.all([
      this.db.select().from(saleItems).where(eq(saleItems.saleId, row.id)).orderBy(asc(saleItems.id)),
      this.db
        .select()
        .from(salePayments)
        .where(eq(salePayments.saleId, row.id))
        .orderBy(asc(salePayments.id)),
    ]);
    return mapSale(row, items, payments);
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
      createdAt: sale.createdAt,
      syncStatus: 'PENDING',
    });

    await this.db.insert(saleItems).values(
      sale.lines.map((line) => ({
        id: line.id,
        saleId: line.saleId,
        productId: line.productId,
        productNameSnapshot: line.productNameSnapshot,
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
}

export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(private readonly db: AppDatabase) {}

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

  async addDebt(customerId: string, amountCents: number): Promise<void> {
    await this.db
      .update(customers)
      .set({
        currentDebtCents: sql`${customers.currentDebtCents} + ${amountCents}`,
        updatedAt: new Date(),
        syncStatus: 'PENDING',
      })
      .where(eq(customers.id, customerId));
  }
}

export class DrizzleUserRepository implements UserRepository {
  constructor(private readonly db: AppDatabase) {}

  async findById(id: string): Promise<User | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ? mapUser(row) : null;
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

      const stockDelta =
        movement.type === 'OUT_SALE' ? sql`-${movement.quantity}` : sql`+${movement.quantity}`;
      await this.db
        .update(products)
        .set({
          stock: sql`${products.stock} ${stockDelta}`,
          updatedAt: movement.createdAt,
          syncStatus: 'PENDING',
        })
        .where(eq(products.id, movement.productId));
    }
  }
}

/**
 * Serializes checkout transactions and wraps them with BEGIN IMMEDIATE/COMMIT
 * through the proxy. The native SQLite adapter must guarantee all statements
 * run on the same connection for this unit of work to be atomic (see README).
 */
export class DrizzleCheckoutUnitOfWork implements CheckoutUnitOfWork {
  private queue: Promise<unknown> = Promise.resolve();
  readonly repositories: CheckoutRepositories;

  constructor(private readonly db: AppDatabase) {
    this.repositories = {
      products: new DrizzleProductRepository(db),
      sales: new DrizzleSaleRepository(db),
      shifts: new DrizzleShiftRepository(db),
      customers: new DrizzleCustomerRepository(db),
      users: new DrizzleUserRepository(db),
      inventory: new DrizzleInventoryRepository(db),
    };
  }

  run<T>(work: (repositories: CheckoutRepositories) => Promise<T>): Promise<T> {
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
