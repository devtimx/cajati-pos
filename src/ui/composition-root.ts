import { InMemoryEventBus } from '../core/events/in-memory-event-bus';
import type { CheckoutRepositories, CheckoutUnitOfWork } from '../core/ports/repositories';
import type { BackupService } from '../core/ports/backup';
import { CreateBackup } from '../core/use-cases/backup/create-backup';
import { RestoreBackup } from '../core/use-cases/backup/restore-backup';
import { CancelSale } from '../core/use-cases/checkout/cancel-sale';
import { CompleteSale } from '../core/use-cases/checkout/complete-sale';
import { ListShiftSales } from '../core/use-cases/checkout/list-shift-sales';
import { LookupSale } from '../core/use-cases/checkout/lookup-sale';
import { ReturnSale } from '../core/use-cases/checkout/return-sale';
import { CreateCustomer } from '../core/use-cases/customers/create-customer';
import { DeactivateCustomer } from '../core/use-cases/customers/deactivate-customer';
import {
  ListCustomerPayments,
  RegisterCustomerPayment,
} from '../core/use-cases/customers/register-customer-payment';
import { ReactivateCustomer } from '../core/use-cases/customers/reactivate-customer';
import { UpdateCustomer } from '../core/use-cases/customers/update-customer';
import { AdjustStock } from '../core/use-cases/inventory/adjust-stock';
import { CreateProduct } from '../core/use-cases/inventory/create-product';
import { DeactivateProduct } from '../core/use-cases/inventory/deactivate-product';
import { ExportProducts } from '../core/use-cases/inventory/export-products';
import { ImportProducts } from '../core/use-cases/inventory/import-products';
import { ReactivateProduct } from '../core/use-cases/inventory/reactivate-product';
import { UpdateProduct } from '../core/use-cases/inventory/update-product';
import { GetSalesReport } from '../core/use-cases/reports/get-sales-report';
import { AuthorizeSupervisor } from '../core/use-cases/security/authorize-supervisor';
import { UpdateBusinessSettings } from '../core/use-cases/settings/update-business-settings';
import { CloseShift } from '../core/use-cases/shifts/close-shift';
import { GetShiftSummary } from '../core/use-cases/shifts/get-shift-summary';
import { OpenShift } from '../core/use-cases/shifts/open-shift';
import { RegisterCashMovement } from '../core/use-cases/shifts/register-cash-movement';
import { AuthenticateUser } from '../core/use-cases/users/authenticate-user';
import { AuthenticateUserWithPassword } from '../core/use-cases/users/authenticate-user-with-password';
import { ChangeOwnPassword } from '../core/use-cases/users/change-own-password';
import { ChangeOwnPin } from '../core/use-cases/users/change-own-pin';
import { CreateFirstAdmin } from '../core/use-cases/users/create-first-admin';
import { CreateUser } from '../core/use-cases/users/create-user';
import { ListLoginUsers } from '../core/use-cases/users/list-login-users';
import { ResetUserPassword } from '../core/use-cases/users/reset-user-password';
import { ResetUserPin } from '../core/use-cases/users/reset-user-pin';
import { UpdateUser } from '../core/use-cases/users/update-user';
import {
  DEFAULT_BUSINESS_SETTINGS,
  DrizzleCheckoutUnitOfWork,
} from '../infrastructure/repositories/drizzle/drizzle-repositories';
import { createDemoState } from '../infrastructure/database/demo-seed';
import { InMemoryBackupService } from '../infrastructure/backup/in-memory-backup-service';
import { TauriBackupService } from '../infrastructure/backup/tauri-backup-service';
import { UnavailableBackupService } from '../infrastructure/backup/unavailable-backup-service';
import { WebBackupService } from '../infrastructure/backup/web-backup-service';
import { InMemoryDatabase } from '../infrastructure/repositories/in-memory/in-memory-database';
import { WebCryptoPinHasher } from '../infrastructure/security/webcrypto-pin-hasher';
import { SystemClock, UuidV7Generator } from '../infrastructure/system/system-clock';
import { isTauriRuntime, openTauriDatabase } from '../infrastructure/database/client';
import { openWebDatabase } from '../infrastructure/database/web/web-sqlite';

/** Where the running build reads and writes its data. */
export type PersistenceMode = 'tauri-sqlite' | 'web-opfs' | 'memory';

export interface BootstrapInfo {
  persistence: PersistenceMode;
  /** True when data will not survive a reload (in-memory fallback or demo mode). */
  volatile: boolean;
  /** True when the seeded demo dataset is active. */
  demo: boolean;
  /** True when the installation has no users yet and needs its first administrator. */
  setupRequired: boolean;
  /** Optional human-readable explanation for the current persistence mode. */
  notice: string | null;
}

interface ContainerBackend {
  persistence: PersistenceMode;
  volatile: boolean;
  demo: boolean;
  notice: string | null;
  unitOfWork: CheckoutUnitOfWork;
  repositories: CheckoutRepositories;
  backupService: BackupService;
  backupAvailable: boolean;
}

