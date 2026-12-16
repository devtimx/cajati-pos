import { describe, expect, it } from 'vitest';
import type { WebSqlRequest, WebSqlResponse } from './protocol';
import { WEB_DATABASE_FILENAME } from './protocol';
import { WorkerSqliteClient } from './web-sqlite-client';

class FakeWorker {
  onmessage: ((event: MessageEvent<WebSqlResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly sent: WebSqlRequest[] = [];
  terminated = false;

  postMessage(message: WebSqlRequest): void {
    this.sent.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  last(): WebSqlRequest {
    const request = this.sent.at(-1);
    if (!request) {
      throw new Error('No se envió ninguna petición al worker.');
    }
    return request;
  }

  respond(response: WebSqlResponse): void {
    this.onmessage?.({ data: response } as MessageEvent<WebSqlResponse>);
  }

  crash(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

function createClient() {
  const worker = new FakeWorker();
  const client = new WorkerSqliteClient(worker as unknown as Worker);
  return { worker, client };
}

describe('WorkerSqliteClient', () => {
  it('abre la base con el nombre compartido y devuelve la información del worker', async () => {
    const { worker, client } = createClient();

    const opening = client.open();
    const request = worker.last();
    expect(request).toMatchObject({ type: 'open', filename: WEB_DATABASE_FILENAME });
    worker.respond({
      id: request.id,
      ok: true,
      payload: { vfs: 'opfs-wl', persistent: true, sqliteVersion: '3.55.0', schemaVersion: 1 },
    });

    await expect(opening).resolves.toMatchObject({ vfs: 'opfs-wl', persistent: true });
  });

  it('envía lecturas en modo all y devuelve las filas', async () => {
    const { worker, client } = createClient();

    const query = client.select<Record<string, unknown>[]>('select id from users where id = ?', [
      'user-1',
    ]);
    const request = worker.last();
    expect(request).toMatchObject({
      type: 'exec',
      sql: 'select id from users where id = ?',
      params: ['user-1'],
      mode: 'all',
    });

    worker.respond({ id: request.id, ok: true, payload: { rows: [{ id: 'user-1' }] } });
    await expect(query).resolves.toEqual([{ id: 'user-1' }]);
  });

  it('envía escrituras en modo run y devuelve rowsAffected', async () => {
    const { worker, client } = createClient();

    const write = client.execute('update users set active = 1');
    const request = worker.last();
    expect(request).toMatchObject({ type: 'exec', mode: 'run', params: [] });

    worker.respond({ id: request.id, ok: true, payload: { rowsAffected: 3 } });
    await expect(write).resolves.toEqual({ rowsAffected: 3 });
  });

  it('propaga el error del worker', async () => {
    const { worker, client } = createClient();

    const query = client.select('select * from missing');
    worker.respond({ id: worker.last().id, ok: false, error: 'no such table: missing' });

    await expect(query).rejects.toThrow('no such table: missing');
  });

  it('rechaza las peticiones pendientes si el worker falla', async () => {
    const { worker, client } = createClient();

    const query = client.select('select 1');
    worker.crash('worker caído');

    await expect(query).rejects.toThrow('worker caído');
  });

  it('termina el worker y rechaza peticiones posteriores al cierre', async () => {
    const { worker, client } = createClient();

    const closing = client.close();
    worker.respond({ id: worker.last().id, ok: true, payload: { closed: true } });
    await closing;

    expect(worker.terminated).toBe(true);
    await expect(client.select('select 1')).rejects.toThrow('WEB_SQLITE_CLOSED');
  });

  it('exporta bytes de la base mediante el worker', async () => {
    const { worker, client } = createClient();
    const bytes = new Uint8Array([1, 2, 3]);

    const exported = client.exportDatabase();
    const request = worker.last();
    expect(request).toMatchObject({ type: 'export' });
    worker.respond({ id: request.id, ok: true, payload: { bytes } });

    await expect(exported).resolves.toEqual(bytes);
  });

  it('importa bytes y propaga estadisticas o errores del worker', async () => {
    const { worker, client } = createClient();
    const bytes = new Uint8Array([4, 5, 6]);

    const imported = client.importDatabase(bytes);
    const request = worker.last();
    expect(request).toMatchObject({ type: 'import', bytes });
    worker.respond({
      id: request.id,
      ok: true,
      payload: { products: 12, customers: 1, sales: 3 },
    });
    await expect(imported).resolves.toEqual({ products: 12, customers: 1, sales: 3 });

    const failed = client.importDatabase(bytes);
    worker.respond({ id: worker.last().id, ok: false, error: 'INVALID_BACKUP_INTEGRITY' });
    await expect(failed).rejects.toThrow('INVALID_BACKUP_INTEGRITY');
  });
});
