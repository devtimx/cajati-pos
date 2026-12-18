import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { WebCryptoPinHasher } from '../../../infrastructure/security/webcrypto-pin-hasher';
import { calculateExpectedCash, summarizeShift } from '../../domain/shift';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import type { CheckoutRequest, CancelSaleRequest } from '../../validators/checkout';
import { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { CompleteSale } from './complete-sale';
import { CancelSale } from './cancel-sale';
import { ListShiftSales } from './list-shift-sales';

const FIXED_DATE = new Date('2026-12-14T12:00:00.000Z');
const SHIFT_ID = 'shift-ana-001';
const USER_ID = 'user-ana';

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

function buildSaleRequest(overrides: Partial<CheckoutRequest> = {}): CheckoutRequest {
  return {
    idempotencyKey: `cancel-test-sale-${Math.random().toString(36).slice(2)}`,
    shiftId: SHIFT_ID,
    userId: USER_ID,
    lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
    payments: [{ method: 'CASH', amountCents: 1_900 }],
    cashTenderedCents: 2_000,
    ...overrides,
  };
}

function buildCancelRequest(saleId: string, overrides: Partial<CancelSaleRequest> = {}): CancelSaleRequest {
  return {
    saleId,
    shiftId: SHIFT_ID,
    userId: USER_ID,
    reason: 'Cobro duplicado',
    authorizerUserId: 'user-sofia',
    authorizerPin: '9999',
    ...overrides,
  };
}

describe('CancelSale', () => {
  let database: InMemoryDatabase;
  let eventBus: InMemoryEventBus;
  let checkout: CompleteSale;
  let cancelSale: CancelSale;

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
    cancelSale = new CancelSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus,
      authorizeSupervisor,
    });
  });

  it('cancela una venta en efectivo, devuelve stock, registra Kardex/caja/auditoría y emite evento', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.cancelled', listener);
    const { sale } = await checkout.execute(buildSaleRequest());
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 47 });

    const cancelled = await cancelSale.execute(buildCancelRequest(sale.id));

    expect(cancelled).toMatchObject({
      id: sale.id,
      status: 'CANCELLED',
      cancelledAt: FIXED_DATE,
      cancelledByUserId: USER_ID,
      cancellationReason: 'Cobro duplicado',
    });
    expect(database.state.sales.find((item) => item.id === sale.id)?.status).toBe('CANCELLED');
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 48 });

    const returnMovement = database.state.inventoryMovements.find(
      (movement) => movement.type === 'RETURN',
    );
    expect(returnMovement).toMatchObject({
      productId: 'prod-refresco-cola-600',
      quantity: 1,
      referenceType: 'SALE',
      referenceId: sale.id,
      syncStatus: 'PENDING',
    });

    const cashMovement = database.state.cashMovements.find(
      (movement) => movement.type === 'SALE_CANCEL',
    );
    expect(cashMovement).toMatchObject({
      shiftId: SHIFT_ID,
      userId: USER_ID,
      amountCents: 1_900,
      referenceType: 'SALE',
      referenceId: sale.id,
      notes: 'Folio 1: Cobro duplicado',
      syncStatus: 'PENDING',
    });

    const audit = database.state.auditLogs.find((entry) => entry.action === 'SALE_CANCELLED');
    expect(audit).toMatchObject({
      userId: USER_ID,
      authorizerUserId: 'user-sofia',
      entityType: 'SALE',
      entityId: sale.id,
    });
    expect(JSON.parse(audit?.detailsJson ?? '{}')).toMatchObject({
      folio: 1,
      reason: 'Cobro duplicado',
      totalCents: 1_900,
      refundedCashCents: 1_900,
      creditReversedCents: 0,
      stockReturns: 1,
      availableCashCents: 51_900,
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0].payload.sale.id).toBe(sale.id);

    const shift = database.state.shifts[0]!;
    const sales = await database.repositories.sales.listByShiftId(SHIFT_ID);
    const movements = await database.repositories.cashMovements.listByShiftId(SHIFT_ID);
    const summary = summarizeShift(shift, sales, movements, FIXED_DATE);
    expect(summary.salesCount).toBe(0);
    expect(summary.cashSalesCents).toBe(0);
    expect(summary.grossSalesCents).toBe(0);
    expect(summary.expectedCashCents).toBe(50_000);
    expect(summary.movements.map((movement) => movement.type)).toContain('SALE_CANCEL');
  });

  it('revierte deuda a crédito sin dejar saldo negativo y registra el reembolso mixto', async () => {
    const { sale } = await checkout.execute(
      buildSaleRequest({
        customerId: 'customer-maria',
        payments: [
          { method: 'CASH', amountCents: 1_000 },
          { method: 'CREDIT', amountCents: 900 },
        ],
        cashTenderedCents: 1_000,
      }),
    );
    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 900 });

    // Simulate external debt adjustments so the reversal must floor at zero.
    database.state.customers[0]!.currentDebtCents = 100;

    await cancelSale.execute(buildCancelRequest(sale.id));

    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 0 });
    expect(
      database.state.cashMovements.find((movement) => movement.type === 'SALE_CANCEL'),
    ).toMatchObject({ amountCents: 1_000 });
    expect(JSON.parse(
      database.state.auditLogs.find((entry) => entry.action === 'SALE_CANCELLED')?.detailsJson ??
        '{}',
    )).toMatchObject({
      refundedCashCents: 1_000,
      creditReversedCents: 900,
    });
    const shift = database.state.shifts[0]!;
    const sales = await database.repositories.sales.listByShiftId(SHIFT_ID);
    const movements = await database.repositories.cashMovements.listByShiftId(SHIFT_ID);
    expect(calculateExpectedCash(shift, sales, movements)).toBe(50_000);
  });

  it('rechaza autorización de cajero, PIN incorrecto o motivo inválido sin modificar la venta', async () => {
    const { sale } = await checkout.execute(buildSaleRequest());

    await expect(
      cancelSale.execute(
        buildCancelRequest(sale.id, { authorizerUserId: 'user-ana', authorizerPin: '1234' }),
      ),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    await expect(
      cancelSale.execute(buildCancelRequest(sale.id, { authorizerPin: '0000' })),
    ).rejects.toMatchObject({ code: 'INVALID_PIN' });
    // Failed attempt persists because authorization uses its own transaction.
    expect(
      (await database.repositories.users.findById('user-sofia'))?.failedPinAttempts,
    ).toBe(1);

    await expect(cancelSale.execute(buildCancelRequest(sale.id, { reason: 'no' }))).rejects.toThrow();

    const stored = await database.repositories.sales.findById(sale.id);
    expect(stored?.status).toBe('COMPLETED');
    expect(database.state.auditLogs.some((entry) => entry.action === 'SALE_CANCELLED')).toBe(false);
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 47 });
  });

  it('rechaza una venta ya cancelada sin duplicar devoluciones ni auditoría', async () => {
    const { sale } = await checkout.execute(buildSaleRequest());
    await cancelSale.execute(buildCancelRequest(sale.id));

    await expect(cancelSale.execute(buildCancelRequest(sale.id))).rejects.toMatchObject({
      code: 'SALE_NOT_CANCELLABLE',
    });

    expect(
      database.state.inventoryMovements.filter((movement) => movement.type === 'RETURN'),
    ).toHaveLength(1);
    expect(
      database.state.cashMovements.filter((movement) => movement.type === 'SALE_CANCEL'),
    ).toHaveLength(1);
    expect(
      database.state.auditLogs.filter((entry) => entry.action === 'SALE_CANCELLED'),
    ).toHaveLength(1);
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 48 });
  });

  it('rechaza ventas inexistentes y un turno propio cerrado', async () => {
    await expect(cancelSale.execute(buildCancelRequest('sale-inexistente'))).rejects.toMatchObject({
      code: 'SALE_NOT_FOUND',
    });

    const { sale } = await checkout.execute(buildSaleRequest());
    database.state.shifts[0]!.status = 'CLOSED';
    await expect(cancelSale.execute(buildCancelRequest(sale.id))).rejects.toMatchObject({
      code: 'SHIFT_NOT_OPEN',
    });
    expect(database.state.auditLogs.some((entry) => entry.action === 'SALE_CANCELLED')).toBe(false);
  });

  it('cancela una venta de un turno cerrado ajeno con SALE_REFUND y cancelledInShiftId', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.cancelled', listener);
    database.state.shifts.push({
      id: 'shift-sofia-001',
      userId: 'user-sofia',
      openedAt: FIXED_DATE,
      closedAt: null,
      openingCashCents: 10_000,
      expectedCashCents: null,
      declaredCashCents: null,
      differenceCents: null,
      notes: null,
      status: 'OPEN',
    });
    const { sale } = await checkout.execute(
      buildSaleRequest({ shiftId: 'shift-sofia-001', userId: 'user-sofia' }),
    );
    const foreignShift = database.state.shifts.find((item) => item.id === 'shift-sofia-001')!;
    foreignShift.status = 'CLOSED';
    foreignShift.closedAt = FIXED_DATE;
    foreignShift.expectedCashCents = 11_900;
    foreignShift.declaredCashCents = 11_900;
    foreignShift.differenceCents = 0;

    const cancelled = await cancelSale.execute(buildCancelRequest(sale.id));

    expect(cancelled).toMatchObject({
      id: sale.id,
      shiftId: 'shift-sofia-001',
      status: 'CANCELLED',
      cancelledAt: FIXED_DATE,
      cancelledByUserId: USER_ID,
      cancellationReason: 'Cobro duplicado',
      cancelledInShiftId: SHIFT_ID,
    });
    // The sale stays attached to its original shift; only the cancellation
    // shift is recorded separately.
    const stored = await database.repositories.sales.findById(sale.id);
    expect(stored?.shiftId).toBe('shift-sofia-001');
    expect(stored?.cancelledInShiftId).toBe(SHIFT_ID);

    expect(
      database.state.inventoryMovements.find((movement) => movement.type === 'RETURN'),
    ).toMatchObject({
      productId: 'prod-refresco-cola-600',
      quantity: 1,
      referenceType: 'SALE',
      referenceId: sale.id,
    });
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 48 });

    const cashMovementsInAna = await database.repositories.cashMovements.listByShiftId(SHIFT_ID);
    expect(cashMovementsInAna.filter((movement) => movement.type === 'SALE_CANCEL')).toHaveLength(0);
    expect(cashMovementsInAna.find((movement) => movement.type === 'SALE_REFUND')).toMatchObject({
      shiftId: SHIFT_ID,
      userId: USER_ID,
      amountCents: 1_900,
      referenceType: 'SALE',
      referenceId: sale.id,
      notes: 'Folio 1: Cobro duplicado',
      syncStatus: 'PENDING',
    });

    const audit = database.state.auditLogs.find((entry) => entry.action === 'SALE_CANCELLED');
    expect(JSON.parse(audit?.detailsJson ?? '{}')).toMatchObject({
      folio: 1,
      refundedCashCents: 1_900,
      sourceShiftId: 'shift-sofia-001',
      cancelledInShiftId: SHIFT_ID,
      cashMovementType: 'SALE_REFUND',
      availableCashCents: 50_000,
    });

    expect(listener).toHaveBeenCalledTimes(1);
    const anaShift = database.state.shifts.find((item) => item.id === SHIFT_ID)!;
    const anaSales = await database.repositories.sales.listByShiftId(SHIFT_ID);
    const anaMovements = await database.repositories.cashMovements.listByShiftId(SHIFT_ID);
    expect(calculateExpectedCash(anaShift, anaSales, anaMovements)).toBe(48_100);
    const foreignSummary = summarizeShift(
      foreignShift,
      await database.repositories.sales.listByShiftId('shift-sofia-001'),
      [],
      FIXED_DATE,
    );
    expect(foreignSummary.salesCount).toBe(0);
  });

  it('cancela una venta mixta de otro turno y revierte el crédito del cliente', async () => {
    database.state.shifts.push({
      id: 'shift-otro-001',
      userId: 'user-sofia',
      openedAt: FIXED_DATE,
      closedAt: FIXED_DATE,
      openingCashCents: 5_000,
      expectedCashCents: null,
      declaredCashCents: null,
      differenceCents: null,
      notes: null,
      status: 'OPEN',
    });
    const { sale } = await checkout.execute(
      buildSaleRequest({
        shiftId: 'shift-otro-001',
        userId: 'user-sofia',
        customerId: 'customer-maria',
        payments: [
          { method: 'CASH', amountCents: 1_000 },
          { method: 'CREDIT', amountCents: 900 },
        ],
        cashTenderedCents: 1_000,
      }),
    );
    database.state.shifts.find((item) => item.id === 'shift-otro-001')!.status = 'CLOSED';
    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 900 });

    await cancelSale.execute(buildCancelRequest(sale.id));

    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 0 });
    expect(
      database.state.cashMovements.find((movement) => movement.type === 'SALE_REFUND'),
    ).toMatchObject({ amountCents: 1_000 });
    expect(JSON.parse(
      database.state.auditLogs.find((entry) => entry.action === 'SALE_CANCELLED')?.detailsJson ??
        '{}',
    )).toMatchObject({
      refundedCashCents: 1_000,
      creditReversedCents: 900,
      cancelledInShiftId: SHIFT_ID,
    });
  });

  it('rechaza cancelar una venta que ya tiene devoluciones parciales', async () => {
    const { sale } = await checkout.execute(buildSaleRequest());
    database.state.saleReturns.push({
      id: 'return-existing',
      saleId: sale.id,
      shiftId: SHIFT_ID,
      userId: USER_ID,
      reason: 'Producto dañado',
      subtotalCents: 1_638,
      taxIvaCents: 0,
      taxIepsCents: 262,
      discountCents: 0,
      totalCents: 1_900,
      createdAt: FIXED_DATE,
      items: [],
      payments: [],
      syncStatus: 'PENDING',
    });

    await expect(cancelSale.execute(buildCancelRequest(sale.id))).rejects.toMatchObject({
      code: 'SALE_NOT_CANCELLABLE',
    });

    expect((await database.repositories.sales.findById(sale.id))?.status).toBe('COMPLETED');
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 47 });
    expect(
      database.state.auditLogs.some((entry) => entry.action === 'SALE_CANCELLED'),
    ).toBe(false);
  });

  it('rechaza la cancelación cuando el efectivo en caja no alcanza para el reembolso', async () => {
    const { sale } = await checkout.execute(buildSaleRequest());
    database.state.shifts[0]!.openingCashCents = 0;
    database.state.cashMovements.push({
      id: 'withdrawal-test',
      shiftId: SHIFT_ID,
      userId: USER_ID,
      type: 'WITHDRAWAL',
      amountCents: 500,
      referenceType: null,
      referenceId: null,
      notes: 'Retiro de prueba',
      createdAt: FIXED_DATE,
      syncStatus: 'PENDING',
    });

    await expect(cancelSale.execute(buildCancelRequest(sale.id))).rejects.toMatchObject({
      code: 'INSUFFICIENT_CASH',
    });

    expect((await database.repositories.sales.findById(sale.id))?.status).toBe('COMPLETED');
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 47 });
    expect(
      database.state.inventoryMovements.some((movement) => movement.type === 'RETURN'),
    ).toBe(false);
    expect(
      database.state.cashMovements.some((movement) => movement.type === 'SALE_CANCEL'),
    ).toBe(false);
  });

  it('hace rollback completo si falla una escritura después de devolver stock y crédito', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.cancelled', listener);
    const { sale } = await checkout.execute(
      buildSaleRequest({
        customerId: 'customer-maria',
        payments: [
          { method: 'CASH', amountCents: 1_000 },
          { method: 'CREDIT', amountCents: 900 },
        ],
        cashTenderedCents: 1_000,
      }),
    );
    const failingUnitOfWork: CheckoutUnitOfWork = {
      run: (work) =>
        database.run((repositories) =>
          work({
            ...repositories,
            sales: {
              findById: (id) => repositories.sales.findById(id),
              findByFolio: (folio) => repositories.sales.findByFolio(folio),
              findByIdempotencyKey: (key) => repositories.sales.findByIdempotencyKey(key),
              listByShiftId: (shiftId) => repositories.sales.listByShiftId(shiftId),
              listBetween: (from, to) => repositories.sales.listBetween(from, to),
              nextFolio: () => repositories.sales.nextFolio(),
              save: (cancelled) => repositories.sales.save(cancelled),
              update: async () => {
                throw new Error('falló la actualización de la venta');
              },
            },
          }),
        ),
    };
    const failingCancel = new CancelSale({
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

    await expect(failingCancel.execute(buildCancelRequest(sale.id))).rejects.toThrow(
      'falló la actualización de la venta',
    );

    expect((await database.repositories.sales.findById(sale.id))?.status).toBe('COMPLETED');
    expect(
      await database.repositories.customers.findById('customer-maria'),
    ).toMatchObject({ currentDebtCents: 900 });
    expect(
      await database.repositories.products.findById('prod-refresco-cola-600'),
    ).toMatchObject({ stock: 47 });
    expect(
      database.state.inventoryMovements.filter((movement) => movement.type === 'RETURN'),
    ).toHaveLength(0);
    expect(
      database.state.cashMovements.some((movement) => movement.type === 'SALE_CANCEL'),
    ).toBe(false);
    expect(database.state.auditLogs.some((entry) => entry.action === 'SALE_CANCELLED')).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('ListShiftSales', () => {
  let database: InMemoryDatabase;
  let checkout: CompleteSale;
  let cancelSale: CancelSale;
  let listShiftSales: ListShiftSales;

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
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
      eventBus: new InMemoryEventBus(),
      authorizeSupervisor,
    });
    cancelSale = new CancelSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus: new InMemoryEventBus(),
      authorizeSupervisor,
    });
    listShiftSales = new ListShiftSales({ unitOfWork: database });
  });

  it('lista las ventas del turno propio, más recientes primero e incluyendo canceladas', async () => {
    const first = await checkout.execute(buildSaleRequest());
    const second = await checkout.execute(
      buildSaleRequest({
        lines: [{ productId: 'prod-galleta-marias-170', quantity: 1, discountCents: 0 }],
        payments: [{ method: 'CASH', amountCents: 1_550 }],
        cashTenderedCents: 1_550,
      }),
    );
    await cancelSale.execute(buildCancelRequest(first.sale.id));

    // Same timestamp: deterministic tie-break sorts by folio descending.
    const tied = await listShiftSales.execute({ shiftId: SHIFT_ID, userId: USER_ID });
    expect(tied.map((sale) => sale.folio)).toEqual([2, 1]);
    expect(tied.map((sale) => sale.status)).toEqual(['COMPLETED', 'CANCELLED']);

    database.state.sales.find((sale) => sale.id === first.sale.id)!.createdAt = new Date(
      '2026-12-14T13:00:00.000Z',
    );
    const byDate = await listShiftSales.execute({ shiftId: SHIFT_ID, userId: USER_ID });
    expect(byDate.map((sale) => sale.id)).toEqual([first.sale.id, second.sale.id]);
  });

  it('rechaza consultar ventas de otro turno, turno inexistente o usuario inactivo', async () => {
    await expect(
      listShiftSales.execute({ shiftId: SHIFT_ID, userId: 'user-admin' }),
    ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });
    await expect(
      listShiftSales.execute({ shiftId: 'shift-inexistente', userId: USER_ID }),
    ).rejects.toMatchObject({ code: 'SHIFT_NOT_FOUND' });

    database.state.users.find((user) => user.id === USER_ID)!.active = false;
    await expect(
      listShiftSales.execute({ shiftId: SHIFT_ID, userId: USER_ID }),
    ).rejects.toMatchObject({ code: 'USER_INACTIVE' });
  });
});
