/**
 * SQLite Wasm worker for the browser build.
 *
 * OPFS requires a worker (the VFS coordinates synchronous SQLite with async
 * file access). Every statement of the app reaches this single connection, so
 * the Drizzle `BEGIN IMMEDIATE`/`COMMIT` sequence runs on one physical
 * connection and stays atomic without a native session.
 */
import sqlite3InitModule, {
  type BindingSpec,
  type Database,
  type Sqlite3Static,
} from '@sqlite.org/sqlite-wasm';
import migrationSql from '../migrations/0000_great_blockbuster.sql?raw';
import migrationV2Sql from '../migrations/0001_deep_scarecrow.sql?raw';
import { planMigrations } from './migrations';
import { validateSqliteSnapshot } from './web-backup-validation';
import type {
  WebSqlMode,
  WebSqlOpenResult,
  WebSqlRequest,
  WebSqlResponse,
} from './protocol';

const MIGRATIONS = [
  { version: 1, sql: migrationSql },
  { version: 2, sql: migrationV2Sql },
];

let sqlite3: Sqlite3Static | null = null;
let database: Database | null = null;
let databaseFilename = '';
let taskQueue: Promise<void> = Promise.resolve();

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<WebSqlRequest>) => void) | null;
  postMessage: (message: WebSqlResponse) => void;
};

// Every request runs on the same connection; serializing them prevents a
// backup/restore from interleaving with an in-flight transaction sequence.
scope.onmessage = (event: MessageEvent<WebSqlRequest>) => {
  const request = event.data;
  taskQueue = taskQueue.then(
    () => handle(request),
    () => handle(request),
  );
};

async function handle(request: WebSqlRequest): Promise<void> {
  try {
    switch (request.type) {
      case 'open':
        respond(request.id, await open(request.filename));
        return;
      case 'exec':
        respond(request.id, execute(request.sql, request.params, request.mode));
        return;
      case 'export':
        respond(request.id, exportBytes());
        return;
      case 'import':
        respond(request.id, await importBytes(request.bytes));
        return;
      case 'close':
        database?.close();
        database = null;
        respond(request.id, { closed: true });
        return;
    }
  } catch (error) {
    scope.postMessage({ id: request.id, ok: false, error: errorMessage(error) });
  }
}

function respond(id: number, payload: unknown): void {
  scope.postMessage({ id, ok: true, payload });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function open(filename: string): Promise<WebSqlOpenResult> {
  if (database) {
    return openResult();
  }

  sqlite3 = await sqlite3InitModule();
  databaseFilename = filename;
  const selected = selectBackend(sqlite3, filename);
  database = selected.db;
  configureDatabase(database);

  return openResult(selected.vfs, selected.persistent);
}

function configureDatabase(db: Database): void {
  // WAL is not supported by the OPFS VFS (it needs shared-memory files), so the
  // journal mode stays at the SQLite default.
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  runMigrations(db);
}

function openResult(vfs?: string, persistent?: boolean): WebSqlOpenResult {
  return {
    vfs: vfs ?? currentVfs,
    persistent: persistent ?? currentPersistent,
    sqliteVersion: sqlite3?.version.libVersion ?? 'unknown',
    schemaVersion: readUserVersion(),
  };
}

let currentVfs = 'memory';
let currentPersistent = false;

function selectBackend(
  api: Sqlite3Static,
  filename: string,
): { db: Database; vfs: string; persistent: boolean } {
  // `opfs` needs SharedArrayBuffer (COOP/COEP headers).
  if (typeof SharedArrayBuffer !== 'undefined') {
    try {
      const db = new api.oo1.OpfsDb(filename, 'ct');
      currentVfs = 'opfs';
      currentPersistent = true;
      return { db, vfs: 'opfs', persistent: true };
    } catch {
      // Fall through to the Web Locks variant.
    }
  }

  // `opfs-wl` avoids COOP/COEP but needs Atomics.waitAsync().
  const atomicWaitAsync = (Atomics as unknown as { waitAsync?: unknown }).waitAsync;
  if (
    typeof Atomics !== 'undefined' &&
    typeof atomicWaitAsync === 'function' &&
    typeof api.oo1.OpfsWlDb === 'function'
  ) {
    try {
      const db = new api.oo1.OpfsWlDb(filename, 'ct');
      currentVfs = 'opfs-wl';
      currentPersistent = true;
      return { db, vfs: 'opfs-wl', persistent: true };
    } catch {
      // Fall through to memory.
    }
  }

  currentVfs = 'memory';
  currentPersistent = false;
  return { db: new api.oo1.DB(':memory:'), vfs: 'memory', persistent: false };
}

function readUserVersion(): number {
  if (!database) {
    return 0;
  }
  return Number(database.selectValue('PRAGMA user_version') ?? 0);
}

function runMigrations(db: Database): void {
  const applied = Number(db.selectValue('PRAGMA user_version') ?? 0);
  const hasTables =
    Number(
      db.selectValue(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      ) ?? 0,
    ) > 0;

  const plan = planMigrations(applied, hasTables, MIGRATIONS);
  if (plan.statements.length === 0 && plan.version === applied) {
    return;
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const statement of plan.statements) {
      db.exec(statement);
    }
    db.exec(`PRAGMA user_version = ${plan.version}`);
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Preserve the original migration failure.
    }
    throw error;
  }
}

