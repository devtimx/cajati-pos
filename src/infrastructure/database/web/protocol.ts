/** Message protocol between the UI thread and the SQLite Wasm worker. */

/** OPFS filename; shared by the worker and the main-thread client. */
export const WEB_DATABASE_FILENAME = '/cajati.sqlite';

export type WebSqlMode = 'all' | 'run';

export type WebSqlRequest =
  | { type: 'open'; id: number; filename: string }
  | { type: 'exec'; id: number; sql: string; params: unknown[]; mode: WebSqlMode }
  | { type: 'export'; id: number }
  | { type: 'import'; id: number; bytes: Uint8Array }
  | { type: 'close'; id: number };

export interface WebSqlOpenResult {
  vfs: string;
  persistent: boolean;
  sqliteVersion: string;
  schemaVersion: number;
}

export type WebSqlResponse =
  | { id: number; ok: true; payload: unknown }
  | { id: number; ok: false; error: string };
