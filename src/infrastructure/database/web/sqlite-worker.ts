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
import { planMigrations } from './migrations';
import type {
  WebSqlMode,
  WebSqlOpenResult,
  WebSqlRequest,
  WebSqlResponse,
} from './protocol';

const MIGRATIONS = [{ version: 1, sql: migrationSql }];

let sqlite3: Sqlite3Static | null = null;
let database: Database | null = null;

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<WebSqlRequest>) => void) | null;
  postMessage: (message: WebSqlResponse) => void;
};

scope.onmessage = (event: MessageEvent<WebSqlRequest>) => {
  void handle(event.data);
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
  const selected = selectBackend(sqlite3, filename);
  database = selected.db;

  // WAL is not supported by the OPFS VFS (it needs shared-memory files), so the
  // journal mode stays at the SQLite default.
  database.exec('PRAGMA foreign_keys = ON');
  database.exec('PRAGMA busy_timeout = 5000');

  runMigrations(database);

  return openResult(selected.vfs, selected.persistent);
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
