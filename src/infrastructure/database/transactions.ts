/**
 * Native transaction adapter for the Tauri (Desktop/Mobile) SQLite build.
 *
 * `tauri-plugin-sql` used to execute each IPC call against a separate
 * connection pool, so a `BEGIN IMMEDIATE; ...; COMMIT` sequence issued by the
 * Drizzle proxy could not guarantee one physical connection. The Rust commands
 * in `src-tauri/src/db.rs` now own the only pool and keep a connection checked
 * out for the whole unit of work; this module routes Drizzle statements it.
 *
 * The web/Wasm path keeps using the legacy proxy sequence because OPFS/Wasm
 * databases are single-connection per instance.
 */

/** Statement envelope accepted by the Rust `execute_transaction*` commands. */
export interface SqlStatement {
  sql: string;
  params: unknown[];
}

/** Subset of `@tauri-apps/api/core` used here; injectable for tests. */
export interface TransactionInvoker {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

export const TRANSACTION_COMMANDS = {
  batch: 'execute_transaction',
  begin: 'begin_transaction',
  execute: 'execute_transaction_statement',
  commit: 'commit_transaction',
  rollback: 'rollback_transaction',
} as const;

/**
 * Contract consumed by `DrizzleCheckoutUnitOfWork`. Implemented by the Tauri
 * runner and by test doubles.
 */
export interface CheckoutTransactionSession {
  run<T>(work: () => Promise<T>): Promise<T>;
}

/**
 * Contract consumed by the Drizzle proxy: when a session is active every
 * statement (reads included) must go through the same native connection.
 */
export interface TransactionSessionExecutor {
  readonly activeSessionId: string | null;
  executeActive(statement: SqlStatement): Promise<Array<Record<string, unknown>>>;
}

function createLazyTauriInvoker(): TransactionInvoker {
  return {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      // Imported lazily so web builds never touch the Tauri IPC module.
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<T>(command, args);
    },
  };
}

/**
 * Starts `BEGIN IMMEDIATE` transactions in Rust and exposes the active session
 * so the proxy can route reads and writes to the same connection.
 *
 * `run` is serialized: SQLite allows a single writer and the POS has one
 * checkout flow at a time, so overlapping units of work wait their turn
 * instead of racing for the write lock.
 */
export class TauriTransactionRunner
  implements TransactionSessionExecutor, CheckoutTransactionSession
{
  private queue: Promise<unknown> = Promise.resolve();
  private sessionId: string | null = null;

  constructor(private readonly invoker: TransactionInvoker = createLazyTauriInvoker()) {}

  get activeSessionId(): string | null {
    return this.sessionId;
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    const transaction = this.queue.then(() => this.runExclusive(work));
    this.queue = transaction.catch(() => undefined);
    return transaction;
  }

  /** Sends a pre-built write batch in a single atomic round trip. */
  async runBatch(statements: SqlStatement[]): Promise<void> {
    await this.invoker.invoke(TRANSACTION_COMMANDS.batch, { statements });
  }

  async executeActive(statement: SqlStatement): Promise<Array<Record<string, unknown>>> {
    const sessionId = this.sessionId;
    if (!sessionId) {
      throw new Error('TRANSACTION_NOT_ACTIVE');
    }

    return this.invoker.invoke<Array<Record<string, unknown>>>(TRANSACTION_COMMANDS.execute, {
      sessionId,
      sql: statement.sql,
      params: statement.params,
    });
  }

  private async runExclusive<T>(work: () => Promise<T>): Promise<T> {
    const sessionId = await this.invoker.invoke<string>(TRANSACTION_COMMANDS.begin);
    this.sessionId = sessionId;

    try {
      const result = await work();
      await this.invoker.invoke(TRANSACTION_COMMANDS.commit, { sessionId });
      return result;
    } catch (error) {
      try {
        await this.invoker.invoke(TRANSACTION_COMMANDS.rollback, { sessionId });
      } catch {
        // Rust rolls back when the connection is dropped; never mask the
        // original failure with a rollback failure.
      }
      throw error;
    } finally {
      this.sessionId = null;
    }
  }
}
