import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { WebCryptoPinHasher } from '../../../infrastructure/security/webcrypto-pin-hasher';
import { calculateExpectedCash, summarizeShift } from '../../domain/shift';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { CheckoutRequest, ReturnSaleRequest } from '../../validators/checkout';
import { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { CompleteSale } from './complete-sale';
import { LookupSale } from './lookup-sale';
import { ReturnSale } from './return-sale';

const FIXED_DATE = new Date('2026-12-14T12:00:00.000Z');
const SHIFT_ID = 'shift-ana-001';
const USER_ID = 'user-ana';
const PRODUCT_ID = 'prod-refresco-cola-600';

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

function buildSaleRequest(overrides: Partial<CheckoutRequest> = {}): CheckoutRequest {
  return {
    idempotencyKey: `return-test-sale-${Math.random().toString(36).slice(2)}`,
    shiftId: SHIFT_ID,
    userId: USER_ID,
    lines: [{ productId: PRODUCT_ID, quantity: 2, discountCents: 0 }],
    payments: [{ method: 'CASH', amountCents: 3_800 }],
    cashTenderedCents: 4_000,
    ...overrides,
  };
}

function buildReturnRequest(
  saleId: string,
  saleLineId: string,
  overrides: Partial<ReturnSaleRequest> = {},
): ReturnSaleRequest {
  return {
    saleId,
    shiftId: SHIFT_ID,
    userId: USER_ID,
    reason: 'Producto dañado',
    lines: [{ saleLineId, quantity: 1 }],
    authorizerUserId: 'user-sofia',
    authorizerPin: '9999',
    ...overrides,
  };
}

describe('ReturnSale', () => {
  let database: InMemoryDatabase;
  let eventBus: InMemoryEventBus;
  let checkout: CompleteSale;
  let returnSale: ReturnSale;
  let lookupSale: LookupSale;

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
    eventBus = new InMemoryEventBus();
    const clock = { now: () => FIXED_DATE };
    const idGenerator = sequentialIds();
    const authorizeSupervisor = new AuthorizeSupervisor({
      unitOfWork: database,
      pinHasher: new WebCryptoPinHasher(),
      clock,
      idGenerator,
    });
    checkout = new CompleteSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus,
      authorizeSupervisor,
    });
    returnSale = new ReturnSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus,
      authorizeSupervisor,
    });
    lookupSale = new LookupSale({ unitOfWork: database });
  });

  it('busca ventas por folio solo con turno propio abierto e incluye sus devoluciones', async () => {
    const { sale } = await checkout.execute(buildSaleRequest());
    const { saleReturn } = await returnSale.execute(
      buildReturnRequest(sale.id, sale.lines[0]!.id),
    );

    const found = await lookupSale.execute({ folio: sale.folio, shiftId: SHIFT_ID, userId: USER_ID });
    expect(found.sale.id).toBe(sale.id);
    expect(found.returns.map((entry) => entry.id)).toEqual([saleReturn.id]);

    await expect(
      lookupSale.execute({ folio: 999, shiftId: SHIFT_ID, userId: USER_ID }),
    ).rejects.toMatchObject({ code: 'SALE_NOT_FOUND' });
    await expect(
      lookupSale.execute({ folio: sale.folio, shiftId: SHIFT_ID, userId: 'user-admin' }),
    ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });
    database.state.shifts[0]!.status = 'CLOSED';
    await expect(
      lookupSale.execute({ folio: sale.folio, shiftId: SHIFT_ID, userId: USER_ID }),
    ).rejects.toMatchObject({ code: 'SHIFT_NOT_OPEN' });
  });

  it('registra una devolución parcial en efectivo con Kardex, caja, auditoría y evento', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.returned', listener);
    const { sale } = await checkout.execute(buildSaleRequest());
    const line = sale.lines[0]!;
    expect(
      await database.repositories.products.findById(PRODUCT_ID),
    ).toMatchObject({ stock: 46 });

    const { saleReturn } = await returnSale.execute(buildReturnRequest(sale.id, line.id));

    expect(saleReturn).toMatchObject({
      saleId: sale.id,
      shiftId: SHIFT_ID,
      userId: USER_ID,
      reason: 'Producto dañado',
      subtotalCents: 1_516,
      taxIvaCents: 262,
      taxIepsCents: 122,
      discountCents: 0,
      totalCents: 1_900,
      syncStatus: 'PENDING',
    });
    expect(saleReturn.items).toHaveLength(1);
    expect(saleReturn.items[0]).toMatchObject({
      saleLineId: line.id,
      productId: PRODUCT_ID,
      productNameSnapshot: 'Refresco de cola 600 ml',
      unit: 'PIECE',
      quantity: 1,
      unitPriceCents: 1_900,
      unitCostCents: 1_150,
      discountCents: 0,
      subtotalCents: 1_516,
      taxIvaCents: 262,
      taxIepsCents: 122,
      totalCents: 1_900,
    });
    expect(
      saleReturn.payments.map((payment) => ({
        method: payment.method,
        amountCents: payment.amountCents,
        reference: payment.reference,
      })),
    ).toEqual([{ method: 'CASH', amountCents: 1_900, reference: null }]);

    expect(
      await database.repositories.products.findById(PRODUCT_ID),
    ).toMatchObject({ stock: 47 });
    const returnMovement = database.state.inventoryMovements.find(
      (movement) => movement.type === 'RETURN',
    );
    expect(returnMovement).toMatchObject({
      productId: PRODUCT_ID,
      quantity: 1,
      unitCostCents: 1_150,
      referenceType: 'SALE_RETURN',
      referenceId: saleReturn.id,
      notes: 'Devolución folio 1',
      syncStatus: 'PENDING',
    });

    const cashMovement = database.state.cashMovements.find(
      (movement) => movement.type === 'SALE_REFUND',
    );
    expect(cashMovement).toMatchObject({
      shiftId: SHIFT_ID,
      userId: USER_ID,
      amountCents: 1_900,
      referenceType: 'SALE_RETURN',
      referenceId: saleReturn.id,
      notes: 'Devolución folio 1: Producto dañado',
      syncStatus: 'PENDING',
    });

    const storedSale = await database.repositories.sales.findById(sale.id);
    expect(storedSale?.status).toBe('COMPLETED');
    const returns = await database.repositories.saleReturns.listBySaleId(sale.id);
    expect(returns).toHaveLength(1);
    expect(returns[0]?.id).toBe(saleReturn.id);

    const audit = database.state.auditLogs.find((entry) => entry.action === 'SALE_RETURNED');
    expect(audit).toMatchObject({
      userId: USER_ID,
      authorizerUserId: 'user-sofia',
      entityType: 'SALE',
      entityId: sale.id,
    });
    expect(JSON.parse(audit?.detailsJson ?? '{}')).toMatchObject({
      returnId: saleReturn.id,
      shiftId: SHIFT_ID,
      folio: 1,
      reason: 'Producto dañado',
      totalCents: 1_900,
      refundedCashCents: 1_900,
      creditReversedCents: 0,
      stockReturns: 1,
      cashMovementId: cashMovement?.id,
      availableCashCents: 53_800,
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0].type).toBe('sale.returned');
    expect(listener.mock.calls[0]?.[0].payload.sale.id).toBe(sale.id);
    expect(listener.mock.calls[0]?.[0].payload.saleReturn.id).toBe(saleReturn.id);

    const shift = database.state.shifts[0]!;
    const sales = await database.repositories.sales.listByShiftId(SHIFT_ID);
    const movements = await database.repositories.cashMovements.listByShiftId(SHIFT_ID);
    expect(calculateExpectedCash(shift, sales, movements)).toBe(51_900);
    const summary = summarizeShift(shift, sales, movements, FIXED_DATE, returns);
    expect(summary.salesCount).toBe(1);
    expect(summary.grossSalesCents).toBe(1_900);
    expect(summary.returnsCents).toBe(1_900);
    expect(summary.refundCashCents).toBe(1_900);
    expect(summary.expectedCashCents).toBe(51_900);
  });

  it('acumula devoluciones sucesivas sin desviar centavos y bloquea al devolver todo', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.returned', listener);
    const { sale } = await checkout.execute(buildSaleRequest());
    const line = sale.lines[0]!;

    const first = await returnSale.execute(buildReturnRequest(sale.id, line.id));
    const second = await returnSale.execute(buildReturnRequest(sale.id, line.id));

    expect(first.saleReturn.totalCents).toBe(1_900);
    expect(second.saleReturn.totalCents).toBe(1_900);
    expect(second.saleReturn).toMatchObject({
      subtotalCents: 1_517,
      taxIvaCents: 262,
      taxIepsCents: 121,
    });
    const returns = await database.repositories.saleReturns.listBySaleId(sale.id);
    expect(returns.map((saleReturn) => saleReturn.totalCents)).toEqual([1_900, 1_900]);
    expect(returns.reduce((total, saleReturn) => total + saleReturn.subtotalCents, 0)).toBe(3_033);
    expect(returns.reduce((total, saleReturn) => total + saleReturn.taxIvaCents, 0)).toBe(524);
    expect(returns.reduce((total, saleReturn) => total + saleReturn.taxIepsCents, 0)).toBe(243);
    expect(listener).toHaveBeenCalledTimes(2);

    expect(
      await database.repositories.products.findById(PRODUCT_ID),
    ).toMatchObject({ stock: 48 });
    const shift = database.state.shifts[0]!;
    const sales = await database.repositories.sales.listByShiftId(SHIFT_ID);
    const movements = await database.repositories.cashMovements.listByShiftId(SHIFT_ID);
    expect(calculateExpectedCash(shift, sales, movements)).toBe(50_000);
    expect(summarizeShift(shift, sales, movements, FIXED_DATE, returns)).toMatchObject({
      grossSalesCents: 0,
      cashSalesCents: 0,
      returnsCents: 3_800,
      refundCashCents: 3_800,
      taxIvaCents: 0,
      taxIepsCents: 0,
      expectedCashCents: 50_000,
    });

    await expect(returnSale.execute(buildReturnRequest(sale.id, line.id))).rejects.toMatchObject({
      code: 'SALE_FULLY_RETURNED',
    });
    expect(await database.repositories.saleReturns.listBySaleId(sale.id)).toHaveLength(2);
    expect(
      database.state.inventoryMovements.filter((movement) => movement.type === 'RETURN'),
    ).toHaveLength(2);
    expect(
      database.state.cashMovements.filter((movement) => movement.type === 'SALE_REFUND'),
    ).toHaveLength(2);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('reembolsa proporcionalmente los métodos originales y reduce la deuda de crédito', async () => {
    const { sale } = await checkout.execute(
      buildSaleRequest({
        customerId: 'customer-maria',
        payments: [
          { method: 'CASH', amountCents: 1_900 },
          { method: 'CREDIT', amountCents: 1_900 },
        ],
        cashTenderedCents: 1_900,
      }),
    );
    const line = sale.lines[0]!;
    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 1_900 });

    const { saleReturn } = await returnSale.execute(buildReturnRequest(sale.id, line.id));

    expect(
      saleReturn.payments.map((payment) => ({
        method: payment.method,
        amountCents: payment.amountCents,
      })),
    ).toEqual([
      { method: 'CASH', amountCents: 950 },
      { method: 'CREDIT', amountCents: 950 },
    ]);
    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 950 });
    expect(
      database.state.cashMovements.find((movement) => movement.type === 'SALE_REFUND'),
    ).toMatchObject({ amountCents: 950 });
    expect(JSON.parse(
      database.state.auditLogs.find((entry) => entry.action === 'SALE_RETURNED')?.detailsJson ??
        '{}',
    )).toMatchObject({
      refundedCashCents: 950,
      creditReversedCents: 950,
    });

    // The debt floor protects against external payments reducing the balance first.
    database.state.customers[0]!.currentDebtCents = 100;
    await returnSale.execute(buildReturnRequest(sale.id, line.id));
    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 0 });
  });

  it('rechaza venta inexistente o cancelada sin escribir devoluciones', async () => {
    const { sale } = await checkout.execute(buildSaleRequest());
    const line = sale.lines[0]!;

    await expect(
      returnSale.execute(buildReturnRequest('sale-inexistente', line.id)),
    ).rejects.toMatchObject({ code: 'SALE_NOT_FOUND' });

    database.state.sales.find((item) => item.id === sale.id)!.status = 'CANCELLED';
    await expect(returnSale.execute(buildReturnRequest(sale.id, line.id))).rejects.toMatchObject({
      code: 'SALE_NOT_CANCELLABLE',
    });
    expect(database.state.saleReturns).toHaveLength(0);
    expect(
      database.state.inventoryMovements.some((movement) => movement.type === 'RETURN'),
    ).toBe(false);
    expect(
      database.state.auditLogs.some((entry) => entry.action === 'SALE_RETURNED'),
    ).toBe(false);
  });

  it('rechaza cantidades excedidas, líneas repetidas, motivo inválido y autorización no válida', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.returned', listener);
    const { sale } = await checkout.execute(buildSaleRequest());
    const line = sale.lines[0]!;

    await expect(
      returnSale.execute(
        buildReturnRequest(sale.id, line.id, { lines: [{ saleLineId: line.id, quantity: 2.5 }] }),
      ),
    ).rejects.toMatchObject({ code: 'RETURN_QUANTITY_EXCEEDED' });
    await expect(
      returnSale.execute(
        buildReturnRequest(sale.id, line.id, {
          lines: [
            { saleLineId: line.id, quantity: 1 },
            { saleLineId: line.id, quantity: 1 },
          ],
        }),
      ),
    ).rejects.toThrow();
    await expect(
      returnSale.execute(buildReturnRequest(sale.id, line.id, { reason: 'no' })),
    ).rejects.toThrow();
    await expect(
      returnSale.execute(
        buildReturnRequest(sale.id, line.id, {
          authorizerUserId: 'user-ana',
          authorizerPin: '1234',
        }),
      ),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(
      returnSale.execute(buildReturnRequest(sale.id, line.id, { authorizerPin: '0000' })),
    ).rejects.toMatchObject({ code: 'INVALID_PIN' });
    expect(
      (await database.repositories.users.findById('user-sofia'))?.failedPinAttempts,
    ).toBe(1);

    expect(database.state.saleReturns).toHaveLength(0);
    expect(
      await database.repositories.products.findById(PRODUCT_ID),
    ).toMatchObject({ stock: 46 });
    expect(
      database.state.cashMovements.some((movement) => movement.type === 'SALE_REFUND'),
    ).toBe(false);
    expect(
      database.state.auditLogs.some((entry) => entry.action === 'SALE_RETURNED'),
    ).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('rechaza turno ajeno, turno cerrado y efectivo insuficiente sin escribir nada', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.returned', listener);
    const { sale } = await checkout.execute(buildSaleRequest());
    const line = sale.lines[0]!;

    await expect(
      returnSale.execute(
        buildReturnRequest(sale.id, line.id, { shiftId: SHIFT_ID, userId: 'user-admin' }),
      ),
    ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });
    await expect(
      returnSale.execute(buildReturnRequest(sale.id, line.id, { shiftId: 'shift-inexistente' })),
    ).rejects.toMatchObject({ code: 'SHIFT_NOT_FOUND' });

    // Cash available = 3,800 cash sale - 2,000 withdrawal = 1,800 < 1,900 refund.
    database.state.shifts[0]!.openingCashCents = 0;
    database.state.cashMovements.push({
      id: 'withdrawal-test',
      shiftId: SHIFT_ID,
      userId: USER_ID,
      type: 'WITHDRAWAL',
      amountCents: 2_000,
      referenceType: null,
      referenceId: null,
      notes: 'Retiro de prueba',
      createdAt: FIXED_DATE,
      syncStatus: 'PENDING',
    });
    await expect(returnSale.execute(buildReturnRequest(sale.id, line.id))).rejects.toMatchObject({
      code: 'INSUFFICIENT_CASH',
    });

    database.state.shifts[0]!.status = 'CLOSED';
    await expect(returnSale.execute(buildReturnRequest(sale.id, line.id))).rejects.toMatchObject({
      code: 'SHIFT_NOT_OPEN',
    });

    expect(database.state.saleReturns).toHaveLength(0);
    expect(
      await database.repositories.products.findById(PRODUCT_ID),
    ).toMatchObject({ stock: 46 });
    expect(
      database.state.inventoryMovements.some((movement) => movement.type === 'RETURN'),
    ).toBe(false);
    expect(
      database.state.cashMovements.some((movement) => movement.type === 'SALE_REFUND'),
    ).toBe(false);
    expect(
      database.state.auditLogs.some((entry) => entry.action === 'SALE_RETURNED'),
    ).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });

  it('hace rollback completo si falla el guardado de la devolución tras mover stock, caja y deuda', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.returned', listener);
    const { sale } = await checkout.execute(
      buildSaleRequest({
        customerId: 'customer-maria',
        payments: [
          { method: 'CASH', amountCents: 1_900 },
          { method: 'CREDIT', amountCents: 1_900 },
        ],
        cashTenderedCents: 1_900,
      }),
    );
    const line = sale.lines[0]!;
    const failingUnitOfWork: CheckoutUnitOfWork = {
      run: (work) =>
        database.run((repositories) =>
          work({
            ...repositories,
            saleReturns: {
              findById: (id) => repositories.saleReturns.findById(id),
              listBySaleId: (saleId) => repositories.saleReturns.listBySaleId(saleId),
              listByShiftId: (shiftId) => repositories.saleReturns.listByShiftId(shiftId),
              listBetween: (from, to) => repositories.saleReturns.listBetween(from, to),
              save: async () => {
                throw new Error('falló el guardado de la devolución');
              },
            },
          }),
        ),
    };
    const failingReturn = new ReturnSale({
      unitOfWork: failingUnitOfWork,
      clock: { now: () => FIXED_DATE },
      idGenerator: sequentialIds(),
      eventBus,
      authorizeSupervisor: new AuthorizeSupervisor({
        unitOfWork: database,
        pinHasher: new WebCryptoPinHasher(),
        clock: { now: () => FIXED_DATE },
        idGenerator: sequentialIds(),
      }),
    });

    await expect(
      failingReturn.execute(buildReturnRequest(sale.id, line.id)),
    ).rejects.toThrow('falló el guardado de la devolución');

    expect(database.state.saleReturns).toHaveLength(0);
    expect(
      await database.repositories.products.findById(PRODUCT_ID),
    ).toMatchObject({ stock: 46 });
    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 1_900 });
    expect(
      database.state.inventoryMovements.filter((movement) => movement.type === 'RETURN'),
    ).toHaveLength(0);
    expect(
      database.state.cashMovements.some((movement) => movement.type === 'SALE_REFUND'),
    ).toBe(false);
    expect(
      database.state.auditLogs.some((entry) => entry.action === 'SALE_RETURNED'),
    ).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });
});
