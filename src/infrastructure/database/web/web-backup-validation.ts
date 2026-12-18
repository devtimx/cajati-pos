import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { MAX_SQLITE_BACKUP_BYTES } from '../../backup/sqlite-backup-envelope';

/** Tables every restorable snapshot must contain; kept in sync with the Drizzle schema. */
export const REQUIRED_APP_TABLES = [
  'app_settings',
  'audit_logs',
  'cash_movements',
  'cash_shifts',
  'categories',
  'customer_payments',
  'customers',
  'inventory_movements',
  'products',
  'sale_items',
  'sale_payments',
  'sale_return_items',
  'sale_return_payments',
  'sale_returns',
  'sales',
  'users',
] as const;

export interface SnapshotStats {
  products: number;
  customers: number;
  sales: number;
}

export type SnapshotValidationCode =
  | 'INVALID_BACKUP_SIZE'
  | 'INVALID_BACKUP_INTEGRITY'
  | 'INVALID_BACKUP_SCHEMA'
  | 'INVALID_BACKUP_NO_ADMIN';

export class SnapshotValidationError extends Error {
  constructor(readonly code: SnapshotValidationCode) {
    super(code);
    this.name = 'SnapshotValidationError';
  }
}

function resultRows(
  database: InstanceType<Sqlite3Static['oo1']['DB']>,
  sql: string,
  bind?: unknown[],
): unknown[][] {
  return database.exec({
    sql,
    bind: bind as never,
    rowMode: 'array',
    returnValue: 'resultRows',
  }) as unknown[][];
}

function scalar(
  database: InstanceType<Sqlite3Static['oo1']['DB']>,
  sql: string,
): unknown {
  const rows = resultRows(database, sql);
  return rows[0]?.[0];
}

/**
 * Validates a serialized SQLite snapshot in an isolated in-memory connection.
 * Never touches the live database. Throws `SnapshotValidationError` with a
 * stable code that the worker surfaces without low-level SQLite messages.
 */
export function validateSqliteSnapshot(
  sqlite3: Sqlite3Static,
  bytes: Uint8Array,
  options: { requireAppSchema?: boolean } = {},
): SnapshotStats {
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_SQLITE_BACKUP_BYTES) {
    throw new SnapshotValidationError('INVALID_BACKUP_SIZE');
  }

  const database = new sqlite3.oo1.DB(':memory:', 'c');
  let dataPointer = 0;
  try {
    const pointer = database.pointer;
    if (pointer === undefined) {
      throw new SnapshotValidationError('INVALID_BACKUP_INTEGRITY');
    }
    dataPointer = sqlite3.wasm.allocFromTypedArray(bytes);
    const rc = sqlite3.capi.sqlite3_deserialize(
      pointer,
      'main',
      dataPointer,
      bytes.byteLength,
      bytes.byteLength,
      sqlite3.capi.SQLITE_DESERIALIZE_READONLY,
    );
    if (rc !== sqlite3.capi.SQLITE_OK) {
      throw new SnapshotValidationError('INVALID_BACKUP_INTEGRITY');
    }

    let integrity: unknown[][];
    try {
      integrity = resultRows(database, 'PRAGMA integrity_check');
    } catch {
      throw new SnapshotValidationError('INVALID_BACKUP_INTEGRITY');
    }
    if (
      integrity.length !== 1 ||
      String(integrity[0]?.[0] ?? '').toLowerCase() !== 'ok'
    ) {
      throw new SnapshotValidationError('INVALID_BACKUP_INTEGRITY');
    }

    if (options.requireAppSchema === false) {
      return { products: 0, customers: 0, sales: 0 };
    }

    try {
      for (const table of REQUIRED_APP_TABLES) {
        const rows = resultRows(
          database,
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
          [table],
        );
        if (rows.length === 0) {
          throw new SnapshotValidationError('INVALID_BACKUP_SCHEMA');
        }
      }

      const activeAdmins = Number(
        scalar(database, "SELECT count(*) FROM users WHERE role = 'ADMIN' AND active = 1"),
      );
      if (!Number.isFinite(activeAdmins) || activeAdmins <= 0) {
        throw new SnapshotValidationError('INVALID_BACKUP_NO_ADMIN');
      }

      return {
        products: Number(scalar(database, 'SELECT count(*) FROM products')),
        customers: Number(scalar(database, 'SELECT count(*) FROM customers')),
        sales: Number(scalar(database, 'SELECT count(*) FROM sales')),
      };
    } catch (error) {
      if (error instanceof SnapshotValidationError) {
        throw error;
      }
      throw new SnapshotValidationError('INVALID_BACKUP_SCHEMA');
    }
  } finally {
    database.close();
    if (dataPointer) {
      sqlite3.wasm.dealloc(dataPointer);
    }
  }
}
