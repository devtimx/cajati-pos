import { drizzle } from 'drizzle-orm/sqlite-proxy';
import * as schema from './schema';
import type { AppDatabase } from './drizzle-types';
import {
  TauriTransactionRunner,
  type TransactionInvoker,
  type TransactionSessionExecutor,
} from './transactions';

export const DATABASE_URL = 'sqlite:cajati.sqlite';

export interface TauriQueryResult {
  rowsAffected: number;
  lastInsertId?: number;
}

/**
 * Subset of the Tauri SQL plugin used by the proxy. Keeping this interface
 * local makes the adapter testable and avoids importing Tauri in web builds.
 */
export interface TauriSqlDatabase {
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
  execute(query: string, bindValues?: unknown[]): Promise<TauriQueryResult>;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function splitTopLevelList(value: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote: '"' | "'" | '`' | null = null;

  for (const character of value) {
    if (quote) {
      current += character;
      if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character;
      current += character;
      continue;
    }
    if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
    }

    if (character === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }

  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts;
}

function extractSelectList(sql: string): string[] {
  const normalized = sql.replace(/\s+/g, ' ').trim();
  const selectMatch = /^select\s+(?:distinct\s+)?/i.exec(normalized);
  if (!selectMatch) {
    return [];
  }

  let depth = 0;
  let quote: '"' | "'" | '`' | null = null;
  const start = selectMatch[0].length;

  for (let index = start; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (quote) {
      if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'" || character === '`') {
      quote = character;
      continue;
    }
    if (character === '(') {
      depth += 1;
      continue;
    }
    if (character === ')') {
      depth -= 1;
      continue;
    }
    if (depth === 0 && normalized.slice(index, index + 6).toLowerCase() === ' from ') {
      return splitTopLevelList(normalized.slice(start, index));
    }
  }

  return [];
}

function columnNameFromExpression(expression: string): string | null {
  const aliasMatch = /\s+as\s+"?([^"\s]+)"?\s*$/i.exec(expression);
  if (aliasMatch?.[1]) {
    return aliasMatch[1];
  }

  if (expression === '*') {
    return null;
  }

  const qualified = /"([^"]+)"\s*$/.exec(expression);
  if (qualified?.[1]) {
    return qualified[1];
  }

  const unquoted = /([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(expression);
  return unquoted?.[1] ?? null;
}

/**
 * Tauri SQL returns rows as objects. Drizzle's sqlite-proxy driver expects
 * positional arrays, so we reconstruct the SELECT column order explicitly
 * instead of relying on object key order.
 */
export function mapSelectRowsToArrays(
  sql: string,
  rows: ReadonlyArray<Record<string, unknown>>,
): unknown[][] {
  const columns = extractSelectList(sql)
    .map(columnNameFromExpression)
    .filter((column): column is string => column !== null);

  if (columns.length === 0) {
    return rows.map((row) => Object.values(row));
  }

  return rows.map((row) => columns.map((column) => row[column] ?? null));
}

/**
 * Creates the Drizzle sqlite-proxy driver.
 *
 * When `transactions` has an active native session, every statement (reads
 * included) is routed to that session's single connection so the unit of work
 * can read its own uncommitted writes. Without a session the driver falls back
 * to the plugin commands, which is correct for single-connection drivers such
 * as the web/Wasm build.
 */
export function createDrizzleProxy(
  database: TauriSqlDatabase,
  transactions?: TransactionSessionExecutor,
): AppDatabase {
  return drizzle(
    async (sql, params, method) => {
      let rows: Array<Record<string, unknown>>;

      if (transactions?.activeSessionId) {
        rows = await transactions.executeActive({ sql, params });
      } else if (method === 'run') {
        await database.execute(sql, params);
        rows = [];
      } else {
        rows = await database.select<Record<string, unknown>[]>(sql, params);
      }

      if (method === 'run') {
        return { rows: [] };
      }

      const arrays = mapSelectRowsToArrays(sql, rows);

      if (method === 'get') {
        return { rows: (arrays[0] ?? []) as unknown as unknown[] };
      }
      return { rows: arrays };
    },
    { schema },
  );
}

export interface NativeDatabase {
  db: AppDatabase;
  /**
   * The same instance given to `createDrizzleProxy`; pass it to
   * `DrizzleCheckoutUnitOfWork` so BEGIN/COMMIT and the statements share one
   * native connection.
   */
  transactions: TauriTransactionRunner;
}

/**
 * Adapts the native Rust `execute_statement` command to the same surface as
 * the web worker client. The Rust bridge runs migrations and owns the only
 * SQLite pool; all application reads and writes use it.
 */
export function createTauriCommandDatabase(invoker: TransactionInvoker): TauriSqlDatabase {
  return {
    select<T>(query: string, bindValues: unknown[] = []): Promise<T> {
      return invoker.invoke<T>('execute_statement', { sql: query, params: bindValues });
    },
    async execute(query: string, bindValues: unknown[] = []): Promise<TauriQueryResult> {
      await invoker.invoke<unknown>('execute_statement', { sql: query, params: bindValues });
      return { rowsAffected: 0 };
    },
  };
}

export async function openTauriDatabase(): Promise<NativeDatabase> {
  if (!isTauriRuntime()) {
    throw new Error('La base SQLite nativa solo está disponible dentro de Tauri.');
  }

  const invoker: TransactionInvoker = {
    async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
      const { invoke } = await import('@tauri-apps/api/core');
      return invoke<T>(command, args);
    },
  };
  const transactions = new TauriTransactionRunner(invoker);
  const database = createTauriCommandDatabase(invoker);
  return { db: createDrizzleProxy(database, transactions), transactions };
}
