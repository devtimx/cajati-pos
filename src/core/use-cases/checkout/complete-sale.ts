import { calculateCart, type CartLineInput } from '../../domain/cart';
import type { AuditLogEntry, InventoryMovement, Product, Sale, SaleLine, SalePayment } from '../../domain/entities';
import { AppError } from '../../domain/errors';
import type { EventBus } from '../../ports/events';
import type { CheckoutRepositories, CheckoutUnitOfWork } from '../../ports/repositories';
import type { Clock, IdGenerator } from '../../ports/system';
import type { AuthorizeSupervisor } from '../security/authorize-supervisor';
import {
  checkoutRequestSchema,
  type CheckoutRequest,
  type CheckoutRequestParsed,
} from '../../validators/checkout';

export interface CompleteSaleDependencies {
  unitOfWork: CheckoutUnitOfWork;
  clock: Clock;
  idGenerator: IdGenerator;
  eventBus: EventBus;
  authorizeSupervisor: AuthorizeSupervisor;
}

export interface CompleteSaleResult {
  sale: Sale;
  replayed: boolean;
}

interface PreparedCheckout {
  input: CheckoutRequestParsed;
  products: Map<string, Product>;
  cart: ReturnType<typeof calculateCart>;
  cashTenderedCents: number;
  changeCents: number;
  creditCents: number;
}

export class CompleteSale {
  constructor(private readonly dependencies: CompleteSaleDependencies) {}

  async execute(rawRequest: CheckoutRequest): Promise<CompleteSaleResult> {
    const input = checkoutRequestSchema.parse(rawRequest);
    const authorizerUserId = await this.authorizeDiscount(input);

    const result = await this.dependencies.unitOfWork.run(async (repositories) => {
      const existing = await repositories.sales.findByIdempotencyKey(input.idempotencyKey);
      if (existing) {
        return { sale: existing, replayed: true, lowStockProducts: [] };
      }

      await this.assertAuthorizedShift(repositories, input);

      const prepared = await this.prepareCheckout(repositories, input);
      const saleId = this.dependencies.idGenerator.newId();
      const folio = await repositories.sales.nextFolio();
      const createdAt = this.dependencies.clock.now();
      const sale = this.buildSale(saleId, folio, createdAt, prepared);

      await repositories.sales.save(sale);

      if (authorizerUserId) {
        const audit: AuditLogEntry = {
          id: this.dependencies.idGenerator.newId(),
          userId: input.userId,
          authorizerUserId,
          action: 'SALE_DISCOUNT_AUTHORIZED',
          entityType: 'SALE',
          entityId: sale.id,
          detailsJson: JSON.stringify({
            discountCents: sale.discountCents,
            manualDiscountCents: prepared.cart.manualDiscountCents,
            globalDiscountCents: prepared.cart.globalDiscountCents,
          }),
          createdAt,
        };
        await repositories.auditLogs.append(audit);
      }

      const movements = this.buildInventoryMovements(sale, prepared, createdAt);
      if (movements.length > 0) {
        await repositories.inventory.applyMovements(movements);
      }

      if (prepared.creditCents > 0 && input.customerId) {
        await repositories.customers.addDebt(input.customerId, prepared.creditCents);
      }

      return {
        sale,
        replayed: false,
        lowStockProducts: this.findLowStockProducts(prepared),
      };
    });

    if (!result.replayed) {
      this.dependencies.eventBus.publish({
        type: 'sale.completed',
        occurredAt: this.dependencies.clock.now(),
        payload: {
          sale: result.sale,
          lowStockProducts: result.lowStockProducts,
        },
      });
    }

    return { sale: result.sale, replayed: result.replayed };
  }

  /**
   * Manual and ticket-level discounts always require an active supervisor/admin
   * PIN. The authorization runs in its own transaction so failed attempts
   * persist even if the sale is later rejected.
   */
  private async authorizeDiscount(input: CheckoutRequestParsed): Promise<string | null> {
    const manualDiscountCents = input.lines.reduce((total, line) => total + line.discountCents, 0);
    const discountCents = manualDiscountCents + input.globalDiscountCents;
    if (discountCents === 0) {
      return null;
    }
    if (!input.authorizerUserId || !input.authorizerPin) {
      throw new AppError(
        'PERMISSION_DENIED',
        'Los descuentos requieren autorización de un supervisor o administrador.',
        { discountCents },
      );
    }

    const authorization = await this.dependencies.authorizeSupervisor.execute({
      authorizerUserId: input.authorizerUserId,
      pin: input.authorizerPin,
    });
    return authorization.user.id;
  }

