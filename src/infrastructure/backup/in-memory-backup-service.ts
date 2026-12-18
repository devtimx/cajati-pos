import { AppError } from '../../core/domain/errors';
import type { BackupFile, BackupRestoreResult, BackupService } from '../../core/ports/backup';
import type { InMemoryDatabase } from '../repositories/in-memory/in-memory-database';
import {
  assertBackupPassphrase,
  decryptBackupPayload,
  decryptBackupPayloadV3,
  encryptBackupPayloadV3,
  parseEncryptedBackupPayload,
  parseEncryptedBackupPayloadV3,
  type BackupEncryptionContext,
  type EncryptedBackupPayloadV3,
} from './backup-crypto';
import {
  backupSignatureFileNameFor,
  createBackupSignatureV2,
  verifyBackupSignature,
} from './backup-signature';
import { inMemoryStateSchema, type InMemoryStateSnapshot } from './in-memory-state-schema';

const FORMAT = 'cajati-pos-backup';
const LEGACY_VERSION = 1;
const ENCRYPTED_VERSION = 2;
const RECOVERY_VERSION = 3;

const DATE_KEYS = new Set([
  'createdAt',
  'updatedAt',
  'openedAt',
  'closedAt',
  'lockedUntil',
  'cancelledAt',
]);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface LegacyBackupEnvelope {
  format: string;
  version: 1;
  exportedAt?: string;
  state: unknown;
}

interface RecoveryBackupEnvelope {
  format: string;
  version: typeof RECOVERY_VERSION;
  exportedAt: string;
  encrypted: EncryptedBackupPayloadV3;
}

function revive(_key: string, value: unknown): unknown {
  if (typeof value === 'string' && DATE_KEYS.has(_key)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date;
  }
  return value;
}

function memoryEncryptionContext(exportedAt: string): BackupEncryptionContext {
  return {
    format: FORMAT,
    context: 'memory',
    exportedAt,
  };
}

function parseState(value: unknown): InMemoryStateSnapshot {
  const parsed = inMemoryStateSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(
      'INVALID_BACKUP',
      'El respaldo contiene entidades, fechas o importes inválidos.',
    );
  }
  if (!parsed.data.users.some((user) => user.role === 'ADMIN' && user.active)) {
    throw new AppError('INVALID_BACKUP', 'El respaldo no contiene un administrador activo.');
  }
  return parsed.data;
}

function parseBackupEnvelope(content: string, fileName: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content, revive);
  } catch {
    throw new AppError('INVALID_BACKUP', 'El archivo no es un JSON válido.', { fileName });
  }
  return parsed;
}

/**
 * Demo backup: serializes the whole in-memory snapshot as encrypted JSON so
 * demo mode can export/restore without Tauri. Legacy v1 plaintext demo files
 * remain restorable. In Tauri, `TauriBackupService` handles the verified
 * native snapshot of `cajati.sqlite`.
 */
export class InMemoryBackupService implements BackupService {
  constructor(
    private readonly database: InMemoryDatabase,
    private readonly now: () => Date = () => new Date(),
  ) {}

  describe(): string {
    return 'Respaldo cifrado del estado en memoria con recuperación (demostración web).';
  }

  async create(passphrase: string): Promise<BackupFile> {
    assertBackupPassphrase(passphrase);
    const exportedAt = this.now();
    const exportedAtIso = exportedAt.toISOString();
    const plaintext = encoder.encode(JSON.stringify(this.database.state));
    const { encrypted, recoveryCode } = await encryptBackupPayloadV3(
      plaintext,
      passphrase,
      memoryEncryptionContext(exportedAtIso),
    );
    const envelope: RecoveryBackupEnvelope = {
      format: FORMAT,
      version: RECOVERY_VERSION,
      exportedAt: exportedAtIso,
      encrypted,
    };
    const fileName = `cajati-pos-${exportedAtIso.slice(0, 19).replace(/[:T]/g, '-')}.json`;
    const content = JSON.stringify(envelope, null, 2);
    return {
      fileName,
      mimeType: 'application/json',
      content,
      recoveryCode,
      signature: {
        fileName: backupSignatureFileNameFor(fileName),
        mimeType: 'application/json',
        content: await createBackupSignatureV2(content, exportedAt),
      },
    };
  }

