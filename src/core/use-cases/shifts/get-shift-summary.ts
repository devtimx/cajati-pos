import { summarizeShift, type ShiftSummary } from '../../domain/shift';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock } from '../../ports/system';
import { shiftSummarySchema, type ShiftSummaryRequest } from '../../validators/shifts';
import { loadOwnedShift } from './shift-access';

export interface GetShiftSummaryDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
}

/** Corte X: read-only snapshot that never changes the shift state. */
export class GetShiftSummary {
  constructor(private readonly dependencies: GetShiftSummaryDependencies) {}

  async execute(rawRequest: ShiftSummaryRequest): Promise<ShiftSummary> {
    const input = shiftSummarySchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const { shift } = await loadOwnedShift(repositories, input.shiftId, input.userId);
      const [sales, movements] = await Promise.all([
        repositories.sales.listByShiftId(shift.id),
        repositories.cashMovements.listByShiftId(shift.id),
      ]);

      return summarizeShift(shift, sales, movements, this.dependencies.clock.now());
    });
  }
}
