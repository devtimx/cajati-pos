import type {
  AuditLogEntry,
  BusinessSettings,
  CashMovement,
  CashShift,
  Category,
  Customer,
  CustomerPayment,
  InventoryMovement,
  Product,
  Sale,
  SaleReturn,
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

export interface InMemoryState {
  users: User[];
  categories: Category[];
  products: Product[];
  customers: Customer[];
  customerPayments: CustomerPayment[];
  shifts: CashShift[];
  sales: Sale[];
  saleReturns: SaleReturn[];
  inventoryMovements: InventoryMovement[];
  cashMovements: CashMovement[];
  auditLogs: AuditLogEntry[];
  settings: BusinessSettings;
  nextFolio: number;
}

interface StateHolder {
  state: InMemoryState;
}

function cloneState(state: InMemoryState): InMemoryState {
  return structuredClone(state);
}

class InMemoryProductRepository implements ProductRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<Product | null> {
    return this.holder.state.products.find((product) => product.id === id) ?? null;
  }

  async findByIds(ids: readonly string[]): Promise<Product[]> {
    const idSet = new Set(ids);
    return this.holder.state.products.filter((product) => idSet.has(product.id));
  }

  async search(query?: ProductSearchQuery): Promise<Product[]> {
    const text = query?.text?.trim().toLocaleLowerCase('es-MX');
    return this.holder.state.products
      .filter((product) => product.active)
      .filter((product) => !query?.categoryId || product.categoryId === query.categoryId)
      .filter((product) => {
        if (!text) {
          return true;
        }
        return [product.name, product.sku, product.barcode]
          .filter(Boolean)
          .some((value) => value!.toLocaleLowerCase('es-MX').includes(text));
      })
      .sort((left, right) => left.name.localeCompare(right.name, 'es-MX'));
  }

  async listAll(): Promise<Product[]> {
    return structuredClone(
      [...this.holder.state.products].sort((left, right) =>
        left.name.localeCompare(right.name, 'es-MX'),
      ),
    );
  }

  async save(product: Product): Promise<void> {
    this.holder.state.products.push(structuredClone(product));
  }

  async update(product: Product): Promise<void> {
    const index = this.holder.state.products.findIndex((item) => item.id === product.id);
    if (index < 0) {
      throw new Error(`Producto inexistente: ${product.id}`);
    }
    this.holder.state.products[index] = structuredClone(product);
  }
}

class InMemoryCategoryRepository implements CategoryRepository {
  constructor(private readonly holder: StateHolder) {}

  async list(): Promise<Category[]> {
    return structuredClone(
      [...this.holder.state.categories].sort((left, right) =>
        left.name.localeCompare(right.name, 'es-MX'),
      ),
    );
  }

  async save(category: Category): Promise<void> {
    this.holder.state.categories.push(structuredClone(category));
  }
}

class InMemorySaleRepository implements SaleRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<Sale | null> {
    const sale = this.holder.state.sales.find((candidate) => candidate.id === id);
    return sale ? structuredClone(sale) : null;
  }

  async findByFolio(folio: number): Promise<Sale | null> {
    const sale = this.holder.state.sales.find((candidate) => candidate.folio === folio);
    return sale ? structuredClone(sale) : null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<Sale | null> {
    return this.holder.state.sales.find((sale) => sale.idempotencyKey === idempotencyKey) ?? null;
  }

  async listByShiftId(shiftId: string): Promise<Sale[]> {
    return structuredClone(this.holder.state.sales.filter((sale) => sale.shiftId === shiftId));
  }

  async listBetween(from: Date, to: Date): Promise<Sale[]> {
    const fromTime = from.getTime();
    const toTime = to.getTime();
    return structuredClone(
      this.holder.state.sales
        .filter((sale) => {
          const time = sale.createdAt.getTime();
          return time >= fromTime && time <= toTime;
        })
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime()),
    );
  }

  async nextFolio(): Promise<number> {
    const folio = this.holder.state.nextFolio;
    this.holder.state.nextFolio += 1;
    return folio;
  }

  async save(sale: Sale): Promise<void> {
    this.holder.state.sales.push(structuredClone(sale));
  }

  async update(sale: Sale): Promise<void> {
    const index = this.holder.state.sales.findIndex((item) => item.id === sale.id);
    if (index < 0) {
      throw new Error(`Venta inexistente: ${sale.id}`);
    }
    this.holder.state.sales[index] = structuredClone(sale);
  }
}

class InMemorySaleReturnRepository implements SaleReturnRepository {
  constructor(private readonly holder: StateHolder) {}

  async save(saleReturn: SaleReturn): Promise<void> {
    this.holder.state.saleReturns.push(structuredClone(saleReturn));
  }

