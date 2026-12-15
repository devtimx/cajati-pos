import { assertRole } from '../../domain/authorization';
import { serializeProductsToCsv } from '../../domain/product-csv';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock } from '../../ports/system';
import { exportProductsSchema, type ExportProductsRequest } from '../../validators/inventory';

export interface ExportProductsDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
}

export interface ExportProductsResult {
  fileName: string;
  content: string;
  productCount: number;
}

function dateStamp(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export class ExportProducts {
  constructor(private readonly dependencies: ExportProductsDependencies) {}

  async execute(rawRequest: ExportProductsRequest): Promise<ExportProductsResult> {
    const input = exportProductsSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'exportar productos',
        actorUserId: input.actorUserId,
      });

      const products = await repositories.products.listAll();
      return {
        fileName: `productos-${dateStamp(this.dependencies.clock.now())}.csv`,
        content: serializeProductsToCsv(products),
        productCount: products.length,
      };
    });
  }
}
