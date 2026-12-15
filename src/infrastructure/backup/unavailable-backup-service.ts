import { AppError } from '../../core/domain/errors';
import type { BackupFile, BackupRestoreResult, BackupService } from '../../core/ports/backup';

/**
 * Placeholder for persistent backends until the native SQLite copy/restore
 * adapter lands. It fails loudly instead of exporting a partial snapshot that
 * could be mistaken for a real backup.
 */
export class UnavailableBackupService implements BackupService {
  constructor(
    private readonly reason = 'El respaldo del archivo SQLite aún no está implementado.',
  ) {}

  describe(): string {
    return this.reason;
  }

  async create(): Promise<BackupFile> {
    throw new AppError('BACKUP_NOT_AVAILABLE', this.reason);
  }

  async restore(): Promise<BackupRestoreResult> {
    throw new AppError('BACKUP_NOT_AVAILABLE', this.reason);
  }
}