  async findById(id: string): Promise<SaleReturn | null> {
    const found = this.holder.state.saleReturns.find((candidate) => candidate.id === id);
    return found ? structuredClone(found) : null;
  }

  async listBySaleId(saleId: string): Promise<SaleReturn[]> {
    return structuredClone(
      this.holder.state.saleReturns
        .filter((saleReturn) => saleReturn.saleId === saleId)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime()),
    );
  }

  async listByShiftId(shiftId: string): Promise<SaleReturn[]> {
    return structuredClone(
      this.holder.state.saleReturns
        .filter((saleReturn) => saleReturn.shiftId === shiftId)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime()),
    );
  }

  async listBetween(from: Date, to: Date): Promise<SaleReturn[]> {
    const fromTime = from.getTime();
    const toTime = to.getTime();
    return structuredClone(
      this.holder.state.saleReturns
        .filter((saleReturn) => {
          const time = saleReturn.createdAt.getTime();
          return time >= fromTime && time <= toTime;
        })
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime()),
    );
  }
}

class InMemoryShiftRepository implements ShiftRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<CashShift | null> {
    return this.holder.state.shifts.find((shift) => shift.id === id) ?? null;
  }

  async findOpenByUserId(userId: string): Promise<CashShift | null> {
    const shift =
      this.holder.state.shifts.find((item) => item.userId === userId && item.status === 'OPEN') ??
      null;
    return shift ? structuredClone(shift) : null;
  }

  async save(shift: CashShift): Promise<void> {
    this.holder.state.shifts.push(structuredClone(shift));
  }

  async update(shift: CashShift): Promise<void> {
    const index = this.holder.state.shifts.findIndex((item) => item.id === shift.id);
    if (index < 0) {
      throw new Error(`Turno inexistente: ${shift.id}`);
    }
    this.holder.state.shifts[index] = structuredClone(shift);
  }
}

class InMemoryCashMovementRepository implements CashMovementRepository {
  constructor(private readonly holder: StateHolder) {}

  async append(movement: CashMovement): Promise<void> {
    this.holder.state.cashMovements.push(structuredClone(movement));
  }

  async listByShiftId(shiftId: string): Promise<CashMovement[]> {
    return structuredClone(
      this.holder.state.cashMovements
        .filter((movement) => movement.shiftId === shiftId)
        .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime()),
    );
  }
}

class InMemoryAuditLogRepository implements AuditLogRepository {
  constructor(private readonly holder: StateHolder) {}

  async append(entry: AuditLogEntry): Promise<void> {
    this.holder.state.auditLogs.push(structuredClone(entry));
  }

  async listRecent(limit = 50): Promise<AuditLogEntry[]> {
    return structuredClone(
      [...this.holder.state.auditLogs]
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
        .slice(0, limit),
    );
  }
}

class InMemoryCustomerRepository implements CustomerRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<Customer | null> {
    return this.holder.state.customers.find((customer) => customer.id === id) ?? null;
  }

  async list(): Promise<Customer[]> {
    return structuredClone(
      this.holder.state.customers
        .filter((customer) => customer.active)
        .sort((left, right) => left.name.localeCompare(right.name, 'es-MX')),
    );
  }

  async listAll(): Promise<Customer[]> {
    return structuredClone(
      [...this.holder.state.customers].sort((left, right) =>
        left.name.localeCompare(right.name, 'es-MX'),
      ),
    );
  }

  async save(customer: Customer): Promise<void> {
    this.holder.state.customers.push(structuredClone(customer));
  }

  async update(customer: Customer): Promise<void> {
    const index = this.holder.state.customers.findIndex((item) => item.id === customer.id);
    if (index < 0) {
      throw new Error(`Cliente inexistente: ${customer.id}`);
    }
    this.holder.state.customers[index] = structuredClone(customer);
  }

  async addDebt(customerId: string, amountCents: number): Promise<void> {
    const customer = this.holder.state.customers.find((candidate) => candidate.id === customerId);
    if (customer) {
      customer.currentDebtCents += amountCents;
    }
  }

  async reduceDebt(customerId: string, amountCents: number): Promise<void> {
    const customer = this.holder.state.customers.find((candidate) => candidate.id === customerId);
    if (customer) {
      customer.currentDebtCents = Math.max(0, customer.currentDebtCents - amountCents);
    }
  }

  async applyPayment(payment: CustomerPayment): Promise<void> {
    const customer = this.holder.state.customers.find(
      (candidate) => candidate.id === payment.customerId,
    );
    if (!customer) {
      throw new Error(`Cliente inexistente para abono: ${payment.customerId}`);
    }
    customer.currentDebtCents = Math.max(0, customer.currentDebtCents - payment.amountCents);
    this.holder.state.customerPayments.push(structuredClone(payment));
  }

  async listPayments(customerId: string): Promise<CustomerPayment[]> {
    return structuredClone(
      this.holder.state.customerPayments
        .filter((payment) => payment.customerId === customerId)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime()),
    );
  }
}