  private async assertAuthorizedShift(
    repositories: CheckoutRepositories,
    input: CheckoutRequestParsed,
  ): Promise<void> {
    const [shift, user] = await Promise.all([
      repositories.shifts.findById(input.shiftId),
      repositories.users.findById(input.userId),
    ]);

    if (!shift) {
      throw new AppError('SHIFT_NOT_FOUND', 'No se encontró el turno de caja.', {
        shiftId: input.shiftId,
      });
    }
    if (shift.status !== 'OPEN') {
      throw new AppError('SHIFT_NOT_OPEN', 'El turno de caja ya está cerrado.', {
        shiftId: input.shiftId,
      });
    }
    if (shift.userId !== input.userId) {
      throw new AppError('SHIFT_USER_MISMATCH', 'El turno no pertenece al usuario activo.', {
        shiftId: input.shiftId,
        userId: input.userId,
      });
    }
    if (!user) {
      throw new AppError('USER_NOT_FOUND', 'No se encontró el usuario.', { userId: input.userId });
    }
    if (!user.active) {
      throw new AppError('USER_INACTIVE', 'El usuario está desactivado.', { userId: input.userId });
    }
  }

  private async prepareCheckout(
    repositories: CheckoutRepositories,
    input: CheckoutRequestParsed,
  ): Promise<PreparedCheckout> {
    const productIds = [...new Set(input.lines.map((line) => line.productId))];
    const products = await repositories.products.findByIds(productIds);
    // Snapshot product state before the inventory projection is mutated so
    // post-sale low-stock notifications use the pre-sale stock level.
    const productsById = new Map(products.map((product) => [product.id, { ...product }]));

    if (productsById.size !== productIds.length) {
      const missingProductId = productIds.find((id) => !productsById.has(id));
      throw new AppError('PRODUCT_NOT_FOUND', 'Uno de los productos ya no existe.', {
        productId: missingProductId,
      });
    }

    const cartLines: CartLineInput[] = input.lines.map((line) => {
      const product = productsById.get(line.productId);
      if (!product) {
        throw new AppError('PRODUCT_NOT_FOUND', 'Uno de los productos ya no existe.', {
          productId: line.productId,
        });
      }
      if (!product.active) {
        throw new AppError('PRODUCT_INACTIVE', `El producto "${product.name}" está desactivado.`, {
          productId: product.id,
        });
      }
      if (product.trackInventory && line.quantity > product.stock + 0.000_001) {
        throw new AppError(
          'INSUFFICIENT_STOCK',
          `Stock insuficiente de "${product.name}". Disponible: ${product.stock}.`,
          {
            productId: product.id,
            requested: line.quantity,
            available: product.stock,
          },
        );
      }

      return {
        productId: product.id,
        productName: product.name,
        quantity: line.quantity,
        unitPriceCents: product.priceCents,
        unitCostCents: product.costCents,
        discountCents: line.discountCents,
        tax: {
          ivaBasisPoints: product.taxIvaBasisPoints,
          iepsBasisPoints: product.taxIepsBasisPoints,
          iepsFixedCentsPerUnit: product.taxIepsFixedCentsPerUnit,
          pricesIncludeTax: product.pricesIncludeTax,
        },
      };
    });

    const cart = calculateCart(cartLines, { globalDiscountCents: input.globalDiscountCents });
    const paymentsTotal = input.payments.reduce((total, payment) => total + payment.amountCents, 0);
    if (paymentsTotal !== cart.totalCents) {
      throw new AppError(
        'PAYMENT_AMOUNT_MISMATCH',
        'La suma de los pagos no coincide con el total del ticket.',
        {
          expected: cart.totalCents,
          received: paymentsTotal,
        },
      );
    }

    const cashPayments = input.payments
      .filter((payment) => payment.method === 'CASH')
      .reduce((total, payment) => total + payment.amountCents, 0);
    const cashTenderedCents = input.cashTenderedCents ?? cashPayments;

    if (cashPayments === 0 && cashTenderedCents !== 0) {
      throw new AppError('CASH_TENDER_INVALID', 'No hay un pago en efectivo que recibir.');
    }
    if (cashTenderedCents < cashPayments) {
      throw new AppError(
        'CASH_TENDER_INVALID',
        'El efectivo recibido no cubre la parte en efectivo del pago.',
        { cashTenderedCents, cashPayments },
      );
    }

    const creditCents = input.payments
      .filter((payment) => payment.method === 'CREDIT')
      .reduce((total, payment) => total + payment.amountCents, 0);

    if (creditCents > 0) {
      if (!input.customerId) {
        throw new AppError(
          'CREDIT_REQUIRES_CUSTOMER',
          'Para vender a crédito es necesario seleccionar un cliente.',
        );
      }
      const customer = await repositories.customers.findById(input.customerId);
      if (!customer) {
        throw new AppError('CUSTOMER_NOT_FOUND', 'No se encontró el cliente seleccionado.', {
          customerId: input.customerId,
        });
      }
      if (!customer.active) {
        throw new AppError('CUSTOMER_INACTIVE', 'El cliente está dado de baja.', {
          customerId: customer.id,
        });
      }
      if (customer.currentDebtCents + creditCents > customer.creditLimitCents) {
        throw new AppError(
          'CREDIT_LIMIT_EXCEEDED',
          `El cliente "${customer.name}" no tiene crédito suficiente.`,
          {
            customerId: customer.id,
            creditLimitCents: customer.creditLimitCents,
            currentDebtCents: customer.currentDebtCents,
            requestedCreditCents: creditCents,
          },
        );
      }
    }

    return {
      input,
      products: productsById,
      cart,
      cashTenderedCents,
      changeCents: cashTenderedCents - cashPayments,
      creditCents,
    };
  }

