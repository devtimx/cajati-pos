import type { Product } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { reactivateProductSchema } from '../../validators/inventory';

export interface ReactivateProductDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class ReactivateProduct {
  constructor(private readonly dependencies: ReactivateProductDependencies) {}

  async execute(rawRequest: { actorUserId: string; productId: string }): Promise<Product> {
    const input = reactivateProductSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'reactivar productos',
        actorUserId: input.actorUserId,
      });

      const existing = await repositories.products.findById(input.productId);
      if (!existing) {
        throw new AppError('PRODUCT_NOT_FOUND', 'No se encontró el producto.', {
          productId: input.productId,
        });
      }

      const now = this.dependencies.clock.now();
      const updated: Product = {
        ...existing,
        active: true,
        updatedAt: now,
        syncStatus: 'PENDING',
      };
      await repositories.products.update(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'PRODUCT_REACTIVATE',
        entityType: 'PRODUCT',
        entityId: updated.id,
        detailsJson: JSON.stringify({ name: updated.name, sku: updated.sku }),
        createdAt: now,
      });

      return updated;
    });
  }
}
