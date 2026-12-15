import type { CashShift } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { openShiftSchema, type OpenShiftRequest } from '../../validators/shifts';

export interface OpenShiftDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class OpenShift {
  constructor(private readonly dependencies: OpenShiftDependencies) {}

  async execute(rawRequest: OpenShiftRequest): Promise<CashShift> {
    const input = openShiftSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const user = await repositories.users.findById(input.userId);
      if (!user) {
        throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario.', {
          userId: input.userId,
        });
      }
      if (!user.active) {
        throw new AppError('USER_INACTIVE', 'El usuario está desactivado.', {
          userId: input.userId,
        });
      }

      const existing = await repositories.shifts.findOpenByUserId(input.userId);
      if (existing) {
        throw new AppError('SHIFT_ALREADY_OPEN', 'Ya existe un turno abierto para este usuario.', {
          shiftId: existing.id,
        });
      }

      const now = this.dependencies.clock.now();
      const shift: CashShift = {
        id: this.dependencies.idGenerator.newId(),
        userId: input.userId,
        openedAt: now,
        closedAt: null,
        openingCashCents: input.openingCashCents,
        expectedCashCents: null,
        declaredCashCents: null,
        differenceCents: null,
        notes: null,
        status: 'OPEN',
      };

      await repositories.shifts.save(shift);
      await repositories.cashMovements.append({
        id: this.dependencies.idGenerator.newId(),
        shiftId: shift.id,
        userId: input.userId,
        type: 'OPENING',
        amountCents: input.openingCashCents,
        referenceType: 'SHIFT',
        referenceId: shift.id,
        notes: null,
        createdAt: now,
        syncStatus: 'PENDING',
      });
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: input.userId,
        authorizerUserId: null,
        action: 'SHIFT_OPEN',
        entityType: 'CASH_SHIFT',
        entityId: shift.id,
        detailsJson: JSON.stringify({ openingCashCents: input.openingCashCents }),
        createdAt: now,
      });

      return shift;
    });
  }
}
