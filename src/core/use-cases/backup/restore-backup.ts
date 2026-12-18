import type { BackupRestoreResult, BackupService } from '../../ports/backup';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { restoreBackupSchema, type RestoreBackupRequest } from '../../validators/settings';

export interface RestoreBackupDependencies {
  unitOfWork: CheckoutUnitOfWork;
  backupService: BackupService;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class RestoreBackup {
  constructor(private readonly dependencies: RestoreBackupDependencies) {}

  async execute(rawRequest: RestoreBackupRequest): Promise<BackupRestoreResult> {
    const input = restoreBackupSchema.parse(rawRequest);

    // Validate the actor against the current dataset BEFORE replacing it.
    await this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'restaurar respaldos',
        actorUserId: input.actorUserId,
      });
    });

    const result = await this.dependencies.backupService.restore(
      input.fileName,
      input.content,
      input.passphrase,
      input.signatureContent,
      input.recoveryCode,
    );

    await this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor?.id ?? null,
        authorizerUserId: null,
        action: 'BACKUP_RESTORE',
        entityType: 'BACKUP',
        entityId: null,
        detailsJson: JSON.stringify({
          fileName: input.fileName,
          restoredAt: result.restoredAt.toISOString(),
          summary: result.summary,
          signatureVerified: input.signatureContent !== undefined,
          usedRecoveryCode: Boolean(input.recoveryCode),
        }),
        createdAt: this.dependencies.clock.now(),
      });
    });

    return result;
  }
}
