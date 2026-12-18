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
} from '../domain/entities';

export interface ProductSearchQuery {
  text?: string;
  categoryId?: string | null;
}

export interface ProductRepository {
  findById(id: string): Promise<Product | null>;
  findByIds(ids: readonly string[]): Promise<Product[]>;
  /** Active catalog only; used by the POS. */
  search(query?: ProductSearchQuery): Promise<Product[]>;
  /** Every product including soft-deleted ones; used by inventory management. */
  listAll(): Promise<Product[]>;
  save(product: Product): Promise<void>;
  update(product: Product): Promise<void>;
}

export interface CategoryRepository {
  list(): Promise<Category[]>;
  save(category: Category): Promise<void>;
}

export interface SaleRepository {
  findById(id: string): Promise<Sale | null>;
  findByFolio(folio: number): Promise<Sale | null>;
  findByIdempotencyKey(idempotencyKey: string): Promise<Sale | null>;
  listByShiftId(shiftId: string): Promise<Sale[]>;
  listBetween(from: Date, to: Date): Promise<Sale[]>;
  nextFolio(): Promise<number>;
  save(sale: Sale): Promise<void>;
  update(sale: Sale): Promise<void>;
}

export interface SaleReturnRepository {
  save(saleReturn: SaleReturn): Promise<void>;
  findById(id: string): Promise<SaleReturn | null>;
  listBySaleId(saleId: string): Promise<SaleReturn[]>;
  listByShiftId(shiftId: string): Promise<SaleReturn[]>;
  listBetween(from: Date, to: Date): Promise<SaleReturn[]>;
}

export interface ShiftRepository {
  findById(id: string): Promise<CashShift | null>;
  findOpenByUserId(userId: string): Promise<CashShift | null>;
  save(shift: CashShift): Promise<void>;
  update(shift: CashShift): Promise<void>;
}

export interface CashMovementRepository {
  append(movement: CashMovement): Promise<void>;
  listByShiftId(shiftId: string): Promise<CashMovement[]>;
}

export interface AuditLogRepository {
  append(entry: AuditLogEntry): Promise<void>;
  listRecent(limit?: number): Promise<AuditLogEntry[]>;
}

export interface CustomerRepository {
  findById(id: string): Promise<Customer | null>;
  /** Active customers only; used by checkout and the POS selector. */
  list(): Promise<Customer[]>;
  listAll(): Promise<Customer[]>;
  save(customer: Customer): Promise<void>;
  update(customer: Customer): Promise<void>;
  addDebt(customerId: string, amountCents: number): Promise<void>;
  /** Reduces debt on a sale cancellation, never below zero. */
  reduceDebt(customerId: string, amountCents: number): Promise<void>;
  /** Inserts the abono and decrements the customer debt atomically. */
  applyPayment(payment: CustomerPayment): Promise<void>;
  listPayments(customerId: string): Promise<CustomerPayment[]>;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByName(name: string): Promise<User | null>;
  list(): Promise<User[]>;
  save(user: User): Promise<void>;
  update(user: User): Promise<void>;
}

export interface InventoryRepository {
  /**
   * Appends immutable Kardex movements and updates the product stock
   * projection atomically within the surrounding transaction. `OUT_SALE`
   * decrements; `ADJUSTMENT` applies its signed quantity; the rest increment.
   */
  applyMovements(movements: readonly InventoryMovement[]): Promise<void>;
  listMovements(productId?: string): Promise<InventoryMovement[]>;
}

export interface SettingsRepository {
  get(): Promise<BusinessSettings>;
  save(settings: BusinessSettings): Promise<void>;
}

/**
 * Persistence context shared by checkout, shifts and the administrative
 * modules. Kept under its original name to avoid breaking existing contracts;
 * every method inside a `run` callback participates in the same unit of work.
 */
export interface CheckoutRepositories {
  products: ProductRepository;
  categories: CategoryRepository;
  sales: SaleRepository;
  saleReturns: SaleReturnRepository;
  shifts: ShiftRepository;
  customers: CustomerRepository;
  users: UserRepository;
  inventory: InventoryRepository;
  cashMovements: CashMovementRepository;
  auditLogs: AuditLogRepository;
  settings: SettingsRepository;
}

export interface CheckoutUnitOfWork {
  run<T>(work: (repositories: CheckoutRepositories) => Promise<T>): Promise<T>;
}

/** Optional filters for the Kardex view. */
export interface KardexQuery {
  productId?: string;
  limit?: number;
}
