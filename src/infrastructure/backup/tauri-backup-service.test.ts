import { describe, expect, it } from 'vitest';
import { AppError } from '../../core/domain/errors';
import {
  parseSqliteBackupContent,
  serializeSqliteBackup,
} from './sqlite-backup-envelope';
import { TauriBackupService } from './tauri-backup-service';

const FIXED_DATE = new Date('2026-12-16T10:00:00.000Z');
const SAMPLE_BYTES = new Uint8Array([0, 1, 2, 250, 251, 252]);
const PASSPHRASE = 'respaldo-seguro-2026';

type InvokeHandler = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

function createInvoker(handler: InvokeHandler) {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
  const invoke = async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
    calls.push({ command, args });
    return (await handler(command, args)) as T;
  };
  return { invoke, calls };
}

async function caughtError(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('Expected operation to reject');
}

function legacyContent(): string {
  return JSON.stringify(serializeSqliteBackup(SAMPLE_BYTES, FIXED_DATE), null, 2);
}

function nativeCreateResult() {
  return {
    fileName: 'cajati-pos-2026-12-16-10-00-00.json',
    content: legacyContent(),
    exportedAt: FIXED_DATE.toISOString(),
  };
}

describe('TauriBackupService', () => {
  it('encrypts the native snapshot into a v3 envelope with recovery and Ed25519 signature', async () => {
    const { invoke, calls } = createInvoker(async () => nativeCreateResult());
    const service = new TauriBackupService(invoke);

    const file = await service.create(PASSPHRASE);

    expect(file.fileName).toBe('cajati-pos-2026-12-16-10-00-00.json');
    expect(file.mimeType).toBe('application/json');
    expect(file.content).not.toContain(PASSPHRASE);
    expect(file.content).not.toContain(file.recoveryCode);
    expect(file.recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){7}$/);
    const parsed = JSON.parse(file.content) as { format: string; version: number };
    expect(parsed).toMatchObject({ format: 'cajati-pos-sqlite-backup', version: 3 });
    expect(JSON.parse(file.signature.content)).toMatchObject({
      version: 2,
      algorithm: 'Ed25519',
    });
    expect(calls).toEqual([{ command: 'create_database_backup', args: undefined }]);
  });

  it('decrypts v3 before invoking the native restore with a v1 envelope', async () => {
    const { invoke, calls } = createInvoker(async (command) => {
      if (command === 'create_database_backup') {
        return nativeCreateResult();
      }
      return {
        restoredAt: '2026-12-16T10:05:00.000Z',
        summary: '3 productos, 2 clientes, 4 ventas.',
      };
    });
    const service = new TauriBackupService(invoke);
    const file = await service.create(PASSPHRASE);

    const result = await service.restore(
      file.fileName,
      file.content,
      PASSPHRASE,
      file.signature.content,
    );

    expect(result).toEqual({
      restoredAt: new Date('2026-12-16T10:05:00.000Z'),
      summary: '3 productos, 2 clientes, 4 ventas.',
    });
    const restoreCall = calls.find((call) => call.command === 'restore_database_backup');
    expect(restoreCall).toBeDefined();
    const nativeContent = restoreCall?.args?.content;
    expect(typeof nativeContent).toBe('string');
    const parsed = parseSqliteBackupContent(file.fileName, nativeContent as string);
    expect(parsed.version).toBe(1);
    if (parsed.version === 1) {
      expect(Array.from(parsed.bytes)).toEqual(Array.from(SAMPLE_BYTES));
    }
  });

  it('restores with the recovery code when the passphrase is unavailable', async () => {
    const { invoke, calls } = createInvoker(async (command) => {
      if (command === 'create_database_backup') {
        return nativeCreateResult();
      }
      return {
        restoredAt: '2026-12-16T10:05:00.000Z',
        summary: '3 productos, 2 clientes, 4 ventas.',
      };
    });
    const service = new TauriBackupService(invoke);
    const file = await service.create(PASSPHRASE);

    const result = await service.restore(
      file.fileName,
      file.content,
      undefined,
      file.signature.content,
      file.recoveryCode,
    );

    expect(result.summary).toContain('3 productos');
    expect(calls.some((call) => call.command === 'restore_database_backup')).toBe(true);
  });

  it('rejects a wrong or missing passphrase without calling native restore', async () => {
    const { invoke, calls } = createInvoker(async (command) => {
      if (command === 'create_database_backup') {
        return nativeCreateResult();
      }
      throw new Error('No debería invocarse');
    });
    const service = new TauriBackupService(invoke);
    const file = await service.create(PASSPHRASE);

    const missing = await caughtError(service.restore(file.fileName, file.content));
    expect(missing.code).toBe('BACKUP_PASSPHRASE_REQUIRED');
    const wrong = await caughtError(service.restore(file.fileName, file.content, 'otra-clave-2026'));
    expect(wrong.code).toBe('INVALID_BACKUP_PASSPHRASE');
    expect(calls.some((call) => call.command === 'restore_database_backup')).toBe(false);
  });

  it('restores legacy v1 envelopes through the native command unchanged', async () => {
    const content = legacyContent();
    const { invoke, calls } = createInvoker(async () => ({
      restoredAt: '2026-12-16T10:05:00.000Z',
      summary: '3 productos, 2 clientes, 4 ventas.',
    }));
    const service = new TauriBackupService(invoke);

    const result = await service.restore('legacy.json', content);

    expect(result.summary).toContain('3 productos');
    expect(calls).toEqual([
      { command: 'restore_database_backup', args: { content } },
    ]);
  });

  it('translates native validation failures to INVALID_BACKUP without leaking details', async () => {
    const { invoke } = createInvoker(async () => {
      throw 'INVALID_BACKUP_NO_ADMIN';
    });
    const service = new TauriBackupService(invoke);

    const error = await caughtError(service.restore('respaldo.json', legacyContent()));

    expect(error.code).toBe('INVALID_BACKUP');
    expect(error.message).toContain('administrador activo');
    expect(error.details).toEqual({ fileName: 'respaldo.json' });
  });

  it('reports a busy database as BACKUP_RESTORE_FAILED with actionable guidance', async () => {
    const { invoke } = createInvoker(async () => {
      throw 'BACKUP_RESTORE_BUSY';
    });
    const service = new TauriBackupService(invoke);

    const error = await caughtError(service.restore('respaldo.json', legacyContent()));

    expect(error.code).toBe('BACKUP_RESTORE_FAILED');
    expect(error.message).toContain('operación en curso');
  });

  it('hides raw filesystem errors when native backup or restore fails', async () => {
    const { invoke } = createInvoker(async () => {
      throw 'C:\\Users\\privado\\cajati.sqlite: access denied';
    });
    const service = new TauriBackupService(invoke);

    const createError = await caughtError(service.create(PASSPHRASE));
    expect(createError.code).toBe('BACKUP_CREATE_FAILED');
    expect(createError.message).not.toContain('privado');
    expect(createError.details).toBeUndefined();

    const restoreError = await caughtError(service.restore('respaldo.json', legacyContent()));
    expect(restoreError.code).toBe('BACKUP_RESTORE_FAILED');
    expect(restoreError.message).not.toContain('privado');
  });
});
