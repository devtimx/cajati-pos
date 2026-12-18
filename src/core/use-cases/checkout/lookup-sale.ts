import type { Sale, SaleReturn } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import { lookupSaleSchema, type LookupSaleRequest } from '../../validators/checkout';
import { loadOwnedShift } from '../shifts/shift-access';

export interface LookupSaleDependencies {
  unitOfWork: CheckoutUnitOfWork;
}

export interface LookupSaleResult {
  sale: Sale;
  returns: SaleReturn[];
}

/**
 * Finds a sale by its human-facing folio so a return/cancellation can target
 * sales from closed or foreign shifts, not only the current shift's list.
 */
export class LookupSale {
  constructor(private readonly dependencies: LookupSaleDependencies) {}

  async execute(rawRequest: LookupSaleRequest): Promise<LookupSaleResult> {
    const input = lookupSaleSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      await loadOwnedShift(repositories, input.shiftId, input.userId, { requireOpen: true });

      const sale = await repositories.sales.findByFolio(input.folio);
      if (!sale) {
        throw new AppError('SALE_NOT_FOUND', 'No se encontró una venta con ese folio.', {
          folio: input.folio,
        });
      }
      const returns = await repositories.saleReturns.listBySaleId(sale.id);
      return { sale, returns };
    });
  }
}