function buildContainer(backend: ContainerBackend) {
  const { unitOfWork, repositories } = backend;
  const eventBus = new InMemoryEventBus();
  const clock = new SystemClock();
  const idGenerator = new UuidV7Generator();
  const pinHasher = new WebCryptoPinHasher();

  const authorizeSupervisor = new AuthorizeSupervisor({
    unitOfWork,
    pinHasher,
    clock,
    idGenerator,
  });

  return {
    persistence: backend.persistence,
    volatile: backend.volatile,
    demo: backend.demo,
    notice: backend.notice,
    backupAvailable: backend.backupAvailable,
    database: unitOfWork,
    products: repositories.products,
    categories: repositories.categories,
    customers: repositories.customers,
    shifts: repositories.shifts,
    users: repositories.users,
    cashMovements: repositories.cashMovements,
    settings: repositories.settings,
    inventory: repositories.inventory,
    auditLogs: repositories.auditLogs,
    eventBus,
    pinHasher,
    backupService: backend.backupService,
    authorizeSupervisor,
    checkout: new CompleteSale({
      unitOfWork,
      clock,
      idGenerator,
      eventBus,
      authorizeSupervisor,
    }),
    cancelSale: new CancelSale({
      unitOfWork,
      clock,
      idGenerator,
      eventBus,
      authorizeSupervisor,
    }),
    listShiftSales: new ListShiftSales({ unitOfWork }),
    lookupSale: new LookupSale({ unitOfWork }),
    returnSale: new ReturnSale({
      unitOfWork,
      clock,
      idGenerator,
      eventBus,
      authorizeSupervisor,
    }),
    openShift: new OpenShift({ unitOfWork, clock, idGenerator }),
    registerCashMovement: new RegisterCashMovement({
      unitOfWork,
      clock,
      idGenerator,
      authorizeSupervisor,
    }),
    getShiftSummary: new GetShiftSummary({ unitOfWork, clock }),
    closeShift: new CloseShift({ unitOfWork, clock, idGenerator }),
    authenticateUser: new AuthenticateUser({
      unitOfWork,
      pinHasher,
      clock,
      idGenerator,
    }),
    authenticateUserWithPassword: new AuthenticateUserWithPassword({
      unitOfWork,
      pinHasher,
      clock,
      idGenerator,
    }),
    listLoginUsers: new ListLoginUsers(repositories),
    createFirstAdmin: new CreateFirstAdmin({ unitOfWork, pinHasher, clock, idGenerator }),
    createUser: new CreateUser({ unitOfWork, pinHasher, clock, idGenerator }),
    updateUser: new UpdateUser({ unitOfWork, clock, idGenerator }),
    resetUserPin: new ResetUserPin({ unitOfWork, pinHasher, clock, idGenerator }),
    resetUserPassword: new ResetUserPassword({ unitOfWork, pinHasher, clock, idGenerator }),
    changeOwnPin: new ChangeOwnPin({ unitOfWork, pinHasher, clock, idGenerator }),
    changeOwnPassword: new ChangeOwnPassword({ unitOfWork, pinHasher, clock, idGenerator }),
    createProduct: new CreateProduct({ unitOfWork, clock, idGenerator }),
    updateProduct: new UpdateProduct({ unitOfWork, clock, idGenerator }),
    deactivateProduct: new DeactivateProduct({ unitOfWork, clock, idGenerator }),
    reactivateProduct: new ReactivateProduct({ unitOfWork, clock, idGenerator }),
    adjustStock: new AdjustStock({ unitOfWork, clock, idGenerator }),
    importProducts: new ImportProducts({ unitOfWork, clock, idGenerator }),
    exportProducts: new ExportProducts({ unitOfWork, clock }),
    createCustomer: new CreateCustomer({ unitOfWork, clock, idGenerator }),
    updateCustomer: new UpdateCustomer({ unitOfWork, clock, idGenerator }),
    deactivateCustomer: new DeactivateCustomer({ unitOfWork, clock, idGenerator }),
    reactivateCustomer: new ReactivateCustomer({ unitOfWork, clock, idGenerator }),
    registerCustomerPayment: new RegisterCustomerPayment({
      unitOfWork,
      clock,
      idGenerator,
    }),
    listCustomerPayments: new ListCustomerPayments(unitOfWork),
    getSalesReport: new GetSalesReport({ unitOfWork, clock }),
    updateBusinessSettings: new UpdateBusinessSettings({
      unitOfWork,
      clock,
      idGenerator,
    }),
    createBackup: new CreateBackup({
      unitOfWork,
      backupService: backend.backupService,
      clock,
      idGenerator,
    }),
    restoreBackup: new RestoreBackup({
      unitOfWork,
      backupService: backend.backupService,
      clock,
      idGenerator,
    }),
  };
}

export type AppContainer = ReturnType<typeof buildContainer>;

let activeContainer: AppContainer | null = null;
let activeBootstrapInfo: BootstrapInfo | null = null;

