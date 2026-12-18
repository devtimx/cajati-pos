import type { User } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import {
  MAX_FAILED_PIN_ATTEMPTS,
  assertValidPinFormat,
  isLocked,
  nextLockUntil,
  remainingLockSeconds,
} from '../../domain/pin';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { PinHasher } from '../../ports/security';
import type { Clock, IdGenerator } from '../../ports/system';
import { changeOwnPinSchema, type ChangeOwnPinRequest } from '../../validators/users';

export interface ChangeOwnPinDependencies {
  unitOfWork: CheckoutUnitOfWork;
  pinHasher: PinHasher;
  clock: Clock;
  idGenerator: IdGenerator;
}

/**
 * Lets a signed-in user rotate their own PIN after proving the current one.
 * Failed current-PIN attempts are committed before rejecting so lockout
 * counters behave exactly like at login.
 */
export class ChangeOwnPin {
  constructor(private readonly dependencies: ChangeOwnPinDependencies) {}

  async execute(rawRequest: ChangeOwnPinRequest): Promise<User> {
    const input = changeOwnPinSchema.parse(rawRequest);
    assertValidPinFormat(input.newPin);
    const newPinHash = await this.dependencies.pinHasher.hash(input.newPin);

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

      const valid = await this.dependencies.pinHasher.verify(input.currentPin, user.pinHash);
      if (!valid) {
        const failedPinAttempts = user.failedPinAttempts + 1;
        const lockedUntil =
          failedPinAttempts >= MAX_FAILED_PIN_ATTEMPTS ? nextLockUntil(now) : user.lockedUntil;
        await repositories.users.update({
          ...user,
          failedPinAttempts: lockedUntil ? 0 : failedPinAttempts,
          lockedUntil,
        });
        await repositories.auditLogs.append({
          id: this.dependencies.idGenerator.newId(),
          userId: user.id,
          authorizerUserId: null,
          action: 'USER_CREDENTIAL_CHANGE_FAILED',
          entityType: 'USER',
          entityId: user.id,
          detailsJson: JSON.stringify({
            method: 'PIN',
            failedPinAttempts,
            lockedUntil: lockedUntil?.toISOString() ?? null,
          }),
          createdAt: now,
        });
        return { ok: false as const, lockedUntil };
      }

      const updated: User = {
        ...user,
        pinHash: newPinHash,
        failedPinAttempts: 0,
        lockedUntil: null,
      };
      await repositories.users.update(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: user.id,
        authorizerUserId: null,
        action: 'USER_PIN_CHANGED',
        entityType: 'USER',
        entityId: user.id,
        detailsJson: null,
        createdAt: now,
      });
      return { ok: true as const, user: updated };
    });

    if (!outcome.ok) {
      if (outcome.lockedUntil) {
        throw new AppError('USER_LOCKED', 'La cuenta quedó bloqueada por demasiados intentos.', {
          lockedUntil: outcome.lockedUntil.toISOString(),
        });
      }
      throw new AppError('INVALID_PIN', 'El PIN actual no es correcto.', {
        userId: input.userId,
      });
    }

    return outcome.user;
  }
}
