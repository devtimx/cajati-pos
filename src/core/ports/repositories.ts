import type {
  CashShift,
  Customer,
  InventoryMovement,
  Product,
  Sale,
  User,
} from '../domain/entities';

export interface ProductSearchQuery {
  text?: string;
  categoryId?: string | null;
}

export interface ProductRepository {
  findById(id: string): Promise<Product | null>;
  findByIds(ids: readonly string[]): Promise<Product[]>;
  search(query?: ProductSearchQuery): Promise<Product[]>;
}

export interface SaleRepository {
  findByIdempotencyKey(idempotencyKey: string): Promise<Sale | null>;
  nextFolio(): Promise<number>;
  save(sale: Sale): Promise<void>;
}

export interface ShiftRepository {
  findById(id: string): Promise<CashShift | null>;
  findOpenByUserId(userId: string): Promise<CashShift | null>;
}

export interface CustomerRepository {
  findById(id: string): Promise<Customer | null>;
  list(): Promise<Customer[]>;
  addDebt(customerId: string, amountCents: number): Promise<void>;
}

export interface UserRepository {
  findById(id: string): Promise<User | null>;
}

export interface InventoryRepository {
  /**
   * Appends immutable Kardex movements and updates the product stock
   * projection atomically within the surrounding transaction.
   */
  applyMovements(movements: readonly InventoryMovement[]): Promise<void>;
}

export interface CheckoutRepositories {
  products: ProductRepository;
  sales: SaleRepository;
  shifts: ShiftRepository;
  customers: CustomerRepository;
  users: UserRepository;
  inventory: InventoryRepository;
}

export interface CheckoutUnitOfWork {
  run<T>(work: (repositories: CheckoutRepositories) => Promise<T>): Promise<T>;
}
