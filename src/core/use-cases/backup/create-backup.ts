import type { BackupFile } from '../../ports/backup';
import type { BackupService } from '../../ports/backup';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { createBackupSchema, type CreateBackupRequest } from '../../validators/settings';

export interface CreateBackupDependencies {
  unitOfWork: CheckoutUnitOfWork;
  backupService: BackupService;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class CreateBackup {
  constructor(private readonly dependencies: CreateBackupDependencies) {}

  async execute(rawRequest: CreateBackupRequest): Promise<BackupFile> {
    const input = createBackupSchema.parse(rawRequest);

    const actor = await this.dependencies.unitOfWork.run(async (repositories) => {
      const user = await repositories.users.findById(input.actorUserId);
      assertRole(user, ['ADMIN'], {
        action: 'crear respaldos',
        actorUserId: input.actorUserId,
      });
      return user;
    });

    const file = await this.dependencies.backupService.create(input.passphrase);

    await this.dependencies.unitOfWork.run(async (repositories) => {
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'BACKUP_CREATE',
        entityType: 'BACKUP',
        entityId: null,
        detailsJson: JSON.stringify({
          fileName: file.fileName,
          signatureFileName: file.signature.fileName,
          sizeBytes: file.content.length,
        }),
        createdAt: this.dependencies.clock.now(),
      });
    });

    return file;
  }
}
