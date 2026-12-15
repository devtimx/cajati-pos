import type { CashShift } from '../../domain/entities';
import { calculateExpectedCash, summarizeShift, type ShiftSummary } from '../../domain/shift';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { closeShiftSchema, type CloseShiftRequest } from '../../validators/shifts';
import { loadOwnedShift } from './shift-access';

export interface CloseShiftDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export interface CloseShiftResult {
  shift: CashShift;
  summary: ShiftSummary;
}

/** Corte Z: blind count, expected-vs-declared difference and definitive close. */
export class CloseShift {
  constructor(private readonly dependencies: CloseShiftDependencies) {}

  async execute(rawRequest: CloseShiftRequest): Promise<CloseShiftResult> {
    const input = closeShiftSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const { shift } = await loadOwnedShift(repositories, input.shiftId, input.userId, {
        requireOpen: true,
      });
      const [sales, movements] = await Promise.all([
        repositories.sales.listByShiftId(shift.id),
        repositories.cashMovements.listByShiftId(shift.id),
      ]);

      const now = this.dependencies.clock.now();
      const expectedCashCents = calculateExpectedCash(shift, sales, movements);
      const differenceCents = input.declaredCashCents - expectedCashCents;
      const closedShift: CashShift = {
        ...shift,
        closedAt: now,
        expectedCashCents,
        declaredCashCents: input.declaredCashCents,
        differenceCents,
        notes: input.notes ?? null,
        status: 'CLOSED',
      };

      await repositories.shifts.update(closedShift);
      const summary = summarizeShift(closedShift, sales, movements, now);

      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: input.userId,
        authorizerUserId: null,
        action: 'SHIFT_CLOSE',
        entityType: 'CASH_SHIFT',
        entityId: shift.id,
        detailsJson: JSON.stringify({
          expectedCashCents,
          declaredCashCents: input.declaredCashCents,
          differenceCents,
          salesCount: summary.salesCount,
          grossSalesCents: summary.grossSalesCents,
          cashSalesCents: summary.cashSalesCents,
          taxIvaCents: summary.taxIvaCents,
          taxIepsCents: summary.taxIepsCents,
        }),
        createdAt: now,
      });

      return { shift: closedShift, summary };
    });
  }
}