function requireContainer(): AppContainer {
  if (!activeContainer) {
    throw new Error(
      'El contenedor de la aplicación todavía no está inicializado. Llama a bootstrapApp() antes de renderizar la UI.',
    );
  }
  return activeContainer;
}

/**
 * Lazy facade kept for the existing UI imports. The real instance is created by
 * `bootstrapApp()` so the database adapter (Tauri, Wasm/OPFS or memory) can be
 * chosen asynchronously while components keep using `appContainer.x`.
 */
export const appContainer: AppContainer = new Proxy({} as AppContainer, {
  get(_target, property) {
    return Reflect.get(requireContainer(), property);
  },
  has(_target, property) {
    return Reflect.has(requireContainer(), property);
  },
});

export function getAppContainer(): AppContainer {
  return requireContainer();
}

export function getBootstrapInfo(): BootstrapInfo | null {
  return activeBootstrapInfo;
}

function demoRequested(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

function memoryBackend(options: { demo: boolean; notice: string | null }): ContainerBackend {
  const database = options.demo
    ? new InMemoryDatabase(createDemoState())
    : new InMemoryDatabase({
        users: [],
        categories: [],
        products: [],
        customers: [],
        customerPayments: [],
        shifts: [],
        sales: [],
        saleReturns: [],
        inventoryMovements: [],
        cashMovements: [],
        auditLogs: [],
        settings: { ...DEFAULT_BUSINESS_SETTINGS },
        nextFolio: 1,
      });
  return {
    persistence: 'memory',
    volatile: true,
    demo: options.demo,
    notice: options.notice,
    unitOfWork: database,
    repositories: database.repositories,
    backupService: new InMemoryBackupService(database),
    backupAvailable: true,
  };
}

async function resolveBackend(forceMemory: boolean): Promise<ContainerBackend> {
  if (forceMemory || demoRequested()) {
    return memoryBackend({ demo: true, notice: null });
  }

  if (isTauriRuntime()) {
    const native = await openTauriDatabase();
    const unitOfWork = new DrizzleCheckoutUnitOfWork(
      native.db,
      native.transactions,
      new SystemClock(),
    );
    return {
      persistence: 'tauri-sqlite',
      volatile: false,
      demo: false,
      notice: null,
      unitOfWork,
      repositories: unitOfWork.repositories,
      backupService: new TauriBackupService(),
      backupAvailable: true,
    };
  }

  const web = await openWebDatabase();
  if (!web) {
    return memoryBackend({
      demo: false,
      notice:
        'Este navegador no expone almacenamiento OPFS; los datos de esta sesión no se conservarán al recargar.',
    });
  }

  const unitOfWork = new DrizzleCheckoutUnitOfWork(web.db, undefined, new SystemClock());
  return {
    persistence: web.persistent ? 'web-opfs' : 'memory',
    volatile: !web.persistent,
    demo: false,
    notice: web.persistent
      ? null
      : 'El navegador no permite OPFS; se usó SQLite en memoria y los datos no se conservarán.',
    unitOfWork,
    repositories: unitOfWork.repositories,
    backupService: web.persistent
      ? new WebBackupService(web.client)
      : new UnavailableBackupService(
          'El navegador no permite OPFS; el respaldo verificado no está disponible en modo memoria.',
        ),
    backupAvailable: web.persistent,
  };
}

async function hasNoUsers(container: Pick<AppContainer, 'database'>): Promise<boolean> {
  const users = await container.database.run((repositories) => repositories.users.list());
  return users.length === 0;
}

export interface BootstrapOptions {
  /** Forces the seeded in-memory demo backend (tests and `?demo=1`). */
  forceMemory?: boolean;
}

/**
 * Builds the application container for the current platform.
 *
 * - Tauri: native SQLite through `openTauriDatabase()`.
 * - Web: SQLite Wasm with OPFS persistence (falls back to `:memory:` with a
 *   visible notice when the browser lacks OPFS).
 * - Explicit demo (`?demo=1`) or `forceMemory`: seeded in-memory database.
 *
 * Errors from a persistent backend are propagated instead of silently falling
 * back to memory, so a failure never looks like a normal empty installation.
 */
export async function bootstrapApp(options: BootstrapOptions = {}): Promise<BootstrapInfo> {
  if (activeContainer && activeBootstrapInfo) {
    return activeBootstrapInfo;
  }

  const backend = await resolveBackend(options.forceMemory ?? false);
  const container = buildContainer(backend);
  const setupRequired = await hasNoUsers(container);

  activeContainer = container;
  activeBootstrapInfo = {
    persistence: backend.persistence,
    volatile: backend.volatile,
    demo: backend.demo,
    setupRequired,
    notice: backend.notice,
  };
  return activeBootstrapInfo;
}

/** Test/reset hook: clears the singleton so a new backend can be bootstrapped. */
export function resetAppContainer(): void {
  activeContainer = null;
  activeBootstrapInfo = null;
}