class InMemoryUserRepository implements UserRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<User | null> {
    const user = this.holder.state.users.find((candidate) => candidate.id === id);
    return user ? structuredClone(user) : null;
  }

  async findByName(name: string): Promise<User | null> {
    const normalized = name.trim().toLocaleLowerCase('es-MX');
    const user = this.holder.state.users.find(
      (candidate) => candidate.name.trim().toLocaleLowerCase('es-MX') === normalized,
    );
    return user ? structuredClone(user) : null;
  }

  async list(): Promise<User[]> {
    return structuredClone(
      [...this.holder.state.users].sort((left, right) =>
        left.name.localeCompare(right.name, 'es-MX'),
      ),
    );
  }

  async save(user: User): Promise<void> {
    this.holder.state.users.push(structuredClone(user));
  }

  async update(user: User): Promise<void> {
    const index = this.holder.state.users.findIndex((item) => item.id === user.id);
    if (index < 0) {
      throw new Error(`Usuario inexistente: ${user.id}`);
    }
    this.holder.state.users[index] = structuredClone(user);
  }
}

class InMemoryInventoryRepository implements InventoryRepository {
  constructor(private readonly holder: StateHolder) {}

  async applyMovements(movements: readonly InventoryMovement[]): Promise<void> {
    for (const movement of movements) {
      const product = this.holder.state.products.find((item) => item.id === movement.productId);
      if (!product) {
        throw new Error(`Producto inexistente en Kardex: ${movement.productId}`);
      }

      product.stock += stockDeltaOf(movement);
      product.updatedAt = movement.createdAt;
      product.syncStatus = 'PENDING';
      this.holder.state.inventoryMovements.push(structuredClone(movement));
    }
  }

  async listMovements(productId?: string): Promise<InventoryMovement[]> {
    return structuredClone(
      this.holder.state.inventoryMovements
        .filter((movement) => !productId || movement.productId === productId)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime()),
    );
  }
}

class InMemorySettingsRepository implements SettingsRepository {
  constructor(private readonly holder: StateHolder) {}

  async get(): Promise<BusinessSettings> {
    return structuredClone(this.holder.state.settings);
  }

  async save(settings: BusinessSettings): Promise<void> {
    this.holder.state.settings = structuredClone(settings);
  }
}

function createRepositories(holder: StateHolder): CheckoutRepositories {
  return {
    products: new InMemoryProductRepository(holder),
    categories: new InMemoryCategoryRepository(holder),
    sales: new InMemorySaleRepository(holder),
    saleReturns: new InMemorySaleReturnRepository(holder),
    shifts: new InMemoryShiftRepository(holder),
    customers: new InMemoryCustomerRepository(holder),
    users: new InMemoryUserRepository(holder),
    inventory: new InMemoryInventoryRepository(holder),
    cashMovements: new InMemoryCashMovementRepository(holder),
    auditLogs: new InMemoryAuditLogRepository(holder),
    settings: new InMemorySettingsRepository(holder),
  };
}

/**
 * In-memory adapter used by domain tests and the browser demo. Transactions
 * are serialized and rolled back from a snapshot, mimicking SQLite's atomicity.
 */
export class InMemoryDatabase implements CheckoutUnitOfWork {
  state: InMemoryState;
  private queue: Promise<unknown> = Promise.resolve();
  readonly repositories: CheckoutRepositories;

  constructor(seed: Omit<InMemoryState, 'nextFolio'> & { nextFolio?: number }) {
    this.state = cloneState({ ...seed, nextFolio: seed.nextFolio ?? 1 });
    this.repositories = createRepositories(this);
  }

  /** Replaces the whole in-memory snapshot (used by backup restore). */
  replaceState(next: Omit<InMemoryState, 'nextFolio'> & { nextFolio?: number }): void {
    this.state = cloneState({ ...next, nextFolio: next.nextFolio ?? 1 });
  }

  run<T>(work: (repositories: CheckoutRepositories) => Promise<T>): Promise<T> {
    const transaction = this.queue.then(async () => {
      const snapshot = cloneState(this.state);
      try {
        return await work(createRepositories(this));
      } catch (error) {
        this.state = snapshot;
        throw error;
      }
    });

    this.queue = transaction.catch(() => undefined);
    return transaction;
  }
}
