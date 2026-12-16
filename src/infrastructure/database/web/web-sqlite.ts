import type { AppDatabase } from '../drizzle-types';
import { createDrizzleProxy } from '../client';
import {
  WEB_DATABASE_FILENAME,
  type WebSqlOpenResult,
} from './protocol';
import { isWebSqliteAvailable, WorkerSqliteClient } from './web-sqlite-client';

export { WorkerSqliteClient, isWebSqliteAvailable } from './web-sqlite-client';

export interface WebDatabaseHandle {
  db: AppDatabase;
  client: WorkerSqliteClient;
  /** False when the worker had to fall back to `:memory:`. */
  persistent: boolean;
  vfs: string;
}

/**
 * Opens the browser database. Returns `null` when the platform cannot host the
 * worker at all; otherwise the worker itself decides between OPFS and memory.
 *
 * The worker is created here (and only here) so tests can import the client
 * without triggering Vite's worker bundling.
 */
export async function openWebDatabase(): Promise<WebDatabaseHandle | null> {
  if (!isWebSqliteAvailable()) {
    return null;
  }

  const worker = new Worker(new URL('./sqlite-worker.ts', import.meta.url), {
    type: 'module',
  });
  const client = new WorkerSqliteClient(worker);

  try {
    const opened: WebSqlOpenResult = await client.open(WEB_DATABASE_FILENAME);
    return {
      db: createDrizzleProxy(client),
      client,
      persistent: opened.persistent,
      vfs: opened.vfs,
    };
  } catch (error) {
    await client.close();
    throw error;
  }
}
