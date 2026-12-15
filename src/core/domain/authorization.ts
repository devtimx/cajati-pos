import type { User, UserRole } from './entities';
import { AppError } from './errors';

export const ALL_ROLES: readonly UserRole[] = ['ADMIN', 'SUPERVISOR', 'CASHIER'];
export const SUPERVISOR_ROLES: readonly UserRole[] = ['ADMIN', 'SUPERVISOR'];

export function hasAnyRole(user: Pick<User, 'role'>, roles: readonly UserRole[]): boolean {
  return roles.includes(user.role);
}

/**
 * Authorization lives in the use cases, never only in the UI. It validates the
 * actor's role and active status, and raises a stable application error code.
 */
export function assertRole(
  actor: User | null,
  allowedRoles: readonly UserRole[],
  options: { action: string; actorUserId: string },
): asserts actor is User {
  if (!actor) {
    throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario que realiza la operación.', {
      userId: options.actorUserId,
      action: options.action,
    });
  }
  if (!actor.active) {
    throw new AppError('USER_INACTIVE', 'El usuario está desactivado.', {
      userId: actor.id,
      action: options.action,
    });
  }
  if (!allowedRoles.includes(actor.role)) {
    throw new AppError(
      'PERMISSION_DENIED',
      `No tienes permisos para ${options.action}. Se requiere rol ${allowedRoles.join(' o ')}.`,
      { userId: actor.id, role: actor.role, allowedRoles, action: options.action },
    );
  }
}
