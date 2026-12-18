import type { User } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import {
  MAX_FAILED_PIN_ATTEMPTS,
  isLocked,
  nextLockUntil,
  remainingLockSeconds,
} from '../../domain/pin';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { PinHasher } from '../../ports/security';
import type { Clock, IdGenerator } from '../../ports/system';
import {
  authenticatePasswordSchema,
  type AuthenticatePasswordRequest,
} from '../../validators/users';

export interface AuthenticateUserWithPasswordDependencies {
  unitOfWork: CheckoutUnitOfWork;
  pinHasher: PinHasher;
  clock: Clock;
  idGenerator: IdGenerator;
}

/** Optional password login; shares lockout counters with PIN authentication. */
export class AuthenticateUserWithPassword {
  constructor(private readonly dependencies: AuthenticateUserWithPasswordDependencies) {}

  async execute(rawRequest: AuthenticatePasswordRequest): Promise<User> {
    const input = authenticatePasswordSchema.parse(rawRequest);

    const outcome = await this.dependencies.unitOfWork.run(async (repositories) => {
      const user = await repositories.users.findById(input.userId);
      if (!user) {
        throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario.', {
          userId: input.userId,
        });
      }
      if (!user.active) {
        throw new AppError('USER_INACTIVE', 'El usuario está desactivado.', {
          userId: user.id,
        });
      }

      const now = this.dependencies.clock.now();
      if (isLocked(user, now)) {
        throw new AppError('USER_LOCKED', 'La cuenta está bloqueada temporalmente.', {
          userId: user.id,
          remainingSeconds: remainingLockSeconds(user, now),
        });
      }

      const valid =
        user.passwordHash !== null &&
        (await this.dependencies.pinHasher.verify(input.password, user.passwordHash));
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
          userId: user.id,
          authorizerUserId: null,
          action: 'USER_LOGIN_FAILED',
          entityType: 'USER',
          entityId: user.id,
          detailsJson: JSON.stringify({
            method: 'PASSWORD',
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
        authorizerUserId: null,
        action: 'USER_LOGIN',
        entityType: 'USER',
        entityId: user.id,
        detailsJson: JSON.stringify({ role: user.role, method: 'PASSWORD' }),
        createdAt: now,
      });

      return { ok: true as const, user: { ...user, failedPinAttempts: 0, lockedUntil: null } };
    });

    if (!outcome.ok) {
      if (outcome.lockedUntil) {
        throw new AppError('USER_LOCKED', 'La cuenta quedó bloqueada por demasiados intentos.', {
          lockedUntil: outcome.lockedUntil.toISOString(),
        });
      }
      throw new AppError('INVALID_PASSWORD', 'La contraseña no es correcta.', {
        userId: input.userId,
      });
    }

    return outcome.user;
  }
}
