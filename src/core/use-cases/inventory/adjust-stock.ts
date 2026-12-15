import type { InventoryMovement, Product } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { assertRole } from '../../domain/authorization';
import { assertAdjustableMovement } from '../../domain/inventory';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import {
  inventoryAdjustmentSchema,
  type InventoryAdjustmentRequest,
} from '../../validators/inventory';

export interface AdjustStockDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
}

export interface AdjustStockResult {
  movement: InventoryMovement;
  product: Product;
}

export class AdjustStock {
  constructor(private readonly dependencies: AdjustStockDependencies) {}

  async execute(rawRequest: InventoryAdjustmentRequest): Promise<AdjustStockResult> {
    const input = inventoryAdjustmentSchema.parse(rawRequest);

    return this.dependencies.unitOfWork.run(async (repositories) => {
      const actor = await repositories.users.findById(input.actorUserId);
      assertRole(actor, ['ADMIN'], {
        action: 'ajustar inventario',
        actorUserId: input.actorUserId,
      });

      const product = await repositories.products.findById(input.productId);
      if (!product) {
        throw new AppError('PRODUCT_NOT_FOUND', 'No se encontró el producto.', {
          productId: input.productId,
        });
      }
      if (!product.active) {
        throw new AppError('PRODUCT_INACTIVE', 'El producto está dado de baja.', {
          productId: product.id,
        });
      }
      if (!product.trackInventory) {
        throw new AppError(
          'INVALID_INVENTORY_MOVEMENT',
          'El producto no controla inventario; activa el control antes de ajustar.',
          { productId: product.id },
        );
      }

      assertAdjustableMovement({
        product,
        type: input.type,
        quantity: input.quantity,
      });

      const now = this.dependencies.clock.now();
      const movement: InventoryMovement = {
        id: this.dependencies.idGenerator.newId(),
        productId: product.id,
        type: input.type,
        quantity: input.quantity,
        unitCostCents: input.unitCostCents ?? product.costCents,
        referenceType: null,
        referenceId: null,
        notes: input.notes ?? null,
        createdAt: now,
        syncStatus: 'PENDING',
      };

      await repositories.inventory.applyMovements([movement]);

      if (input.type === 'IN_PURCHASE' && input.unitCostCents !== undefined) {
        const refreshed = await repositories.products.findById(product.id);
        if (refreshed) {
          await repositories.products.update({
            ...refreshed,
            costCents: input.unitCostCents,
            updatedAt: now,
            syncStatus: 'PENDING',
          });
        }
      }

      const updatedProduct =
        (await repositories.products.findById(product.id)) ?? product;

      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: actor.id,
        authorizerUserId: null,
        action: 'INVENTORY_ADJUSTMENT',
        entityType: 'PRODUCT',
        entityId: product.id,
        detailsJson: JSON.stringify({
          movementId: movement.id,
          type: movement.type,
          quantity: movement.quantity,
          resultingStock: updatedProduct.stock,
          notes: movement.notes,
        }),
        createdAt: now,
      });

      return { movement, product: updatedProduct };
    });
  }
}
