import sqlite3InitModule, { type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  REQUIRED_APP_TABLES,
  SnapshotValidationError,
  validateSqliteSnapshot,
} from './web-backup-validation';

let sqlite3: Sqlite3Static;

beforeAll(async () => {
  sqlite3 = await sqlite3InitModule();
});

interface SnapshotOptions {
  includeSchema?: boolean;
  omitTable?: (typeof REQUIRED_APP_TABLES)[number];
  admin?: 'active' | 'inactive' | 'none';
}

function exportSnapshot(options: SnapshotOptions = {}): Uint8Array {
  const database = new sqlite3.oo1.DB(':memory:', 'c');
  try {
    if (options.includeSchema !== false) {
      for (const table of REQUIRED_APP_TABLES) {
        if (table === options.omitTable) {
          continue;
        }
        if (table === 'users') {
          database.exec(
            'CREATE TABLE users (id TEXT PRIMARY KEY, role TEXT NOT NULL, active INTEGER NOT NULL)',
          );
        } else if (table === 'products' || table === 'customers' || table === 'sales') {
          database.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY)`);
        } else {
          database.exec(`CREATE TABLE ${table} (id TEXT PRIMARY KEY)`);
        }
      }

      if (options.omitTable !== 'users' && options.admin !== 'none') {
        if (options.admin === 'inactive') {
          database.exec(
            "INSERT INTO users (id, role, active) VALUES ('admin-1', 'ADMIN', 0)",
          );
        } else {
          database.exec(
            "INSERT INTO users (id, role, active) VALUES ('admin-1', 'ADMIN', 1), ('cashier-1', 'CASHIER', 1)",
          );
        }
      }
      if (options.omitTable !== 'products') {
        database.exec(
          "INSERT INTO products (id) VALUES ('p-1'), ('p-2')",
        );
      }
      if (options.omitTable !== 'customers') {
        database.exec("INSERT INTO customers (id) VALUES ('c-1')");
      }
      if (options.omitTable !== 'sales') {
        database.exec("INSERT INTO sales (id) VALUES ('s-1'), ('s-2'), ('s-3')");
      }
    } else {
      database.exec('CREATE TABLE unrelated (id TEXT PRIMARY KEY)');
    }
    return sqlite3.capi.sqlite3_js_db_export(database);
  } finally {
    database.close();
  }
}

function expectValidationError(bytes: Uint8Array, code: string): void {
  try {
    validateSqliteSnapshot(sqlite3, bytes);
  } catch (error) {
    expect(error).toBeInstanceOf(SnapshotValidationError);
    expect((error as SnapshotValidationError).code).toBe(code);
    return;
  }
  throw new Error(`Expected SnapshotValidationError ${code}`);
}

describe('validateSqliteSnapshot', () => {
  it('accepts an integral snapshot with the app schema and active admin', () => {
    const bytes = exportSnapshot();

    expect(validateSqliteSnapshot(sqlite3, bytes)).toEqual({
      products: 2,
      customers: 1,
      sales: 3,
    });
  });

  it('rejects empty or oversized snapshots', () => {
    expectValidationError(new Uint8Array(0), 'INVALID_BACKUP_SIZE');
    expectValidationError(
      new Uint8Array(64 * 1024 * 1024 + 1),
      'INVALID_BACKUP_SIZE',
    );
  });

  it('rejects corrupted or non-SQLite bytes', () => {
    expectValidationError(new TextEncoder().encode('no es sqlite'), 'INVALID_BACKUP_INTEGRITY');
    expectValidationError(
      new Uint8Array(100).fill(0x42),
      'INVALID_BACKUP_INTEGRITY',
    );
  });

  it('rejects snapshots missing app tables', () => {
    expectValidationError(
      exportSnapshot({ includeSchema: false }),
      'INVALID_BACKUP_SCHEMA',
    );
    expectValidationError(
      exportSnapshot({ omitTable: 'sale_items' }),
      'INVALID_BACKUP_SCHEMA',
    );
  });

  it('rejects snapshots without an active admin', () => {
    expectValidationError(
      exportSnapshot({ admin: 'inactive' }),
      'INVALID_BACKUP_NO_ADMIN',
    );
    expectValidationError(exportSnapshot({ admin: 'none' }), 'INVALID_BACKUP_NO_ADMIN');
  });

  it('allows skipping schema counts in explicit structural mode', () => {
    expect(
      validateSqliteSnapshot(sqlite3, exportSnapshot({ includeSchema: false }), {
        requireAppSchema: false,
      }),
    ).toEqual({ products: 0, customers: 0, sales: 0 });
  });
});
