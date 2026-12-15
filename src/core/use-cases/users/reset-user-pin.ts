import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import { assertValidPinFormat } from '../../domain/pin';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { PinHasher } from '../../ports/security';
import type { Clock, IdGenerator } from '../../ports/system';
import { resetPinSchema, type ResetPinRequest } from '../../validators/users';

export interface ResetUserPinDependencies {
  unitOfWork: CheckoutUnitOfWork;
  pinHasher: PinHasher;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class ResetUserPin {
  constructor(private readonly dependencies: ResetUserPinDependencies) {}

  async execute(rawRequest: ResetPinRequest): Promise<void> {
    const input = resetPinSchema.parse(rawRequest);
    assertValidPinFormat(input.pin);
    const pinHash = await this.dependencies.pinHasher.hash(input.pin);

    await this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'restablecer PIN de usuarios',
        actorUserId: input.actorUserId,
      });

      const target = await repositories.users.findById(input.userId);
      if (!target) {
        throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario.', {
          userId: input.userId,
        });
      }

      await repositories.users.update({
        ...target,
        pinHash,
        failedPinAttempts: 0,
        lockedUntil: null,
      });
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'USER_PIN_RESET',
        entityType: 'USER',
        entityId: target.id,
        detailsJson: null,
        createdAt: this.dependencies.clock.now(),
      });
    });
  }
}
