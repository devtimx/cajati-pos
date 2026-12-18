import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import { assertValidPasswordFormat } from '../../domain/password';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { PinHasher } from '../../ports/security';
import type { Clock, IdGenerator } from '../../ports/system';
import { resetPasswordSchema, type ResetPasswordRequest } from '../../validators/users';

export interface ResetUserPasswordDependencies {
  unitOfWork: CheckoutUnitOfWork;
  pinHasher: PinHasher;
  clock: Clock;
  idGenerator: IdGenerator;
}

/** Administrative password reset; never returns or audits the plaintext. */
export class ResetUserPassword {
  constructor(private readonly dependencies: ResetUserPasswordDependencies) {}

  async execute(rawRequest: ResetPasswordRequest): Promise<void> {
    const input = resetPasswordSchema.parse(rawRequest);
    assertValidPasswordFormat(input.password);
    const passwordHash = await this.dependencies.pinHasher.hash(input.password);

    await this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'restablecer contraseñas de usuarios',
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
        passwordHash,
        failedPinAttempts: 0,
        lockedUntil: null,
      });
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'USER_PASSWORD_RESET',
        entityType: 'USER',
        entityId: target.id,
        detailsJson: null,
        createdAt: this.dependencies.clock.now(),
      });
    });
  }
}
