import { AppError } from '../../core/domain/errors';
import type { BackupFile, BackupRestoreResult, BackupService } from '../../core/ports/backup';
import type { SnapshotStats } from '../database/web/web-backup-validation';
import { assertBackupPassphrase } from './backup-crypto';
import {
  backupSignatureFileNameFor,
  createBackupSignatureV2,
  verifyBackupSignature,
} from './backup-signature';
import {
  backupFileNameFor,
  restoreSqliteBackupContent,
  serializeEncryptedSqliteBackup,
} from './sqlite-backup-envelope';

export interface WebBackupDatabaseClient {
  exportDatabase(): Promise<Uint8Array>;
  importDatabase(bytes: Uint8Array): Promise<SnapshotStats>;
}

const INVALID_BACKUP_MESSAGES: Record<string, string> = {
  INVALID_BACKUP_SIZE: 'El respaldo excede el tamaño permitido.',
  INVALID_BACKUP_INTEGRITY: 'El archivo está dañado o no es una base SQLite íntegra.',
  INVALID_BACKUP_SCHEMA: 'El respaldo no contiene el esquema de datos de CajaTi POS.',
  INVALID_BACKUP_NO_ADMIN: 'El respaldo no contiene un administrador activo.',
};

/**
 * Browser OPFS backup: serializes the live SQLite Wasm database into an
 * encrypted v2 envelope (legacy v1 JSON/base64 files remain restorable).
 * Restore decrypts, validates integrity, schema and active admin before
 * swapping the OPFS file.
 */
export class WebBackupService implements BackupService {
  constructor(
    private readonly database: WebBackupDatabaseClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  describe(): string {
    return 'Respaldo cifrado de la base SQLite OPFS con recuperación y firma Ed25519.';
  }

  async create(passphrase: string): Promise<BackupFile> {
    assertBackupPassphrase(passphrase);
    try {
      const bytes = await this.database.exportDatabase();
      const exportedAt = this.now();
      const { content, recoveryCode } = await serializeEncryptedSqliteBackup(
        bytes,
        exportedAt,
        passphrase,
      );
      const fileName = backupFileNameFor(exportedAt);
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
    } catch (caught) {
      if (caught instanceof AppError && caught.code === 'BACKUP_NOT_AVAILABLE') {
        throw caught;
      }
      throw new AppError(
        'BACKUP_CREATE_FAILED',
        'No fue posible generar el respaldo de la base de datos local.',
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
    const resolved = await restoreSqliteBackupContent(
      fileName,
      content,
      passphrase,
      recoveryCode,
    );

    let stats: SnapshotStats;
    try {
      stats = await this.database.importDatabase(resolved.bytes);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : '';
      const invalidMessage = INVALID_BACKUP_MESSAGES[code];
      if (invalidMessage) {
        throw new AppError('INVALID_BACKUP', invalidMessage, { fileName });
      }
      if (code === 'BACKUP_NOT_AVAILABLE') {
        throw new AppError(
          'BACKUP_NOT_AVAILABLE',
          'El respaldo no está disponible en este navegador.',
        );
      }
      throw new AppError('BACKUP_RESTORE_FAILED', 'No fue posible restaurar el respaldo.', {
        fileName,
      });
    }

    return {
      restoredAt: this.now(),
      summary: `${stats.products} productos, ${stats.customers} clientes, ${stats.sales} ventas.`,
    };
  }
}
