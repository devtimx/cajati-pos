import type {
  CashMovement,
  InventoryMovement,
  SaleReturn,
  SaleReturnItem,
  SaleReturnPayment,
} from '../../domain/entities';
import { AppError } from '../../domain/errors';
import {
  allocateReturnPayments,
  computeSaleReturnLines,
  isSaleFullyReturned,
} from '../../domain/returns';
import { calculateExpectedCash } from '../../domain/shift';
import type { EventBus } from '../../ports/events';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import { returnSaleSchema, type ReturnSaleRequest } from '../../validators/checkout';
import type { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { loadOwnedShift } from '../shifts/shift-access';

export interface ReturnSaleDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
  eventBus: EventBus;
  authorizeSupervisor: AuthorizeSupervisor;
}

export interface ReturnSaleResult {
  saleReturn: SaleReturn;
}

/**
 * Partial return of a completed sale: selected quantities are prorated in
 * integer centavos by cumulative quantity, inventory is returned through the
 * Kardex, credit debt is reduced and refunds are paid back proportionally
 * through the original payment methods. Cash refunds are real outflows
 * recorded as `SALE_REFUND` so the shift's expected cash stays reconciled.
 */
export class ReturnSale {
  constructor(private readonly dependencies: ReturnSaleDependencies) {}

