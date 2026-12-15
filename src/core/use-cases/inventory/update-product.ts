import type { Product } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { updateProductSchema, type UpdateProductRequest } from '../../validators/inventory';
import { assertUniqueProductIdentity, resolveCategory } from './product-helpers';

export interface UpdateProductDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class UpdateProduct {
  constructor(private readonly dependencies: UpdateProductDependencies) {}

  async execute(rawRequest: UpdateProductRequest): Promise<Product> {
    const input = updateProductSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'editar productos',
        actorUserId: input.actorUserId,
      });

      const existing = await repositories.products.findById(input.productId);
      if (!existing) {
        throw new AppError('PRODUCT_NOT_FOUND', 'No se encontró el producto.', {
          productId: input.productId,
        });
      }

      const barcode = input.barcode?.trim() || null;
      const sku = input.sku?.trim() || null;
      await assertUniqueProductIdentity(repositories, { barcode, sku }, existing.id);

      const now = this.dependencies.clock.now();
      const category = await resolveCategory(
        repositories,
        input.categoryName,
        this.dependencies.idGenerator,
      );

      const updated: Product = {
        ...existing,
        barcode,
        sku,
        name: input.name,
        categoryId: category?.id ?? null,
        categoryName: category?.name ?? null,
        unit: input.unit,
        costCents: input.costCents,
        priceCents: input.priceCents,
        wholesalePriceCents: input.wholesalePriceCents ?? null,
        wholesaleMinQty: input.wholesaleMinQty ?? null,
        taxIvaBasisPoints: input.taxIvaBasisPoints,
        taxIepsBasisPoints: input.taxIepsBasisPoints,
        taxIepsFixedCentsPerUnit: input.taxIepsFixedCentsPerUnit,
        satProductKey: input.satProductKey,
        satUnitKey: input.satUnitKey,
        minStock: input.minStock,
        trackInventory: input.trackInventory,
        updatedAt: now,
        syncStatus: 'PENDING',
      };

      await repositories.products.update(updated);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'PRODUCT_UPDATE',
        entityType: 'PRODUCT',
        entityId: updated.id,
        detailsJson: JSON.stringify({
          name: updated.name,
          priceCents: updated.priceCents,
          costCents: updated.costCents,
          active: updated.active,
        }),
        createdAt: now,
      });

      return updated;
    });
  }
}
