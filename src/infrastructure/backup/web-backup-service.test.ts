import { describe, expect, it } from 'vitest';
import { AppError } from '../../core/domain/errors';
import {
  MAX_SQLITE_BACKUP_CONTENT_CHARS,
  SQLITE_BACKUP_FORMAT,
  serializeSqliteBackup,
} from './sqlite-backup-envelope';
import { WebBackupService, type WebBackupDatabaseClient } from './web-backup-service';

const FIXED_DATE = new Date('2026-12-16T10:20:30.000Z');
const SAMPLE_BYTES = new Uint8Array([0, 1, 2, 250, 251, 252]);
const PASSPHRASE = 'respaldo-seguro-2026';

async function caughtError(work: Promise<unknown>): Promise<AppError> {
  try {
    await work;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('Expected operation to reject');
}

function createLegacyEnvelope(database = SAMPLE_BYTES): string {
  return JSON.stringify(serializeSqliteBackup(database, FIXED_DATE), null, 2);
}

function createService(overrides: Partial<WebBackupDatabaseClient> = {}) {
  const calls: Array<{ method: string; bytes?: Uint8Array }> = [];
  const client: WebBackupDatabaseClient = {
    exportDatabase: async () => {
      calls.push({ method: 'export' });
      return SAMPLE_BYTES;
    },
    importDatabase: async (bytes) => {
      calls.push({ method: 'import', bytes });
      return { products: 12, customers: 4, sales: 7 };
    },
    ...overrides,
  };
  const service = new WebBackupService(client, () => FIXED_DATE);
  return { service, calls };
}

describe('WebBackupService', () => {
  it('creates a v3 envelope with passphrase and recovery wraps without exposing database bytes', async () => {
    const { service, calls } = createService();

    const file = await service.create(PASSPHRASE);

    expect(calls).toEqual([{ method: 'export' }]);
    expect(file.fileName).toBe('cajati-pos-2026-12-16-10-20-30.json');
    expect(file.mimeType).toBe('application/json');
    expect(file.content).not.toContain(PASSPHRASE);
    expect(file.content).not.toContain(file.recoveryCode);
    expect(file.recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){7}$/);
    expect(file.content).not.toContain(serializeSqliteBackup(SAMPLE_BYTES, FIXED_DATE).database);
    const parsed = JSON.parse(file.content) as {
      format: string;
      version: number;
      exportedAt: string;
      encrypted: {
        cipher: string;
        kdf: string;
        iterations: number;
        iv: string;
        ciphertext: string;
        passphraseWrap: { kdf: string; iterations: number; salt: string; iv: string; wrappedKey: string };
        recoveryWrap: { kdf: string; iterations: number; salt: string; iv: string; wrappedKey: string };
      };
    };
    expect(parsed).toMatchObject({
      format: SQLITE_BACKUP_FORMAT,
      version: 3,
      exportedAt: FIXED_DATE.toISOString(),
      encrypted: {
        cipher: 'AES-256-GCM',
        kdf: 'PBKDF2-HMAC-SHA256',
        iterations: 600_000,
        passphraseWrap: { kdf: 'PBKDF2-HMAC-SHA256', iterations: 600_000 },
        recoveryWrap: { kdf: 'PBKDF2-HMAC-SHA256', iterations: 600_000 },
      },
    });
    expect(parsed.encrypted.iv).not.toBe(parsed.encrypted.passphraseWrap.iv);
    expect(parsed.encrypted.passphraseWrap.salt).not.toBe(parsed.encrypted.recoveryWrap.salt);
    expect(parsed.encrypted.ciphertext.length).toBeGreaterThan(0);
    const signature = JSON.parse(file.signature.content) as {
      version: number;
      algorithm: string;
      publicKey: string;
      fingerprint: string;
    };
    expect(signature).toMatchObject({ version: 2, algorithm: 'Ed25519' });
    expect(signature.publicKey).not.toHaveLength(0);
    expect(signature.fingerprint).not.toHaveLength(0);
  });

  it('uses fresh salts, IVs, DEKs and recovery codes for every backup', async () => {
    const { service } = createService();
    const firstFile = await service.create(PASSPHRASE);
    const secondFile = await service.create(PASSPHRASE);
    const first = JSON.parse(firstFile.content) as {
      encrypted: {
        iv: string;
        ciphertext: string;
        passphraseWrap: { salt: string; iv: string; wrappedKey: string };
        recoveryWrap: { salt: string; iv: string; wrappedKey: string };
      };
    };
    const second = JSON.parse(secondFile.content) as typeof first;

    expect(first.encrypted.passphraseWrap.salt).not.toBe(second.encrypted.passphraseWrap.salt);
    expect(first.encrypted.iv).not.toBe(second.encrypted.iv);
    expect(first.encrypted.ciphertext).not.toBe(second.encrypted.ciphertext);
    expect(first.encrypted.recoveryWrap.wrappedKey).not.toBe(
      second.encrypted.recoveryWrap.wrappedKey,
    );
    expect(firstFile.recoveryCode).not.toBe(secondFile.recoveryCode);
  });

  it('decrypts and restores the original SQLite bytes', async () => {
    const { service, calls } = createService();
    const file = await service.create(PASSPHRASE);

    const result = await service.restore(file.fileName, file.content, PASSPHRASE);

    expect(result).toEqual({
      restoredAt: FIXED_DATE,
      summary: '12 productos, 4 clientes, 7 ventas.',
    });
    expect(calls.filter((call) => call.method === 'import')).toHaveLength(1);
    expect(Array.from(calls.at(-1)?.bytes ?? [])).toEqual(Array.from(SAMPLE_BYTES));
  });

  it('restores with the one-time recovery code without the passphrase, and verifies the signature alone', async () => {
    const { service, calls } = createService();
    const file = await service.create(PASSPHRASE);
    const lowerWithoutHyphens = file.recoveryCode.toLowerCase().replace(/-/g, '');

    const result = await service.restore(
      file.fileName,
      file.content,
      undefined,
      file.signature.content,
      `  ${lowerWithoutHyphens}  `,
    );

    expect(result.summary).toContain('12 productos');
    expect(Array.from(calls.at(-1)?.bytes ?? [])).toEqual(Array.from(SAMPLE_BYTES));

    const wrong = await caughtError(
      service.restore(
        file.fileName,
        file.content,
        undefined,
        file.signature.content,
        'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA',
      ),
    );
    expect(wrong.code).toBe('INVALID_BACKUP_RECOVERY_CODE');
    expect(wrong.message).not.toContain('AAAA');

    const malformed = await caughtError(
      service.restore(file.fileName, file.content, undefined, undefined, 'codigo-invalido'),
    );
    expect(malformed.code).toBe('INVALID_BACKUP_RECOVERY_CODE');
  });

  it('still restores legacy v1 unencrypted envelopes without a passphrase', async () => {
    const { service, calls } = createService();

    const result = await service.restore('legacy.json', createLegacyEnvelope());

    expect(result.summary).toContain('12 productos');
    expect(Array.from(calls.at(-1)?.bytes ?? [])).toEqual(Array.from(SAMPLE_BYTES));
  });

  it('rejects a missing, wrong passphrase or tampered file before importing', async () => {
    const { service, calls } = createService();
    const file = await service.create(PASSPHRASE);
    const parsed = JSON.parse(file.content) as {
      exportedAt: string;
      encrypted: { ciphertext: string };
    };

    const missing = await caughtError(service.restore(file.fileName, file.content));
    expect(missing.code).toBe('BACKUP_PASSPHRASE_REQUIRED');

    const wrong = await caughtError(service.restore(file.fileName, file.content, 'otra-clave-2026'));
    expect(wrong.code).toBe('INVALID_BACKUP_PASSPHRASE');
    expect(wrong.message).not.toContain('otra-clave-2026');

    const tamperedCiphertext = `${parsed.encrypted.ciphertext.slice(0, -4)}AAAA`;
    const tamperedBody = JSON.stringify({
      ...parsed,
      encrypted: { ...parsed.encrypted, ciphertext: tamperedCiphertext },
    });
    const tampered = await caughtError(service.restore(file.fileName, tamperedBody, PASSPHRASE));
    expect(tampered.code).toBe('INVALID_BACKUP_PASSPHRASE');

    const tamperedHeader = JSON.stringify({
      ...parsed,
      exportedAt: '2026-12-16T10:20:31.000Z',
    });
    const header = await caughtError(service.restore(file.fileName, tamperedHeader, PASSPHRASE));
    expect(header.code).toBe('INVALID_BACKUP_PASSPHRASE');

    const wrap = (parsed.encrypted as unknown as {
      passphraseWrap: { wrappedKey: string };
    }).passphraseWrap;
    const tamperedKey = `${wrap.wrappedKey[0] === 'A' ? 'B' : 'A'}${wrap.wrappedKey.slice(1)}`;
    const tamperedWrap = JSON.stringify({
      ...parsed,
      encrypted: {
        ...parsed.encrypted,
        passphraseWrap: { ...wrap, wrappedKey: tamperedKey },
      },
    });
    const wrapped = await caughtError(service.restore(file.fileName, tamperedWrap, PASSPHRASE));
    expect(wrapped.code).toBe('INVALID_BACKUP_PASSPHRASE');

    expect(calls.filter((call) => call.method === 'import')).toHaveLength(0);
  });

  it('rejects malformed, unsupported-version or downgraded metadata envelopes', async () => {
    const { service, calls } = createService();
    const valid = await service.create(PASSPHRASE);
    const parsed = JSON.parse(valid.content) as {
      format: string;
      version: number;
      exportedAt: string;
      encrypted: Record<string, unknown>;
    };

    const invalidContents = [
      '{no es json',
      JSON.stringify({ format: 'otro', version: 1, encoding: 'base64', database: 'AAAA' }),
      JSON.stringify({ format: SQLITE_BACKUP_FORMAT, version: 4, encoding: 'base64', database: 'AAAA' }),
      JSON.stringify({ format: SQLITE_BACKUP_FORMAT, version: 1, encoding: 'hex', database: 'AAAA' }),
      JSON.stringify({ format: SQLITE_BACKUP_FORMAT, version: 1, encoding: 'base64', database: 'no base64!' }),
      JSON.stringify({ format: SQLITE_BACKUP_FORMAT, version: 1, encoding: 'base64', database: '' }),
      JSON.stringify({
        ...parsed,
        encrypted: { ...parsed.encrypted, iterations: 1_000 },
      }),
      JSON.stringify({
        ...parsed,
        encrypted: { ...parsed.encrypted, cipher: 'AES-128-GCM' },
      }),
      JSON.stringify({
        ...parsed,
        encrypted: {
          ...parsed.encrypted,
          passphraseWrap: {
            ...(parsed.encrypted as unknown as { passphraseWrap: Record<string, unknown> })
              .passphraseWrap,
            salt: 'AAAA',
          },
        },
      }),
      JSON.stringify({
        ...parsed,
        encrypted: {
          ...parsed.encrypted,
          recoveryWrap: {
            ...(parsed.encrypted as unknown as { recoveryWrap: Record<string, unknown> })
              .recoveryWrap,
            iterations: 1_000,
          },
        },
      }),
      JSON.stringify({ ...parsed, version: 2, encrypted: 'no-es-objeto' }),
      ' '.repeat(MAX_SQLITE_BACKUP_CONTENT_CHARS + 1),
    ];

    for (const content of invalidContents) {
      const error = await caughtError(service.restore('malo.json', content, PASSPHRASE));
      expect(error.code).toBe('INVALID_BACKUP');
    }
    expect(calls.filter((call) => call.method === 'import')).toHaveLength(0);
  });

  it('rejects weak passphrases before exporting data', async () => {
    const { service, calls } = createService();

    const error = await caughtError(service.create('corta'));

    expect(error.code).toBe('INVALID_BACKUP_PASSPHRASE');
    expect(calls).toHaveLength(0);
  });

  it('maps export failures to a stable safe application error', async () => {
    const { service } = createService({
      exportDatabase: async () => {
        throw new Error('SQLITE_IOERR /ruta/secreta/cajati.sqlite');
      },
    });

    const error = await caughtError(service.create(PASSPHRASE));
    expect(error.code).toBe('BACKUP_CREATE_FAILED');
    expect(error.message).not.toContain('/ruta/secreta');
  });

  it('maps worker validation and availability errors to stable codes', async () => {
    const { service: validService } = createService();
    const encryptedFile = await validService.create(PASSPHRASE);

    const cases: Array<[string, string]> = [
      ['INVALID_BACKUP_SIZE', 'INVALID_BACKUP'],
      ['INVALID_BACKUP_INTEGRITY', 'INVALID_BACKUP'],
      ['INVALID_BACKUP_SCHEMA', 'INVALID_BACKUP'],
      ['INVALID_BACKUP_NO_ADMIN', 'INVALID_BACKUP'],
      ['BACKUP_NOT_AVAILABLE', 'BACKUP_NOT_AVAILABLE'],
      ['SQLITE_IOERR /ruta_secreta', 'BACKUP_RESTORE_FAILED'],
    ];

    for (const [workerCode, expectedCode] of cases) {
      const { service } = createService({
        importDatabase: async () => {
          throw new Error(workerCode);
        },
      });
      const error = await caughtError(
        service.restore(encryptedFile.fileName, encryptedFile.content, PASSPHRASE),
      );
      expect(error.code).toBe(expectedCode);
      expect(error.message).not.toContain('SQLITE_IOERR');
      expect(error.message).not.toContain('/ruta_secreta');
    }
  });
});