function execute(
  sql: string,
  params: unknown[],
  mode: WebSqlMode,
): { rows: Record<string, unknown>[] } | { rowsAffected: number } {
  if (!database) {
    throw new Error('WEB_SQLITE_NOT_OPEN');
  }

  const bind = params as unknown as BindingSpec;

  if (mode === 'all') {
    const rows = database.exec({
      sql,
      bind,
      rowMode: 'object',
      returnValue: 'resultRows',
    });
    return { rows: rows as Record<string, unknown>[] };
  }

  database.exec({ sql, bind });
  return { rowsAffected: Number(database.changes()) };
}

function reopenPersistent(api: Sqlite3Static, filename: string, vfs: string): Database {
  if (vfs === 'opfs') {
    return new api.oo1.OpfsDb(filename, 'ct');
  }
  if (vfs === 'opfs-wl') {
    return new api.oo1.OpfsWlDb(filename, 'ct');
  }
  throw new Error('BACKUP_NOT_AVAILABLE');
}

async function importToVfs(
  api: Sqlite3Static,
  vfs: string,
  filename: string,
  bytes: Uint8Array,
): Promise<void> {
  if (vfs === 'opfs') {
    await api.oo1.OpfsDb.importDb(filename, bytes);
    return;
  }
  if (vfs === 'opfs-wl') {
    await api.oo1.OpfsWlDb.importDb(filename, bytes);
    return;
  }
  throw new Error('BACKUP_NOT_AVAILABLE');
}

function exportBytes(): { bytes: Uint8Array } {
  if (!database || !sqlite3) {
    throw new Error('WEB_SQLITE_NOT_OPEN');
  }
  if (!currentPersistent) {
    throw new Error('BACKUP_NOT_AVAILABLE');
  }
  const bytes = sqlite3.capi.sqlite3_js_db_export(database);
  if (bytes.byteLength === 0) {
    throw new Error('BACKUP_CREATE_FAILED');
  }
  return { bytes };
}

/**
 * Validates a snapshot in an isolated connection before touching OPFS, swaps
 * the file, then reopens the app connection. Any failure after the swap
 * restores the bytes exported from the live database just before closing it.
 */
async function importBytes(bytes: Uint8Array): Promise<{
  products: number;
  customers: number;
  sales: number;
}> {
  if (!database || !sqlite3) {
    throw new Error('WEB_SQLITE_NOT_OPEN');
  }
  if (!currentPersistent) {
    throw new Error('BACKUP_NOT_AVAILABLE');
  }

  const stats = validateSqliteSnapshot(sqlite3, bytes);
  const previous = sqlite3.capi.sqlite3_js_db_export(database);
  const api = sqlite3;
  const vfs = currentVfs;
  const filename = databaseFilename;

  database.close();
  database = null;

  try {
    await importToVfs(api, vfs, filename, bytes);
    database = reopenPersistent(api, filename, vfs);
    configureDatabase(database);
    return stats;
  } catch {
    try {
      if (database) {
        database.close();
      }
      await importToVfs(api, vfs, filename, previous);
      database = reopenPersistent(api, filename, vfs);
      configureDatabase(database);
    } catch {
      // Recovery failed; the caller must not keep operating on a half-open DB.
      database = null;
    }
    throw new Error('BACKUP_RESTORE_FAILED');
  }
}
