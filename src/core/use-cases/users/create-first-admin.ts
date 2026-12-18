import type { User } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertValidPinFormat } from '../../domain/pin';
import { assertValidPasswordFormat } from '../../domain/password';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { PinHasher } from '../../ports/security';
import type { Clock, IdGenerator } from '../../ports/system';
import {
  createFirstAdminSchema,
  type CreateFirstAdminRequest,
} from '../../validators/users';

export interface CreateFirstAdminDependencies {
  unitOfWork: CheckoutUnitOfWork;
  pinHasher: PinHasher;
  clock: Clock;
  idGenerator: IdGenerator;
}

/**
 * Creates the first local administrator.
 *
 * It is intentionally not role-gated: there is no actor yet. The guard is the
 * absence of users, checked inside the same unit of work so two concurrent
 * first-run requests cannot both succeed. Once an installation has users, all
 * further accounts go through `CreateUser` and require an active administrator.
 */
export class CreateFirstAdmin {
  constructor(private readonly dependencies: CreateFirstAdminDependencies) {}

  async execute(rawRequest: CreateFirstAdminRequest): Promise<User> {
    const input = createFirstAdminSchema.parse(rawRequest);
    assertValidPinFormat(input.pin);
    if (input.password !== undefined) {
      assertValidPasswordFormat(input.password);
    }
    const pinHash = await this.dependencies.pinHasher.hash(input.pin);
    const passwordHash =
      input.password !== undefined
        ? await this.dependencies.pinHasher.hash(input.password)
        : null;

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const existing = await repositories.users.list();
      if (existing.length > 0) {
        throw new AppError(
          'SETUP_ALREADY_COMPLETED',
          'La instalación ya tiene usuarios; el alta inicial solo se permite una vez.',
        );
      }

      const now = this.dependencies.clock.now();
      const admin: User = {
        id: this.dependencies.idGenerator.newId(),
        name: input.name,
        role: 'ADMIN',
        active: true,
        pinHash,
        passwordHash,
        failedPinAttempts: 0,
        lockedUntil: null,
      };

      await repositories.users.save(admin);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: admin.id,
        authorizerUserId: null,
        action: 'USER_CREATE',
        entityType: 'USER',
        entityId: admin.id,
        detailsJson: JSON.stringify({ name: admin.name, role: admin.role, bootstrap: true }),
        createdAt: now,
      });

      return admin;
    });
  }
}
