import type { User } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { updateUserSchema, type UpdateUserRequest } from '../../validators/users';

export interface UpdateUserDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class UpdateUser {
  constructor(private readonly dependencies: UpdateUserDependencies) {}

  async execute(rawRequest: UpdateUserRequest): Promise<User> {
    const input = updateUserSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'editar usuarios',
        actorUserId: input.actorUserId,
      });

      const target = await repositories.users.findById(input.userId);
      if (!target) {
        throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario.', {
          userId: input.userId,
        });
      }

      if (target.id === actor.id && !input.active) {
        throw new AppError('SELF_DEACTIVATION', 'No puedes desactivar tu propia cuenta.', {
          userId: target.id,
        });
      }

      const losesAdmin = target.role === 'ADMIN' && target.active && (input.role !== 'ADMIN' || !input.active);
      if (losesAdmin) {
        const users = await repositories.users.list();
        const otherAdmins = users.filter(
          (user) => user.id !== target.id && user.role === 'ADMIN' && user.active,
        );
        if (otherAdmins.length === 0) {
          throw new AppError(
            'LAST_ADMIN_REQUIRED',
            'Debe existir al menos un administrador activo.',
            { userId: target.id },
          );
        }
      }

      if (input.name !== target.name) {
        const duplicate = await repositories.users.findByName(input.name);
        if (duplicate && duplicate.id !== target.id) {
          throw new AppError('USER_ALREADY_EXISTS', 'Ya existe un usuario con ese nombre.', {
            name: input.name,
            userId: duplicate.id,
          });
        }
      }

      const updated: User = {
        ...target,
        name: input.name,
        role: input.role,
        active: input.active,
        // A user revoked by an admin must not keep a stale lockout state.
        ...(input.active ? {} : { lockedUntil: null, failedPinAttempts: 0 }),
      };
      await repositories.users.update(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'USER_UPDATE',
        entityType: 'USER',
        entityId: updated.id,
        detailsJson: JSON.stringify({
          name: updated.name,
          role: updated.role,
          active: updated.active,
        }),
        createdAt: this.dependencies.clock.now(),
      });

      return updated;
    });
  }
}
