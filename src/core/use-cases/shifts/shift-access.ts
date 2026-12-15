import type { CashShift, User } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import type { CheckoutRepositories } from '../../ports/repositories';

export interface OwnedShift {
  shift: CashShift;
  user: User;
}

/**
 * Loads a shift and enforces ownership plus active-user status. Callers that
 * mutate cash must additionally pass `requireOpen`.
 */
export async function loadOwnedShift(
  repositories: CheckoutRepositories,
  shiftId: string,
  userId: string,
  options: { requireOpen?: boolean } = {},
): Promise<OwnedShift> {
  const [shift, user] = await Promise.all([
    repositories.shifts.findById(shiftId),
    repositories.users.findById(userId),
  ]);

  if (!shift) {
    throw new AppError('SHIFT_NOT_FOUND', 'No se encontró el turno de caja.', { shiftId });
  }
  if (shift.userId !== userId) {
    throw new AppError('SHIFT_ACCESS_DENIED', 'El turno pertenece a otro usuario.', {
      shiftId,
      userId,
    });
  }
  if (!user) {
    throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario.', { userId });
  }
  if (!user.active) {
    throw new AppError('USER_INACTIVE', 'El usuario está desactivado.', { userId });
  }
  if (options.requireOpen && shift.status !== 'OPEN') {
    throw new AppError('SHIFT_NOT_OPEN', 'El turno de caja ya está cerrado.', {
      shiftId,
      status: shift.status,
    });
  }

  return { shift, user };
}
