import type { Sale } from '../../domain/entities';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import {
  listShiftSalesSchema,
  type ListShiftSalesRequest,
} from '../../validators/checkout';
import { loadOwnedShift } from '../shifts/shift-access';

export interface ListShiftSalesDependencies {
  unitOfWork: CheckoutUnitOfWork;
}

/** Lists the sales of a shift owned by the requesting user, newest first. */
export class ListShiftSales {
  constructor(private readonly dependencies: ListShiftSalesDependencies) {}

  async execute(rawRequest: ListShiftSalesRequest): Promise<Sale[]> {
    const input = listShiftSalesSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const { shift } = await loadOwnedShift(repositories, input.shiftId, input.userId);
      const sales = await repositories.sales.listByShiftId(shift.id);
      return [...sales].sort(
        (left, right) =>
          right.createdAt.getTime() - left.createdAt.getTime() || right.folio - left.folio,
      );
    });
  }
}
