import type { Product } from '../../domain/entities';
import { assertRole } from '../../domain/authorization';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { createProductSchema, type CreateProductRequest } from '../../validators/inventory';
import { assertUniqueProductIdentity, resolveCategory } from './product-helpers';

export interface CreateProductDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export class CreateProduct {
  constructor(private readonly dependencies: CreateProductDependencies) {}

  async execute(rawRequest: CreateProductRequest): Promise<Product> {
    const input = createProductSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'crear productos',
        actorUserId: input.actorUserId,
      });

      const barcode = input.barcode?.trim() || null;
      const sku = input.sku?.trim() || null;
      await assertUniqueProductIdentity(repositories, { barcode, sku });

      const now = this.dependencies.clock.now();
      const category = await resolveCategory(
        repositories,
        input.categoryName,
        this.dependencies.idGenerator,
      );

      const product: Product = {
        id: this.dependencies.idGenerator.newId(),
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
        pricesIncludeTax: true,
        satProductKey: input.satProductKey,
        satUnitKey: input.satUnitKey,
        // Stock only changes through the Kardex, never through product edits.
        stock: 0,
        minStock: input.minStock,
        trackInventory: input.trackInventory,
        active: true,
        updatedAt: now,
        syncStatus: 'PENDING',
      };

      await repositories.products.save(product);
      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'PRODUCT_CREATE',
        entityType: 'PRODUCT',
        entityId: product.id,
        detailsJson: JSON.stringify({
          name: product.name,
          sku: product.sku,
          barcode: product.barcode,
          priceCents: product.priceCents,
        }),
        createdAt: now,
      });

      return product;
    });
  }
}
