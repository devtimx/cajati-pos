import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import { CompleteSale } from '../checkout/complete-sale';
import type { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { GetShiftSummary } from '../shifts/get-shift-summary';
import { CreateCustomer } from './create-customer';
import { DeactivateCustomer } from './deactivate-customer';
import { ListCustomerPayments, RegisterCustomerPayment } from './register-customer-payment';
import { ReactivateCustomer } from './reactivate-customer';
import { UpdateCustomer } from './update-customer';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');
const SHIFT_ID = 'shift-ana-001';
const CUSTOMER_ID = 'customer-maria';

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

const authorizeStub = {
  execute: async () => {
    throw new Error('No se esperaba autorización en esta prueba.');
  },
} as unknown as AuthorizeSupervisor;

describe('customers and store credit (fiado)', () => {
  let database: InMemoryDatabase;
  let now: Date;
  let createCustomer: CreateCustomer;
  let updateCustomer: UpdateCustomer;
  let deactivateCustomer: DeactivateCustomer;
  let reactivateCustomer: ReactivateCustomer;
  let registerPayment: RegisterCustomerPayment;
  let listPayments: ListCustomerPayments;
  let checkout: CompleteSale;
  let getShiftSummary: GetShiftSummary;

  async function createDebt(amountCents: number): Promise<void> {
    await checkout.execute({
      idempotencyKey: `credit-sale-${amountCents}-${Math.random().toString(36).slice(2)}`,
      shiftId: SHIFT_ID,
      userId: 'user-ana',
      customerId: CUSTOMER_ID,
      lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
      payments: [{ method: 'CREDIT', amountCents }],
    });
  }

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
    now = FIXED_DATE;
    const clock = { now: () => now };
    const idGenerator = sequentialIds();
    createCustomer = new CreateCustomer({ unitOfWork: database, clock, idGenerator });
    updateCustomer = new UpdateCustomer({ unitOfWork: database, clock, idGenerator });
    deactivateCustomer = new DeactivateCustomer({ unitOfWork: database, clock, idGenerator });
    reactivateCustomer = new ReactivateCustomer({ unitOfWork: database, clock, idGenerator });
    registerPayment = new RegisterCustomerPayment({ unitOfWork: database, clock, idGenerator });
    listPayments = new ListCustomerPayments(database);
    checkout = new CompleteSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus: new InMemoryEventBus(),
      authorizeSupervisor: authorizeStub,
    });
    getShiftSummary = new GetShiftSummary({ unitOfWork: database, clock });
  });

  it('permite crear clientes a administradores y supervisores, no a cajeros', async () => {
    await expect(
      createCustomer.execute({ actorUserId: 'user-ana', name: 'Cliente cajero', creditLimitCents: 0 }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    const created = await createCustomer.execute({
      actorUserId: 'user-sofia',
      name: 'Juan Pérez',
      phone: '555 000 1111',
      rfc: 'pepj850101abc',
      fiscalRegime: '612',
      zipCode: '06700',
      creditLimitCents: 15_000,
    });

    expect(created).toMatchObject({
      name: 'Juan Pérez',
      rfc: 'PEPJ850101ABC',
      fiscalRegime: '612',
      creditLimitCents: 15_000,
      currentDebtCents: 0,
      active: true,
    });
    expect(database.state.auditLogs.at(-1)?.action).toBe('CUSTOMER_CREATE');
  });

  it('valida RFC, régimen fiscal y código postal', async () => {
    await expect(
      createCustomer.execute({
        actorUserId: 'user-admin',
        name: 'RFC inválido',
        rfc: 'NO-ES-RFC',
        creditLimitCents: 0,
      }),
    ).rejects.toThrow();

    await expect(
      createCustomer.execute({
        actorUserId: 'user-admin',
        name: 'Régimen inválido',
        fiscalRegime: '12',
        creditLimitCents: 0,
      }),
    ).rejects.toThrow();

    await expect(
      createCustomer.execute({
        actorUserId: 'user-admin',
        name: 'CP inválido',
        zipCode: '123',
        creditLimitCents: 0,
      }),
    ).rejects.toThrow();

    expect(database.state.customers).toHaveLength(1);
  });

  it('impide bajar el límite de crédito por debajo de la deuda actual', async () => {
    await createDebt(1_900);

    await expect(
      updateCustomer.execute({
        actorUserId: 'user-admin',
        customerId: CUSTOMER_ID,
        name: 'María González',
        creditLimitCents: 1_000,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDIT_LIMIT' });

    const updated = await updateCustomer.execute({
      actorUserId: 'user-admin',
      customerId: CUSTOMER_ID,
      name: 'María González',
      phone: '555 999 0000',
      creditLimitCents: 5_000,
    });
    expect(updated.creditLimitCents).toBe(5_000);
    expect(updated.currentDebtCents).toBe(1_900);
    expect(updated.phone).toBe('555 999 0000');
    expect(database.state.auditLogs.at(-1)?.action).toBe('CUSTOMER_UPDATE');
  });

  it('no permite dar de baja a un cliente con adeudo', async () => {
    await createDebt(1_900);

    await expect(
      deactivateCustomer.execute({ actorUserId: 'user-admin', customerId: CUSTOMER_ID }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_HAS_DEBT' });

    database.state.customers[0]!.currentDebtCents = 0;
    const deactivated = await deactivateCustomer.execute({
      actorUserId: 'user-sofia',
      customerId: CUSTOMER_ID,
    });
    expect(deactivated.active).toBe(false);
    expect(database.state.auditLogs.at(-1)?.action).toBe('CUSTOMER_DEACTIVATE');

    await expect(
      registerPayment.execute({
        userId: 'user-ana',
        customerId: CUSTOMER_ID,
        amountCents: 100,
        method: 'CARD',
      }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_INACTIVE' });

    await expect(
      reactivateCustomer.execute({ actorUserId: 'user-ana', customerId: CUSTOMER_ID }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
    await expect(
      reactivateCustomer.execute({ actorUserId: 'user-admin', customerId: 'customer-inexistente' }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND' });

    const reactivated = await reactivateCustomer.execute({
      actorUserId: 'user-sofia',
      customerId: CUSTOMER_ID,
    });
    expect(reactivated.active).toBe(true);
    expect((await database.repositories.customers.list()).some((c) => c.id === CUSTOMER_ID)).toBe(
      true,
    );
    expect(database.state.auditLogs.at(-1)?.action).toBe('CUSTOMER_REACTIVATE');
  });

  describe('abonos', () => {
    it('un abono en efectivo reduce la deuda, registra DEPOSIT y audita', async () => {
      await createDebt(1_900);

      const payment = await registerPayment.execute({
        userId: 'user-ana',
        customerId: CUSTOMER_ID,
        amountCents: 1_000,
        method: 'CASH',
        shiftId: SHIFT_ID,
        reference: 'Abono parcial',
      });

      expect(payment).toMatchObject({
        customerId: CUSTOMER_ID,
        userId: 'user-ana',
        shiftId: SHIFT_ID,
        amountCents: 1_000,
        method: 'CASH',
        syncStatus: 'PENDING',
      });

      const customer = database.state.customers.find((entry) => entry.id === CUSTOMER_ID);
      expect(customer?.currentDebtCents).toBe(900);

      const deposit = database.state.cashMovements.find(
        (movement) => movement.referenceType === 'CUSTOMER_PAYMENT',
      );
      expect(deposit).toMatchObject({
        shiftId: SHIFT_ID,
        type: 'DEPOSIT',
        amountCents: 1_000,
        referenceId: payment.id,
      });

      const summary = await getShiftSummary.execute({ shiftId: SHIFT_ID, userId: 'user-ana' });
      expect(summary.expectedCashCents).toBe(51_000);
      expect(summary.depositsCents).toBe(1_000);
      expect(database.state.auditLogs.at(-1)?.action).toBe('CUSTOMER_PAYMENT');

      const history = await listPayments.execute({ actorUserId: 'user-ana', customerId: CUSTOMER_ID });
      expect(history).toHaveLength(1);
      expect(history[0]?.id).toBe(payment.id);
    });

    it('rechaza abonos que exceden la deuda o sin turno abierto para efectivo', async () => {
      await createDebt(1_900);

      await expect(
        registerPayment.execute({
          userId: 'user-ana',
          customerId: CUSTOMER_ID,
          amountCents: 1_901,
          method: 'CASH',
          shiftId: SHIFT_ID,
        }),
      ).rejects.toMatchObject({ code: 'CUSTOMER_PAYMENT_EXCEEDS_DEBT' });

      await expect(
        registerPayment.execute({
          userId: 'user-ana',
          customerId: CUSTOMER_ID,
          amountCents: 500,
          method: 'CASH',
        }),
      ).rejects.toMatchObject({ code: 'CUSTOMER_PAYMENT_SHIFT_REQUIRED' });

      database.state.shifts[0]!.status = 'CLOSED';
      await expect(
        registerPayment.execute({
          userId: 'user-ana',
          customerId: CUSTOMER_ID,
          amountCents: 500,
          method: 'CASH',
          shiftId: SHIFT_ID,
        }),
      ).rejects.toMatchObject({ code: 'SHIFT_NOT_OPEN' });

      await expect(
        registerPayment.execute({
          userId: 'user-admin',
          customerId: CUSTOMER_ID,
          amountCents: 500,
          method: 'CASH',
          shiftId: SHIFT_ID,
        }),
      ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });

      database.state.users[0]!.active = false;
      await expect(
        registerPayment.execute({
          userId: 'user-ana',
          customerId: CUSTOMER_ID,
          amountCents: 500,
          method: 'CARD',
        }),
      ).rejects.toMatchObject({ code: 'USER_INACTIVE' });

      expect(database.state.customerPayments).toHaveLength(0);
      expect(database.state.customers[0]?.currentDebtCents).toBe(1_900);
    });

    it('rechaza un turno ajeno para abonos en efectivo', async () => {
      await createDebt(1_900);
      await expect(
        registerPayment.execute({
          userId: 'user-sofia',
          customerId: CUSTOMER_ID,
          amountCents: 100,
          method: 'CASH',
          shiftId: SHIFT_ID,
        }),
      ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });
    });

    it('un abono con tarjeta/transferencia no requiere turno ni mueve efectivo', async () => {
      await createDebt(1_900);

      await registerPayment.execute({
        userId: 'user-ana',
        customerId: CUSTOMER_ID,
        amountCents: 600,
        method: 'CARD',
        reference: 'AUTH-123',
      });

      expect(database.state.customers[0]?.currentDebtCents).toBe(1_300);
      expect(
        database.state.cashMovements.filter((movement) => movement.type === 'DEPOSIT'),
      ).toHaveLength(0);

      await registerPayment.execute({
        userId: 'user-ana',
        customerId: CUSTOMER_ID,
        amountCents: 1_300,
        method: 'TRANSFER',
      });
      expect(database.state.customers[0]?.currentDebtCents).toBe(0);

      const history = await listPayments.execute({ actorUserId: 'user-ana', customerId: CUSTOMER_ID });
      expect(history.map((payment) => payment.method)).toEqual(['CARD', 'TRANSFER']);
    });

    it('valida el método de abono y el usuario activo', async () => {
      await createDebt(1_900);

      await expect(
        registerPayment.execute({
          userId: 'user-ana',
          customerId: CUSTOMER_ID,
          amountCents: 100,
          method: 'CREDIT' as never,
        }),
      ).rejects.toThrow();

      database.state.users[0]!.active = false;
      await expect(
        registerPayment.execute({
          userId: 'user-ana',
          customerId: CUSTOMER_ID,
          amountCents: 100,
          method: 'CARD',
        }),
      ).rejects.toMatchObject({ code: 'USER_INACTIVE' });

      database.state.users[0]!.active = true;
      await expect(
        registerPayment.execute({
          userId: 'user-ana',
          customerId: 'customer-inexistente',
          amountCents: 100,
          method: 'CARD',
        }),
      ).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND' });
      expect(database.state.customerPayments).toHaveLength(0);
    });

    it('lista el historial de abonos del cliente ordenado del más reciente al más antiguo', async () => {
      await createDebt(1_900);
      await registerPayment.execute({
        userId: 'user-ana',
        customerId: CUSTOMER_ID,
        amountCents: 200,
        method: 'CARD',
      });
      now = new Date(FIXED_DATE.getTime() + 1_000);
      await registerPayment.execute({
        userId: 'user-ana',
        customerId: CUSTOMER_ID,
        amountCents: 300,
        method: 'CASH',
        shiftId: SHIFT_ID,
      });

      const history = await listPayments.execute({ actorUserId: 'user-ana', customerId: CUSTOMER_ID });
      expect(history).toHaveLength(2);
      expect(history.map((payment) => payment.amountCents)).toEqual([300, 200]);
    });

    it('autoriza el historial a cualquier rol activo y rechaza actores inválidos', async () => {
      await createDebt(1_900);

      await expect(
        listPayments.execute({ actorUserId: 'user-sofia', customerId: CUSTOMER_ID }),
      ).resolves.toEqual([]);
      await expect(
        listPayments.execute({ actorUserId: 'user-admin', customerId: CUSTOMER_ID }),
      ).resolves.toEqual([]);

      await expect(
        listPayments.execute({ actorUserId: 'user-inexistente', customerId: CUSTOMER_ID }),
      ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });

      const ana = database.state.users.find((user) => user.id === 'user-ana')!;
      ana.active = false;
      await expect(
        listPayments.execute({ actorUserId: 'user-ana', customerId: CUSTOMER_ID }),
      ).rejects.toMatchObject({ code: 'USER_INACTIVE' });

      const reactivated = database.state.users.find((user) => user.id === 'user-ana')!;
      reactivated.active = true;
      reactivated.role = 'AUDITOR' as never;
      await expect(
        listPayments.execute({ actorUserId: 'user-ana', customerId: CUSTOMER_ID }),
      ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

      await expect(
        listPayments.execute({ actorUserId: '   ', customerId: CUSTOMER_ID }),
      ).rejects.toThrow();
    });
  });
});
