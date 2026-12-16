import type {
  WebSqlOpenResult,
  WebSqlRequest,
  WebSqlResponse,
} from './protocol';
import { WEB_DATABASE_FILENAME } from './protocol';
import type { SnapshotStats } from './web-backup-validation';
import type { TauriQueryResult, TauriSqlDatabase } from '../client';

/** Distributed `Omit` so each request variant keeps its own shape. */
type RequestWithoutId<T> = T extends unknown ? Omit<T, 'id'> : never;
type WebSqlCommand = RequestWithoutId<WebSqlRequest>;

const CLOSED_ERROR = 'WEB_SQLITE_CLOSED';

export function isWebSqliteAvailable(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function'
  );
}

interface PendingRequest {
  resolve: (payload: unknown) => void;
  reject: (error: Error) => void;
}

/**
 * Main-thread client for the SQLite Wasm worker. It implements the same
 * `TauriSqlDatabase` surface consumed by the Drizzle proxy, so both runtimes
 * share the row/shape mapping logic.
 */
export class WorkerSqliteClient implements TauriSqlDatabase {
  private nextId = 1;
  private readonly pending = new Map<number, PendingRequest>();
  private disposed = false;

  constructor(private readonly worker: Worker) {
    worker.onmessage = (event: MessageEvent<WebSqlResponse>) => {
      this.handleResponse(event.data);
    };
    worker.onerror = (event: ErrorEvent) => {
      this.rejectAll(new Error(event.message || 'Fallo del worker SQLite.'));
    };
  }

  async open(filename = WEB_DATABASE_FILENAME): Promise<WebSqlOpenResult> {
    return this.request<WebSqlOpenResult>({ type: 'open', filename });
  }

  async select<T>(query: string, bindValues: unknown[] = []): Promise<T> {
    const payload = await this.request<{ rows: Record<string, unknown>[] }>({
      type: 'exec',
      sql: query,
      params: [...bindValues],
      mode: 'all',
    });
    return payload.rows as T;
  }

  async execute(query: string, bindValues: unknown[] = []): Promise<TauriQueryResult> {
    const payload = await this.request<{ rowsAffected: number }>({
      type: 'exec',
      sql: query,
      params: [...bindValues],
      mode: 'run',
    });
    return { rowsAffected: payload.rowsAffected };
  }

  async exportDatabase(): Promise<Uint8Array> {
    const payload = await this.request<{ bytes: Uint8Array }>({ type: 'export' });
    return payload.bytes;
  }

  async importDatabase(bytes: Uint8Array): Promise<SnapshotStats> {
    return this.request<SnapshotStats>({ type: 'import', bytes });
  }

  async close(): Promise<void> {
    if (this.disposed) {
      return;
    }
    try {
      await this.request({ type: 'close' });
    } catch {
      // The worker may already be gone; termination below is authoritative.
    } finally {
      this.disposed = true;
      this.worker.terminate();
      this.rejectAll(new Error(CLOSED_ERROR));
    }
  }

  private request<T>(command: WebSqlCommand): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new Error(CLOSED_ERROR));
    }

    const id = this.nextId;
    this.nextId += 1;

    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (payload: unknown) => void,
        reject,
      });
      this.worker.postMessage({ ...command, id } as WebSqlRequest);
    });
  }

  private handleResponse(response: WebSqlResponse): void {
    const pending = this.pending.get(response.id);
    if (!pending) {
      return;
    }
    this.pending.delete(response.id);

    if (response.ok) {
      pending.resolve(response.payload);
      return;
    }
    pending.reject(new Error(response.error));
  }

  private rejectAll(error: Error): void {
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
  }
}
