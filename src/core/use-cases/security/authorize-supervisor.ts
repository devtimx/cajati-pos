import type { User } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import {
  MAX_FAILED_PIN_ATTEMPTS,
  isLocked,
  nextLockUntil,
  remainingLockSeconds,
} from '../../domain/pin';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { PinHasher } from '../../ports/security';
import type { Clock, IdGenerator } from '../../ports/system';
import { authorizeSupervisorSchema, type AuthorizeSupervisorRequest } from '../../validators/users';

export interface AuthorizeSupervisorDependencies {
  unitOfWork: CheckoutUnitOfWork;
  pinHasher: PinHasher;
  clock: Clock;
  idGenerator: IdGenerator;
}

export interface AuthorizationResult {
  user: User;
  authorizedAt: Date;
}

/**
 * Verifies a supervisor/admin PIN for a sensitive action. Failed attempts are
 * committed in their own transaction before the error is thrown so lockout
 * counters survive a rejected operation.
 */
export class AuthorizeSupervisor {
  constructor(private readonly dependencies: AuthorizeSupervisorDependencies) {}

  async execute(rawRequest: AuthorizeSupervisorRequest): Promise<AuthorizationResult> {
    const input = authorizeSupervisorSchema.parse(rawRequest);

    const outcome = await this.dependencies.unitOfWork.run(async (repositories) => {
      const user = await repositories.users.findById(input.authorizerUserId);
      if (!user) {
        throw new AppError('USER_NOT_FOUND', 'No se encontró al autorizador.', {
          userId: input.authorizerUserId,
        });
      }
      assertRole(user, ['ADMIN', 'SUPERVISOR'], {
        action: 'autorizar una operación sensible',
        actorUserId: input.authorizerUserId,
      });

      const now = this.dependencies.clock.now();
      if (isLocked(user, now)) {
        throw new AppError('USER_LOCKED', 'El autorizador está bloqueado por intentos fallidos.', {
          userId: user.id,
          remainingSeconds: remainingLockSeconds(user, now),
        });
      }

      const valid = await this.dependencies.pinHasher.verify(input.pin, user.pinHash);
      if (!valid) {
        const failedPinAttempts = user.failedPinAttempts + 1;
        const lockedUntil =
          failedPinAttempts >= MAX_FAILED_PIN_ATTEMPTS ? nextLockUntil(now) : user.lockedUntil;
        const updated: User = {
          ...user,
          failedPinAttempts: lockedUntil ? 0 : failedPinAttempts,
          lockedUntil,
        };
        await repositories.users.update(updated);
        await repositories.auditLogs.append({
          id: this.dependencies.idGenerator.newId(),
          userId: null,
          authorizerUserId: user.id,
          action: 'AUTHORIZATION_FAILED',
          entityType: 'USER',
          entityId: user.id,
          detailsJson: JSON.stringify({
            failedPinAttempts,
            lockedUntil: lockedUntil?.toISOString() ?? null,
          }),
          createdAt: now,
        });
        return { ok: false as const, lockedUntil };
      }

      if (user.failedPinAttempts !== 0 || user.lockedUntil !== null) {
        await repositories.users.update({ ...user, failedPinAttempts: 0, lockedUntil: null });
      }
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: user.id,
        authorizerUserId: user.id,
        action: 'AUTHORIZATION_GRANTED',
        entityType: 'USER',
        entityId: user.id,
        detailsJson: JSON.stringify({ role: user.role }),
        createdAt: now,
      });

      return { ok: true as const, user: { ...user, failedPinAttempts: 0, lockedUntil: null } };
    });

    if (!outcome.ok) {
      if (outcome.lockedUntil) {
        throw new AppError(
          'USER_LOCKED',
          'El autorizador quedó bloqueado por demasiados intentos fallidos.',
          {
            lockedUntil: outcome.lockedUntil.toISOString(),
          },
        );
      }
      throw new AppError('INVALID_PIN', 'El PIN del supervisor no es correcto.', {
        authorizerUserId: input.authorizerUserId,
      });
    }

    return { user: outcome.user, authorizedAt: this.dependencies.clock.now() };
  }
}
