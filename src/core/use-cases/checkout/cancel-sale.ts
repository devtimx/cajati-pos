import type { CashMovement, InventoryMovement, Sale } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import { calculateExpectedCash } from '../../domain/shift';
import type { EventBus } from '../../ports/events';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { cancelSaleSchema, type CancelSaleRequest } from '../../validators/checkout';
import type { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { loadOwnedShift } from '../shifts/shift-access';

export interface CancelSaleDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
  eventBus: EventBus;
  authorizeSupervisor: AuthorizeSupervisor;
}

/**
 * Cancels/storno of a completed sale.
 *
 * The operator must have an open shift of their own, but the sale may belong
 * to that shift or to a closed/foreign shift:
 * - Same shift: the sale is marked `CANCELLED`, which removes it from the
 *   shift's completed sales, so the `SALE_CANCEL` movement is informational.
 * - Cross-shift: the sale remains attached to its original shift; refunding
 *   cash is a real outflow from the current drawer recorded as `SALE_REFUND`
 *   (subtracted by `calculateExpectedCash`) and `cancelledInShiftId` records
 *   the shift that processed it.
 *
 * In both cases tracked inventory is returned through the Kardex, customer
 * credit debt is reduced (never below zero), the cash refund is validated
 * against the drawer before any write, and sales with partial returns cannot
 * be cancelled (they are refunded through `ReturnSale` instead).
 */
export class CancelSale {
  constructor(private readonly dependencies: CancelSaleDependencies) {}

  async execute(rawRequest: CancelSaleRequest): Promise<Sale> {
    const input = cancelSaleSchema.parse(rawRequest);

    // Authorization runs in its own transaction so failed PIN attempts persist
    // even when the cancellation is later rejected.
    const authorization = await this.dependencies.authorizeSupervisor.execute({
      authorizerUserId: input.authorizerUserId,
      pin: input.authorizerPin,
    });
    const authorizerUserId = authorization.user.id;

    const cancelled = await this.dependencies.unitOfWork.run(async (repositories) => {
      const { shift } = await loadOwnedShift(repositories, input.shiftId, input.userId, {
        requireOpen: true,
      });

      const sale = await repositories.sales.findById(input.saleId);
      if (!sale) {
        throw new AppError('SALE_NOT_FOUND', 'No se encontró la venta.', {
          saleId: input.saleId,
        });
      }
      if (sale.status !== 'COMPLETED') {
        throw new AppError('SALE_NOT_CANCELLABLE', 'La venta ya fue cancelada.', {
          saleId: sale.id,
          status: sale.status,
        });
      }
      const existingReturns = await repositories.saleReturns.listBySaleId(sale.id);
      if (existingReturns.length > 0) {
        throw new AppError(
          'SALE_NOT_CANCELLABLE',
          'La venta tiene devoluciones parciales; registra el resto como devolución en lugar de cancelarla.',
          { saleId: sale.id, returns: existingReturns.length },
        );
      }

      const isCrossShift = sale.shiftId !== shift.id;
      // Change was already handed out at sale time; only the tendered payment
      // amount was kept, so that is what a cancellation refunds.
      const cashRefundCents = sale.payments
        .filter((payment) => payment.method === 'CASH')
        .reduce((total, payment) => total + payment.amountCents, 0);

      const [sales, movements] = await Promise.all([
        repositories.sales.listByShiftId(shift.id),
        repositories.cashMovements.listByShiftId(shift.id),
      ]);
      const availableCash = calculateExpectedCash(shift, sales, movements);
      if (cashRefundCents > availableCash) {
        throw new AppError(
          'INSUFFICIENT_CASH',
          'El efectivo en caja no alcanza para reembolsar la venta.',
          {
            shiftId: shift.id,
            availableCashCents: availableCash,
            requiredCashCents: cashRefundCents,
          },
        );
      }

      const creditCents = sale.payments
        .filter((payment) => payment.method === 'CREDIT')
        .reduce((total, payment) => total + payment.amountCents, 0);

      const now = this.dependencies.clock.now();
      const productIds = [...new Set(sale.lines.map((line) => line.productId))];
      const products = await repositories.products.findByIds(productIds);
      const productsById = new Map(products.map((product) => [product.id, product]));

      const returnMovements: InventoryMovement[] = sale.lines.flatMap((line) => {
        const product = productsById.get(line.productId);
        if (!product?.trackInventory) {
          return [];
        }
        return [
          {
            id: this.dependencies.idGenerator.newId(),
            productId: line.productId,
            type: 'RETURN' as const,
            quantity: line.quantity,
            unitCostCents: line.unitCostCents,
            referenceType: 'SALE',
            referenceId: sale.id,
            notes: `Cancelación folio ${sale.folio}`,
            createdAt: now,
            syncStatus: 'PENDING' as const,
          },
        ];
      });
      if (returnMovements.length > 0) {
        await repositories.inventory.applyMovements(returnMovements);
      }

      if (creditCents > 0 && sale.customerId) {
        await repositories.customers.reduceDebt(sale.customerId, creditCents);
      }

      const cancelledInShiftId = isCrossShift ? shift.id : null;
      const cashMovement: CashMovement = {
        id: this.dependencies.idGenerator.newId(),
        shiftId: shift.id,
        userId: input.userId,
        type: isCrossShift ? 'SALE_REFUND' : 'SALE_CANCEL',
        amountCents: cashRefundCents,
        referenceType: 'SALE',
        referenceId: sale.id,
        notes: `Folio ${sale.folio}: ${input.reason}`,
        createdAt: now,
        syncStatus: 'PENDING',
      };
      await repositories.cashMovements.append(cashMovement);

      const cancelledSale: Sale = {
        ...sale,
        status: 'CANCELLED',
        cancelledAt: now,
        cancelledByUserId: input.userId,
        cancellationReason: input.reason,
        cancelledInShiftId,
      };
      await repositories.sales.update(cancelledSale);

      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: input.userId,
        authorizerUserId,
        action: 'SALE_CANCELLED',
        entityType: 'SALE',
        entityId: sale.id,
        detailsJson: JSON.stringify({
          folio: sale.folio,
          reason: input.reason,
          totalCents: sale.totalCents,
          refundedCashCents: cashRefundCents,
          creditReversedCents: creditCents,
          stockReturns: returnMovements.length,
          sourceShiftId: sale.shiftId,
          cancelledInShiftId,
          cashMovementType: cashMovement.type,
          cashMovementId: cashMovement.id,
          availableCashCents: availableCash,
        }),
        createdAt: now,
      });

      return cancelledSale;
    });

    this.dependencies.eventBus.publish({
      type: 'sale.cancelled',
      occurredAt: this.dependencies.clock.now(),
      payload: { sale: cancelled },
    });

    return cancelled;
  }
}
