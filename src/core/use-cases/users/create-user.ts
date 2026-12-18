import type { User } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import { assertValidPinFormat } from '../../domain/pin';
import { assertValidPasswordFormat } from '../../domain/password';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { PinHasher } from '../../ports/security';
import type { Clock, IdGenerator } from '../../ports/system';
import { createUserSchema, type CreateUserRequest } from '../../validators/users';

export interface CreateUserDependencies {
  unitOfWork: CheckoutUnitOfWork;
  pinHasher: PinHasher;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class CreateUser {
  constructor(private readonly dependencies: CreateUserDependencies) {}

  async execute(rawRequest: CreateUserRequest): Promise<User> {
    const input = createUserSchema.parse(rawRequest);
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
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'crear usuarios',
        actorUserId: input.actorUserId,
      });

      const existing = await repositories.users.findByName(input.name);
      if (existing) {
        throw new AppError('USER_ALREADY_EXISTS', 'Ya existe un usuario con ese nombre.', {
          name: input.name,
          userId: existing.id,
        });
      }

      const now = this.dependencies.clock.now();
      const user: User = {
        id: this.dependencies.idGenerator.newId(),
        name: input.name,
        role: input.role,
        active: true,
        pinHash,
        passwordHash,
        failedPinAttempts: 0,
        lockedUntil: null,
      };

      await repositories.users.save(user);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'USER_CREATE',
        entityType: 'USER',
        entityId: user.id,
        detailsJson: JSON.stringify({ name: user.name, role: user.role }),
        createdAt: now,
      });

      return user;
    });
  }
}