  async restore(
    fileName: string,
    content: string,
    passphrase?: string,
    signatureContent?: string,
    recoveryCode?: string,
  ): Promise<BackupRestoreResult> {
    if (signatureContent !== undefined) {
      await verifyBackupSignature(content, signatureContent, passphrase);
    }
    const parsed = parseBackupEnvelope(content, fileName);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo de CajaTi POS.', {
        fileName,
      });
    }
    const envelope = parsed as Record<string, unknown>;
    if (envelope.format !== FORMAT) {
      throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo de CajaTi POS.', {
        fileName,
      });
    }

    let rawState: unknown;
    if (envelope.version === LEGACY_VERSION) {
      rawState = (envelope as unknown as LegacyBackupEnvelope).state;
    } else if (envelope.version === ENCRYPTED_VERSION) {
      const exportedAt =
        typeof envelope.exportedAt === 'string' && envelope.exportedAt.length <= 64
          ? envelope.exportedAt
          : null;
      const encrypted = parseEncryptedBackupPayload(envelope.encrypted);
      if (
        !exportedAt ||
        Number.isNaN(new Date(exportedAt).getTime()) ||
        !encrypted
      ) {
        throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo de CajaTi POS.', {
          fileName,
        });
      }
      let plaintext: Uint8Array;
      try {
        plaintext = await decryptBackupPayload(
          encrypted,
          passphrase,
          memoryEncryptionContext(exportedAt),
        );
      } catch (caught) {
        if (caught instanceof AppError) {
          throw caught;
        }
        throw new AppError('INVALID_BACKUP_PASSPHRASE', 'No fue posible descifrar el respaldo.', {
          fileName,
        });
      }
      try {
        rawState = JSON.parse(decoder.decode(plaintext), revive);
      } catch {
        throw new AppError('INVALID_BACKUP', 'El contenido del respaldo está dañado.', {
          fileName,
        });
      }
    } else if (envelope.version === RECOVERY_VERSION) {
      const exportedAt =
        typeof envelope.exportedAt === 'string' && envelope.exportedAt.length <= 64
          ? envelope.exportedAt
          : null;
      const encrypted = parseEncryptedBackupPayloadV3(envelope.encrypted);
      if (!exportedAt || Number.isNaN(new Date(exportedAt).getTime()) || !encrypted) {
        throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo de CajaTi POS.', {
          fileName,
        });
      }
      let plaintext: Uint8Array;
      try {
        plaintext = await decryptBackupPayloadV3(
          encrypted,
          passphrase,
          recoveryCode,
          memoryEncryptionContext(exportedAt),
        );
      } catch (caught) {
        if (caught instanceof AppError) {
          throw caught;
        }
        throw new AppError('INVALID_BACKUP_PASSPHRASE', 'No fue posible descifrar el respaldo.', {
          fileName,
        });
      }
      try {
        rawState = JSON.parse(decoder.decode(plaintext), revive);
      } catch {
        throw new AppError('INVALID_BACKUP', 'El contenido del respaldo está dañado.', {
          fileName,
        });
      }
    } else {
      throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo de CajaTi POS.', {
        fileName,
      });
    }

    const state = parseState(rawState);

    try {
      this.database.replaceState(state);
    } catch {
      throw new AppError('BACKUP_RESTORE_FAILED', 'No fue posible restaurar el respaldo.', {
        fileName,
      });
    }

    const restoredAt = this.now();
    const current = this.database.state;
    return {
      restoredAt,
      summary: `${current.products.length} productos, ${current.customers.length} clientes, ${current.sales.length} ventas.`,
    };
  }
}
