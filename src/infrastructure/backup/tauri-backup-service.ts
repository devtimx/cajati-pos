import { AppError } from '../../core/domain/errors';
import type { BackupFile, BackupRestoreResult, BackupService } from '../../core/ports/backup';
import { assertBackupPassphrase } from './backup-crypto';
import {
  backupSignatureFileNameFor,
  createBackupSignatureV2,
  verifyBackupSignature,
} from './backup-signature';
import {
  parseSqliteBackupContent,
  restoreSqliteBackupContent,
  serializeEncryptedSqliteBackup,
  serializeSqliteBackup,
} from './sqlite-backup-envelope';

type BackupInvoker = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

interface NativeBackupPayload {
  fileName: string;
  content: string;
  exportedAt: string;
}

interface NativeRestorePayload {
  restoredAt: string;
  summary: string;
}

async function lazyInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  // Imported lazily so web builds never load the Tauri IPC module.
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, args);
}

const INVALID_BACKUP_MESSAGES: Record<string, string> = {
  INVALID_BACKUP_FORMAT: 'El archivo no es un respaldo SQLite válido de CajaTi POS.',
  INVALID_BACKUP_SIZE: 'El respaldo excede el tamaño permitido.',
  INVALID_BACKUP_INTEGRITY: 'El archivo está dañado o no es una base SQLite íntegra.',
  INVALID_BACKUP_SCHEMA: 'El respaldo no contiene el esquema de datos de CajaTi POS.',
  INVALID_BACKUP_NO_ADMIN: 'El respaldo no contiene un administrador activo.',
};

function safeCryptoError(caught: unknown): AppError | null {
  if (!(caught instanceof AppError)) {
    return null;
  }
  if (
    caught.code === 'INVALID_BACKUP' ||
    caught.code === 'INVALID_BACKUP_PASSPHRASE' ||
    caught.code === 'INVALID_BACKUP_RECOVERY_CODE' ||
    caught.code === 'BACKUP_PASSPHRASE_REQUIRED' ||
    caught.code === 'BACKUP_NOT_AVAILABLE'
  ) {
    return caught;
  }
  return null;
}

/**
 * Native Tauri backup: the Rust bridge writes a consistent `VACUUM INTO`
 * snapshot of `cajati.sqlite` and validates it with `PRAGMA integrity_check`.
 * The TS adapter encrypts that snapshot into the shared v2 envelope before it
 * leaves the device; restore decrypts v2 (or accepts legacy v1), then hands a
 * v1 envelope to the native command, which re-validates integrity, schema and
 * an active administrator before swapping the live file.
 */
export class TauriBackupService implements BackupService {
  constructor(private readonly invoke: BackupInvoker = lazyInvoke) {}

  describe(): string {
    return 'Respaldo cifrado nativo de cajati.sqlite con recuperación y firma Ed25519.';
  }

  async create(passphrase: string): Promise<BackupFile> {
    assertBackupPassphrase(passphrase);

    let native: NativeBackupPayload;
    try {
      native = await this.invoke<NativeBackupPayload>('create_database_backup');
    } catch {
      // Never surface raw native errors (filesystem paths, stack details).
      throw new AppError(
        'BACKUP_CREATE_FAILED',
        'No fue posible generar el respaldo nativo de la base de datos.',
      );
    }

    try {
      const parsed = parseSqliteBackupContent(native.fileName, native.content);
      if (parsed.version !== 1) {
        throw new AppError('INVALID_BACKUP', 'El respaldo nativo no tiene el formato esperado.');
      }
      const exportedAt =
        parsed.exportedAt && !Number.isNaN(parsed.exportedAt.getTime())
          ? parsed.exportedAt
          : new Date(native.exportedAt);
      const { content, recoveryCode } = await serializeEncryptedSqliteBackup(
        parsed.bytes,
        exportedAt,
        passphrase,
      );
      return {
        fileName: native.fileName,
        mimeType: 'application/json',
        content,
        recoveryCode,
        signature: {
          fileName: backupSignatureFileNameFor(native.fileName),
          mimeType: 'application/json',
          content: await createBackupSignatureV2(content, exportedAt),
        },
      };
    } catch (caught) {
      const safe = safeCryptoError(caught);
      if (safe) {
        throw safe;
      }
      throw new AppError(
        'BACKUP_CREATE_FAILED',
        'No fue posible generar el respaldo nativo de la base de datos.',
      );
    }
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
    let nativeContent: string;
    try {
      const parsed = parseSqliteBackupContent(fileName, content);
      // Fast path for legacy v1: preserve the original envelope so Rust reports
      // its specific validation failure codes when the SQLite file is invalid.
      if (parsed.version === 1) {
        nativeContent = content;
      } else {
        const resolved = await restoreSqliteBackupContent(
          fileName,
          content,
          passphrase,
          recoveryCode,
        );
        nativeContent = JSON.stringify(
          serializeSqliteBackup(resolved.bytes, resolved.exportedAt ?? new Date()),
          null,
          2,
        );
      }
    } catch (caught) {
      const safe = safeCryptoError(caught);
      if (safe) {
        throw safe;
      }
      throw new AppError('INVALID_BACKUP', 'El archivo no es un respaldo válido de CajaTi POS.', {
        fileName,
      });
    }

    try {
      const result = await this.invoke<NativeRestorePayload>('restore_database_backup', {
        content: nativeContent,
      });
      return {
        restoredAt: new Date(result.restoredAt),
        summary: result.summary,
      };
    } catch (caught) {
      const code = typeof caught === 'string' ? caught : '';
      const invalidMessage = INVALID_BACKUP_MESSAGES[code];
      if (invalidMessage) {
        throw new AppError('INVALID_BACKUP', invalidMessage, { fileName });
      }
      if (code === 'BACKUP_RESTORE_BUSY') {
        throw new AppError(
          'BACKUP_RESTORE_FAILED',
          'Hay una operación en curso. Intenta restaurar de nuevo en unos segundos.',
          { fileName },
        );
      }
      throw new AppError('BACKUP_RESTORE_FAILED', 'No fue posible restaurar el respaldo.', {
        fileName,
      });
    }
  }
}
