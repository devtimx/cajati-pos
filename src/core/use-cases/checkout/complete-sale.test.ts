import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutUnitOfWork } from '../../ports/repositories';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { CompleteSale } from './complete-sale';
import type { CheckoutRequest } from '../../validators/checkout';

const FIXED_DATE = new Date('2026-12-14T12:00:00.000Z');

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

function buildRequest(overrides: Partial<CheckoutRequest> = {}): CheckoutRequest {
  return {
    idempotencyKey: `test-checkout-${Math.random().toString(36).slice(2)}`,
    shiftId: 'shift-ana-001',
    userId: 'user-ana',
    lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
    payments: [{ method: 'CASH', amountCents: 1_900 }],
    cashTenderedCents: 2_000,
    ...overrides,
  };
}

describe('CompleteSale', () => {
  let database: InMemoryDatabase;
  let eventBus: InMemoryEventBus;
  let useCase: CompleteSale;

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
    eventBus = new InMemoryEventBus();
    useCase = new CompleteSale({
      unitOfWork: database,
      clock: { now: () => FIXED_DATE },
      idGenerator: sequentialIds(),
      eventBus,
    });
  });

  it('registra la venta, descuenta inventario y emite el evento', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.completed', listener);

    const result = await useCase.execute(buildRequest());

    expect(result.replayed).toBe(false);
    expect(result.sale.folio).toBe(1);
    expect(result.sale.totalCents).toBe(1_900);
    expect(result.sale.changeCents).toBe(100);
    expect(result.sale.subtotalCents + result.sale.taxIepsCents + result.sale.taxIvaCents).toBe(
      result.sale.totalCents,
    );
    expect(result.sale.payments).toHaveLength(1);

    const product = await database.repositories.products.findById('prod-refresco-cola-600');
    expect(product?.stock).toBe(47);
    expect(database.state.inventoryMovements).toHaveLength(1);
    expect(database.state.inventoryMovements[0]?.type).toBe('OUT_SALE');

    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0].payload.sale.id).toBe(result.sale.id);
  });

  it('es idempotente ante doble clic con la misma llave', async () => {
    const request = buildRequest({ idempotencyKey: 'double-click-sale-001' });

    const first = await useCase.execute(request);
    const second = await useCase.execute(request);

    expect(second.replayed).toBe(true);
    expect(second.sale.id).toBe(first.sale.id);
    expect(database.state.sales).toHaveLength(1);
    const product = await database.repositories.products.findById('prod-refresco-cola-600');
    expect(product?.stock).toBe(47);
  });

  it('rechaza stock insuficiente sin escribir nada', async () => {
    await expect(
      useCase.execute(
        buildRequest({
          lines: [{ productId: 'prod-jabon-barra-400', quantity: 99, discountCents: 0 }],
          payments: [{ method: 'CASH', amountCents: 262_350 }],
        }),
      ),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });

    expect(database.state.sales).toHaveLength(0);
    const product = await database.repositories.products.findById('prod-jabon-barra-400');
    expect(product?.stock).toBe(3);
  });

  it('rechaza pagos que no cubren el total', async () => {
    await expect(
      useCase.execute(buildRequest({ payments: [{ method: 'CASH', amountCents: 1_000 }] })),
    ).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH' });

    expect(database.state.sales).toHaveLength(0);
  });

  it('rechaza un turno cerrado', async () => {
    database.state.shifts[0]!.status = 'CLOSED';

    await expect(useCase.execute(buildRequest())).rejects.toMatchObject({
      code: 'SHIFT_NOT_OPEN',
    });
  });

  it('rechaza un turno que pertenece a otro usuario', async () => {
    await expect(useCase.execute(buildRequest({ userId: 'user-admin' }))).rejects.toMatchObject({
      code: 'SHIFT_USER_MISMATCH',
    });
  });

  it('valida que el efectivo recibido cubra la parte en efectivo', async () => {
    await expect(
      useCase.execute(buildRequest({ cashTenderedCents: 500 })),
    ).rejects.toMatchObject({ code: 'CASH_TENDER_INVALID' });
  });

  it('registra una venta a crédito y actualiza el saldo del cliente', async () => {
    const result = await useCase.execute(
      buildRequest({
        customerId: 'customer-maria',
        payments: [
          { method: 'CASH', amountCents: 1_000 },
          { method: 'CREDIT', amountCents: 900 },
        ],
        cashTenderedCents: 1_000,
      }),
    );

    expect(result.sale.payments.map((payment) => payment.method)).toEqual(['CASH', 'CREDIT']);
    const customer = await database.repositories.customers.findById('customer-maria');
    expect(customer?.currentDebtCents).toBe(900);
  });

  it('rechaza crédito sin cliente o por encima del límite', async () => {
    await expect(
      useCase.execute(
        buildRequest({
          payments: [{ method: 'CREDIT', amountCents: 1_900 }],
          cashTenderedCents: 0,
        }),
      ),
    ).rejects.toMatchObject({ code: 'CREDIT_REQUIRES_CUSTOMER' });

    database.state.customers[0]!.creditLimitCents = 500;
    await expect(
      useCase.execute(
        buildRequest({
          customerId: 'customer-maria',
          payments: [{ method: 'CREDIT', amountCents: 1_900 }],
          cashTenderedCents: 0,
        }),
      ),
    ).rejects.toMatchObject({ code: 'CREDIT_LIMIT_EXCEEDED' });
  });

  it('hace rollback completo si falla el ledger de inventario', async () => {
    const failingUnitOfWork: CheckoutUnitOfWork = {
      run: (work) =>
        database.run((repositories) =>
          work({
            ...repositories,
            inventory: {
              applyMovements: async () => {
                throw new Error('falló el Kardex');
              },
            },
          }),
        ),
    };
    const failingUseCase = new CompleteSale({
      unitOfWork: failingUnitOfWork,
      clock: { now: () => FIXED_DATE },
      idGenerator: sequentialIds(),
      eventBus,
    });

    await expect(failingUseCase.execute(buildRequest())).rejects.toThrow('falló el Kardex');

    expect(database.state.sales).toHaveLength(0);
    expect(database.state.inventoryMovements).toHaveLength(0);
    const product = await database.repositories.products.findById('prod-refresco-cola-600');
    expect(product?.stock).toBe(48);
  });

  it('emite alerta de stock bajo después de confirmar la venta', async () => {
    const listener = vi.fn();
    eventBus.subscribe('sale.completed', listener);

    await useCase.execute(
      buildRequest({
        lines: [{ productId: 'prod-jabon-barra-400', quantity: 1, discountCents: 0 }],
        payments: [{ method: 'CASH', amountCents: 2_650 }],
        cashTenderedCents: 2_650,
      }),
    );

    expect(listener.mock.calls[0]?.[0].payload.lowStockProducts).toEqual([
      { id: 'prod-jabon-barra-400', name: 'Jabón de barra 400 g', stock: 2, minStock: 5 },
    ]);
  });

  it('rechaza solicitudes inválidas con Zod sin abrir la transacción', async () => {
    await expect(
      useCase.execute(buildRequest({ idempotencyKey: 'corta' })),
    ).rejects.toThrow();
    await expect(
      useCase.execute(
        buildRequest({
          lines: [],
          payments: [{ method: 'CASH', amountCents: 1_900 }],
        }),
      ),
    ).rejects.toThrow();
    await expect(
      useCase.execute(
        buildRequest({
          lines: [{ productId: 'prod-refresco-cola-600', quantity: -1, discountCents: 0 }],
        }),
      ),
    ).rejects.toThrow();
    await expect(
      useCase.execute(
        buildRequest({
          payments: [{ method: 'BITCOIN' as never, amountCents: 1_900 }],
        }),
      ),
    ).rejects.toThrow();

    expect(database.state.sales).toHaveLength(0);
    expect(database.state.inventoryMovements).toHaveLength(0);
  });

  it('rechaza a un usuario inactivo aunque su turno siga abierto', async () => {
    database.state.users[0]!.active = false;

    await expect(useCase.execute(buildRequest())).rejects.toMatchObject({
      code: 'USER_INACTIVE',
    });
    expect(database.state.sales).toHaveLength(0);
  });

  it('revierte el saldo del cliente si falla el resto de la transacción', async () => {
    const failingUnitOfWork: CheckoutUnitOfWork = {
      run: (work) =>
        database.run((repositories) =>
          work({
            ...repositories,
            customers: {
              findById: (customerId) => repositories.customers.findById(customerId),
              list: () => repositories.customers.list(),
              addDebt: async (customerId, amountCents) => {
                await repositories.customers.addDebt(customerId, amountCents);
                throw new Error('falló el registro del abono');
              },
            },
          }),
        ),
    };
    const failingUseCase = new CompleteSale({
      unitOfWork: failingUnitOfWork,
      clock: { now: () => FIXED_DATE },
      idGenerator: sequentialIds(),
      eventBus,
    });

    await expect(
      failingUseCase.execute(
        buildRequest({
          customerId: 'customer-maria',
          payments: [{ method: 'CREDIT', amountCents: 1_900 }],
          cashTenderedCents: 0,
        }),
      ),
    ).rejects.toThrow('falló el registro del abono');

    const customer = await database.repositories.customers.findById('customer-maria');
    expect(customer?.currentDebtCents).toBe(0);
    expect(database.state.sales).toHaveLength(0);
    expect(database.state.inventoryMovements).toHaveLength(0);
  });
});
