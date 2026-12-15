import { calculateExpectedCash } from '../../domain/shift';
import type { CashMovement } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import {
  cashMovementSchema,
  type CashMovementInputType,
  type CashMovementRequest,
} from '../../validators/shifts';
import type { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { loadOwnedShift } from './shift-access';

const AUDIT_ACTION: Record<CashMovementInputType, string> = {
  WITHDRAWAL: 'CASH_WITHDRAWAL',
  DEPOSIT: 'CASH_DEPOSIT',
  EXPENSE: 'CASH_EXPENSE',
};

/** Withdrawals and expenses always require supervisor/admin approval. */
const REQUIRES_AUTHORIZATION: ReadonlySet<CashMovementInputType> = new Set([
  'WITHDRAWAL',
  'EXPENSE',
]);

export interface RegisterCashMovementDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
  authorizeSupervisor: AuthorizeSupervisor;
}

export class RegisterCashMovement {
  constructor(private readonly dependencies: RegisterCashMovementDependencies) {}

  async execute(rawRequest: CashMovementRequest): Promise<CashMovement> {
    const input = cashMovementSchema.parse(rawRequest);

    if (input.type === 'EXPENSE' && !input.notes) {
      throw new AppError(
        'CASH_MOVEMENT_NOTES_REQUIRED',
        'Los gastos de caja requieren un motivo.',
        { shiftId: input.shiftId },
      );
    }

    let authorizerUserId: string | null = null;
    if (REQUIRES_AUTHORIZATION.has(input.type)) {
      if (!input.authorizerUserId || !input.authorizerPin) {
        throw new AppError(
          'PERMISSION_DENIED',
          'Este movimiento requiere autorización de un supervisor o administrador.',
          { shiftId: input.shiftId, type: input.type },
        );
      }
      const authorization = await this.dependencies.authorizeSupervisor.execute({
        authorizerUserId: input.authorizerUserId,
        pin: input.authorizerPin,
      });
      authorizerUserId = authorization.user.id;
    }

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const { shift } = await loadOwnedShift(repositories, input.shiftId, input.userId, {
        requireOpen: true,
      });

      const [sales, movements] = await Promise.all([
        repositories.sales.listByShiftId(shift.id),
        repositories.cashMovements.listByShiftId(shift.id),
      ]);
      const availableCash = calculateExpectedCash(shift, sales, movements);

      if (input.type !== 'DEPOSIT' && input.amountCents > availableCash) {
        throw new AppError(
          'INSUFFICIENT_CASH',
          'El movimiento excede el efectivo disponible en caja.',
          {
            shiftId: shift.id,
            availableCashCents: availableCash,
            requestedCents: input.amountCents,
          },
        );
      }

      const now = this.dependencies.clock.now();
      const movement: CashMovement = {
        id: this.dependencies.idGenerator.newId(),
        shiftId: shift.id,
        userId: input.userId,
        type: input.type,
        amountCents: input.amountCents,
        referenceType: null,
        referenceId: null,
        notes: input.notes ?? null,
        createdAt: now,
        syncStatus: 'PENDING',
      };

      await repositories.cashMovements.append(movement);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: input.userId,
        authorizerUserId,
        action: AUDIT_ACTION[input.type],
        entityType: 'CASH_SHIFT',
        entityId: shift.id,
        detailsJson: JSON.stringify({
          movementId: movement.id,
          type: movement.type,
          amountCents: movement.amountCents,
          availableCashCents: availableCash,
        }),
        createdAt: now,
      });

      return movement;
    });
  }
}
