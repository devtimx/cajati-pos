import { assertRole } from '../../domain/authorization';
import { buildSalesReport, type SalesReport } from '../../domain/reporting';
import { AppError } from '../../domain/errors';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock } from '../../ports/system';
import { salesReportSchema, type SalesReportRequest } from '../../validators/reports';

export interface GetSalesReportDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
}

/** Aggregated sales/profit report for an inclusive date range. */
export class GetSalesReport {
  constructor(private readonly dependencies: GetSalesReportDependencies) {}

  async execute(rawRequest: SalesReportRequest): Promise<SalesReport> {
    const input = salesReportSchema.parse(rawRequest);

    if (input.from.getTime() > input.to.getTime()) {
      throw new AppError('INVALID_REPORT_RANGE', 'La fecha inicial no puede ser mayor a la final.', {
        from: input.from.toISOString(),
        to: input.to.toISOString(),
      });
    }

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN', 'SUPERVISOR'], {
        action: 'consultar reportes',
        actorUserId: input.actorUserId,
      });

      const [sales, products, saleReturns] = await Promise.all([
        repositories.sales.listBetween(input.from, input.to),
        repositories.products.listAll(),
        repositories.saleReturns.listBetween(input.from, input.to),
      ]);

      return buildSalesReport({
        sales,
        saleReturns,
        products,
        from: input.from,
        to: input.to,
        generatedAt: this.dependencies.clock.now(),
      });
    });
  }
}