  private buildSale(
    saleId: string,
    folio: number,
    createdAt: Date,
    prepared: PreparedCheckout,
  ): Sale {
    const { input, cart } = prepared;
    const lines: SaleLine[] = cart.lines.map((line) => ({
      id: this.dependencies.idGenerator.newId(),
      saleId,
      productId: line.productId,
      productNameSnapshot: line.productName,
      unit: prepared.products.get(line.productId)?.unit ?? 'PIECE',
      quantity: line.quantity,
      unitPriceCents: line.unitPriceCents,
      unitCostCents: line.unitCostCents,
      discountCents: line.discountCents,
      subtotalCents: line.baseCents,
      taxIvaCents: line.ivaCents,
      taxIepsCents: line.iepsCents,
      totalCents: line.totalCents,
    }));

    const payments: SalePayment[] = input.payments.map((payment) => ({
      id: this.dependencies.idGenerator.newId(),
      saleId,
      method: payment.method,
      amountCents: payment.amountCents,
      reference: payment.reference ?? null,
    }));

    return {
      id: saleId,
      folio,
      idempotencyKey: input.idempotencyKey,
      shiftId: input.shiftId,
      userId: input.userId,
      customerId: input.customerId ?? null,
      subtotalCents: cart.subtotalCents,
      taxIvaCents: cart.taxIvaCents,
      taxIepsCents: cart.taxIepsCents,
      discountCents: cart.discountCents,
      totalCents: cart.totalCents,
      cashTenderedCents: prepared.cashTenderedCents,
      changeCents: prepared.changeCents,
      notes: input.notes ?? null,
      status: 'COMPLETED',
      cancelledAt: null,
      cancelledByUserId: null,
      cancellationReason: null,
      cancelledInShiftId: null,
      createdAt,
      lines,
      payments,
    };
  }

  private buildInventoryMovements(
    sale: Sale,
    prepared: PreparedCheckout,
    createdAt: Date,
  ): InventoryMovement[] {
    return prepared.cart.lines.flatMap((line) => {
      const product = prepared.products.get(line.productId);
      if (!product?.trackInventory) {
        return [];
      }

      return [
        {
          id: this.dependencies.idGenerator.newId(),
          productId: product.id,
          type: 'OUT_SALE' as const,
          quantity: line.quantity,
          unitCostCents: product.costCents,
          referenceType: 'SALE',
          referenceId: sale.id,
          notes: null,
          createdAt,
          syncStatus: 'PENDING' as const,
        },
      ];
    });
  }

  private findLowStockProducts(
    prepared: PreparedCheckout,
  ): Array<Pick<Product, 'id' | 'name' | 'stock' | 'minStock'>> {
    const soldByProduct = new Map<string, number>();
    for (const line of prepared.cart.lines) {
      soldByProduct.set(
        line.productId,
        (soldByProduct.get(line.productId) ?? 0) + line.quantity,
      );
    }

    return [...soldByProduct.entries()].flatMap(([productId, soldQuantity]) => {
      const product = prepared.products.get(productId);
      if (!product?.trackInventory) {
        return [];
      }
      const projectedStock = product.stock - soldQuantity;
      if (projectedStock > product.minStock) {
        return [];
      }
      return [
        {
          id: product.id,
          name: product.name,
          stock: projectedStock,
          minStock: product.minStock,
        },
      ];
    });
  }
}