  async execute(rawRequest: ReturnSaleRequest): Promise<ReturnSaleResult> {
    const input = returnSaleSchema.parse(rawRequest);

    const authorization = await this.dependencies.authorizeSupervisor.execute({
      authorizerUserId: input.authorizerUserId,
      pin: input.authorizerPin,
    });
    const authorizerUserId = authorization.user.id;

    const result = await this.dependencies.unitOfWork.run(async (repositories) => {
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
        throw new AppError(
          'SALE_NOT_CANCELLABLE',
          'Solo se pueden devolver productos de ventas completadas.',
          { saleId: sale.id, status: sale.status },
        );
      }

      const existingReturns = await repositories.saleReturns.listBySaleId(sale.id);
      if (isSaleFullyReturned(sale, existingReturns)) {
        throw new AppError('SALE_FULLY_RETURNED', 'La venta ya fue devuelta por completo.', {
          saleId: sale.id,
        });
      }

      const itemDrafts = computeSaleReturnLines(sale, existingReturns, input.lines);
      const returnSubtotalCents = itemDrafts.reduce((total, item) => total + item.subtotalCents, 0);
      const returnTaxIvaCents = itemDrafts.reduce((total, item) => total + item.taxIvaCents, 0);
      const returnTaxIepsCents = itemDrafts.reduce((total, item) => total + item.taxIepsCents, 0);
      const returnDiscountCents = itemDrafts.reduce((total, item) => total + item.discountCents, 0);
      const returnTotalCents = itemDrafts.reduce((total, item) => total + item.totalCents, 0);

      const paymentDrafts = allocateReturnPayments(sale, returnTotalCents);
      const cashRefundCents =
        paymentDrafts.find((payment) => payment.method === 'CASH')?.amountCents ?? 0;
      const creditReversedCents =
        paymentDrafts.find((payment) => payment.method === 'CREDIT')?.amountCents ?? 0;

      const [sales, movements] = await Promise.all([
        repositories.sales.listByShiftId(shift.id),
        repositories.cashMovements.listByShiftId(shift.id),
      ]);
      const availableCash = calculateExpectedCash(shift, sales, movements);
      if (cashRefundCents > availableCash) {
        throw new AppError(
          'INSUFFICIENT_CASH',
          'El efectivo en caja no alcanza para reembolsar la devolución.',
          {
            shiftId: shift.id,
            availableCashCents: availableCash,
            requiredCashCents: cashRefundCents,
          },
        );
      }

      const now = this.dependencies.clock.now();
      const returnId = this.dependencies.idGenerator.newId();
      const items: SaleReturnItem[] = itemDrafts.map((draft) => ({
        id: this.dependencies.idGenerator.newId(),
        returnId,
        saleLineId: draft.saleLine.id,
        productId: draft.saleLine.productId,
        productNameSnapshot: draft.saleLine.productNameSnapshot,
        unit: draft.saleLine.unit,
        quantity: draft.quantity,
        unitPriceCents: draft.saleLine.unitPriceCents,
        unitCostCents: draft.saleLine.unitCostCents,
        discountCents: draft.discountCents,
        subtotalCents: draft.subtotalCents,
        taxIvaCents: draft.taxIvaCents,
        taxIepsCents: draft.taxIepsCents,
        totalCents: draft.totalCents,
      }));
      const payments: SaleReturnPayment[] = paymentDrafts.map((payment) => ({
        id: this.dependencies.idGenerator.newId(),
        returnId,
        method: payment.method,
        amountCents: payment.amountCents,
        reference: null,
      }));
      const saleReturn: SaleReturn = {
        id: returnId,
        saleId: sale.id,
        shiftId: shift.id,
        userId: input.userId,
        reason: input.reason,
        subtotalCents: returnSubtotalCents,
        taxIvaCents: returnTaxIvaCents,
        taxIepsCents: returnTaxIepsCents,
        discountCents: returnDiscountCents,
        totalCents: returnTotalCents,
        createdAt: now,
        items,
        payments,
        syncStatus: 'PENDING',
      };

      const productIds = [...new Set(items.map((item) => item.productId))];
      const products = await repositories.products.findByIds(productIds);
      const productsById = new Map(products.map((product) => [product.id, product]));
      const returnMovements: InventoryMovement[] = items.flatMap((item) => {
        const product = productsById.get(item.productId);
        if (!product?.trackInventory) {
          return [];
        }
        return [
          {
            id: this.dependencies.idGenerator.newId(),
            productId: item.productId,
            type: 'RETURN' as const,
            quantity: item.quantity,
            unitCostCents: item.unitCostCents,
            referenceType: 'SALE_RETURN',
            referenceId: saleReturn.id,
            notes: `Devolución folio ${sale.folio}`,
            createdAt: now,
            syncStatus: 'PENDING' as const,
          },
        ];
      });
      if (returnMovements.length > 0) {
        await repositories.inventory.applyMovements(returnMovements);
      }

      if (creditReversedCents > 0 && sale.customerId) {
        await repositories.customers.reduceDebt(sale.customerId, creditReversedCents);
      }

      let cashMovement: CashMovement | null = null;
      if (cashRefundCents > 0) {
        cashMovement = {
          id: this.dependencies.idGenerator.newId(),
          shiftId: shift.id,
          userId: input.userId,
          type: 'SALE_REFUND',
          amountCents: cashRefundCents,
          referenceType: 'SALE_RETURN',
          referenceId: saleReturn.id,
          notes: `Devolución folio ${sale.folio}: ${input.reason}`,
          createdAt: now,
          syncStatus: 'PENDING',
        };
        await repositories.cashMovements.append(cashMovement);
      }

      await repositories.saleReturns.save(saleReturn);

      await repositories.auditLogs.append({
        id: this.dependencies.idGenerator.newId(),
        userId: input.userId,
        authorizerUserId,
        action: 'SALE_RETURNED',
        entityType: 'SALE',
        entityId: sale.id,
        detailsJson: JSON.stringify({
          returnId: saleReturn.id,
          shiftId: shift.id,
          folio: sale.folio,
          reason: input.reason,
          totalCents: saleReturn.totalCents,
          refundedCashCents: cashRefundCents,
          creditReversedCents,
          stockReturns: returnMovements.length,
          payments: payments.map((payment) => ({
            method: payment.method,
            amountCents: payment.amountCents,
          })),
          cashMovementId: cashMovement?.id ?? null,
          availableCashCents: availableCash,
        }),
        createdAt: now,
      });

      return { saleReturn, sale };
    });

    this.dependencies.eventBus.publish({
      type: 'sale.returned',
      occurredAt: this.dependencies.clock.now(),
      payload: { sale: result.sale, saleReturn: result.saleReturn },
    });

    return { saleReturn: result.saleReturn };
  }
}
