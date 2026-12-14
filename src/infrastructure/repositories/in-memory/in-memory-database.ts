import type {
  CashShift,
  Customer,
  InventoryMovement,
  Product,
  Sale,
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

export interface InMemoryState {
  users: User[];
  products: Product[];
  customers: Customer[];
  shifts: CashShift[];
  sales: Sale[];
  inventoryMovements: InventoryMovement[];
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
}

class InMemorySaleRepository implements SaleRepository {
  constructor(private readonly holder: StateHolder) {}

  async findByIdempotencyKey(idempotencyKey: string): Promise<Sale | null> {
    return this.holder.state.sales.find((sale) => sale.idempotencyKey === idempotencyKey) ?? null;
  }

  async nextFolio(): Promise<number> {
    const folio = this.holder.state.nextFolio;
    this.holder.state.nextFolio += 1;
    return folio;
  }

  async save(sale: Sale): Promise<void> {
    this.holder.state.sales.push(structuredClone(sale));
  }
}

class InMemoryShiftRepository implements ShiftRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<CashShift | null> {
    return this.holder.state.shifts.find((shift) => shift.id === id) ?? null;
  }

  async findOpenByUserId(userId: string): Promise<CashShift | null> {
    return (
      this.holder.state.shifts.find((shift) => shift.userId === userId && shift.status === 'OPEN') ??
      null
    );
  }
}

class InMemoryCustomerRepository implements CustomerRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<Customer | null> {
    return this.holder.state.customers.find((customer) => customer.id === id) ?? null;
  }

  async list(): Promise<Customer[]> {
    return [...this.holder.state.customers].sort((left, right) =>
      left.name.localeCompare(right.name, 'es-MX'),
    );
  }

  async addDebt(customerId: string, amountCents: number): Promise<void> {
    const customer = this.holder.state.customers.find((candidate) => candidate.id === customerId);
    if (customer) {
      customer.currentDebtCents += amountCents;
    }
  }
}

class InMemoryUserRepository implements UserRepository {
  constructor(private readonly holder: StateHolder) {}

  async findById(id: string): Promise<User | null> {
    return this.holder.state.users.find((user) => user.id === id) ?? null;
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

      if (movement.type === 'OUT_SALE') {
        product.stock -= movement.quantity;
      } else {
        product.stock += movement.quantity;
      }
      product.updatedAt = movement.createdAt;
      product.syncStatus = 'PENDING';
      this.holder.state.inventoryMovements.push(structuredClone(movement));
    }
  }
}

function createRepositories(holder: StateHolder): CheckoutRepositories {
  return {
    products: new InMemoryProductRepository(holder),
    sales: new InMemorySaleRepository(holder),
    shifts: new InMemoryShiftRepository(holder),
    customers: new InMemoryCustomerRepository(holder),
    users: new InMemoryUserRepository(holder),
    inventory: new InMemoryInventoryRepository(holder),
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
    this.state = {
      ...cloneState({ ...seed, nextFolio: seed.nextFolio ?? 1 }),
    };
    this.repositories = createRepositories(this);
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
