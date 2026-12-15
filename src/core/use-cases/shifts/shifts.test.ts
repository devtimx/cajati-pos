import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import { WebCryptoPinHasher } from '../../../infrastructure/security/webcrypto-pin-hasher';
import { CompleteSale } from '../checkout/complete-sale';
import { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { CloseShift } from './close-shift';
import { GetShiftSummary } from './get-shift-summary';
import { OpenShift } from './open-shift';
import { RegisterCashMovement } from './register-cash-movement';
import type { CheckoutRequest } from '../../validators/checkout';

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
    idempotencyKey: `shift-sale-${Math.random().toString(36).slice(2)}`,
    shiftId: SHIFT_ID,
    userId: USER_ID,
    lines: [{ productId: 'prod-refresco-cola-600', quantity: 1, discountCents: 0 }],
    payments: [{ method: 'CASH', amountCents: 1_900 }],
    cashTenderedCents: 2_000,
    ...overrides,
  };
}

describe('cash shifts', () => {
  let database: InMemoryDatabase;
  let openShift: OpenShift;
  let registerMovement: RegisterCashMovement;
  let getSummary: GetShiftSummary;
  let closeShift: CloseShift;
  let checkout: CompleteSale;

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
    openShift = new OpenShift({ unitOfWork: database, clock, idGenerator });
    registerMovement = new RegisterCashMovement({
      unitOfWork: database,
      clock,
      idGenerator,
      authorizeSupervisor,
    });
    getSummary = new GetShiftSummary({ unitOfWork: database, clock });
    closeShift = new CloseShift({ unitOfWork: database, clock, idGenerator });
    checkout = new CompleteSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus: new InMemoryEventBus(),
      authorizeSupervisor,
    });
  });

  it('abre un turno con fondo inicial, movimiento OPENING y auditoría', async () => {
    const shift = await openShift.execute({ userId: 'user-admin', openingCashCents: 30_000 });

    expect(shift.status).toBe('OPEN');
    expect(shift.openingCashCents).toBe(30_000);
    expect(shift.expectedCashCents).toBeNull();

    const movements = await database.repositories.cashMovements.listByShiftId(shift.id);
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      type: 'OPENING',
      amountCents: 30_000,
      syncStatus: 'PENDING',
    });

    expect(database.state.auditLogs).toHaveLength(1);
    expect(database.state.auditLogs[0]).toMatchObject({
      action: 'SHIFT_OPEN',
      entityType: 'CASH_SHIFT',
      entityId: shift.id,
    });
  });

  it('rechaza un segundo turno abierto o un usuario inactivo', async () => {
    await openShift.execute({ userId: 'user-admin', openingCashCents: 10_000 });

    await expect(
      openShift.execute({ userId: 'user-admin', openingCashCents: 10_000 }),
    ).rejects.toMatchObject({ code: 'SHIFT_ALREADY_OPEN' });
    expect(database.state.shifts.filter((shift) => shift.userId === 'user-admin')).toHaveLength(1);

    database.state.users[1]!.active = false;
    database.state.shifts = database.state.shifts.filter((shift) => shift.userId !== 'user-admin');
    await expect(
      openShift.execute({ userId: 'user-admin', openingCashCents: 10_000 }),
    ).rejects.toMatchObject({ code: 'USER_INACTIVE' });
  });

  it('registra retiro, depósito y gasto actualizando el efectivo esperado', async () => {
    await checkout.execute(buildSaleRequest());

    const withdrawal = await registerMovement.execute({
      shiftId: SHIFT_ID,
      userId: USER_ID,
      type: 'WITHDRAWAL',
      amountCents: 20_000,
      notes: 'Retiro de seguridad',
      authorizerUserId: 'user-sofia',
      authorizerPin: '9999',
    });
    expect(withdrawal.type).toBe('WITHDRAWAL');

    await registerMovement.execute({
      shiftId: SHIFT_ID,
      userId: USER_ID,
      type: 'DEPOSIT',
      amountCents: 10_000,
    });
    await registerMovement.execute({
      shiftId: SHIFT_ID,
      userId: USER_ID,
      type: 'EXPENSE',
      amountCents: 5_000,
      notes: 'Pago a proveedor de pan',
      authorizerUserId: 'user-sofia',
      authorizerPin: '9999',
    });

    const summary = await getSummary.execute({ shiftId: SHIFT_ID, userId: USER_ID });

    expect(summary.expectedCashCents).toBe(36_900);
    expect(summary.cashSalesCents).toBe(1_900);
    expect(summary.movements.map((movement) => movement.type)).toEqual([
      'WITHDRAWAL',
      'DEPOSIT',
      'EXPENSE',
    ]);
    expect(
      database.state.auditLogs
        .map((entry) => entry.action)
        .filter((action) => action.startsWith('CASH_')),
    ).toEqual(['CASH_WITHDRAWAL', 'CASH_DEPOSIT', 'CASH_EXPENSE']);
  });

  it('rechaza retiros o gastos por encima del efectivo disponible', async () => {
    await expect(
      registerMovement.execute({
        shiftId: SHIFT_ID,
        userId: USER_ID,
        type: 'WITHDRAWAL',
        amountCents: 50_001,
        authorizerUserId: 'user-sofia',
        authorizerPin: '9999',
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_CASH' });

    expect(await database.repositories.cashMovements.listByShiftId(SHIFT_ID)).toHaveLength(1);
  });

  it('exige motivo en los gastos de caja', async () => {
    await expect(
      registerMovement.execute({
        shiftId: SHIFT_ID,
        userId: USER_ID,
        type: 'EXPENSE',
        amountCents: 1_000,
      }),
    ).rejects.toMatchObject({ code: 'CASH_MOVEMENT_NOTES_REQUIRED' });
    await expect(
      registerMovement.execute({
        shiftId: SHIFT_ID,
        userId: USER_ID,
        type: 'EXPENSE',
        amountCents: 1_000,
        notes: '   ',
      }),
    ).rejects.toMatchObject({ code: 'CASH_MOVEMENT_NOTES_REQUIRED' });
    expect(await database.repositories.cashMovements.listByShiftId(SHIFT_ID)).toHaveLength(1);
  });

  it('impide consultar o mover un turno ajeno', async () => {
    await expect(
      getSummary.execute({ shiftId: SHIFT_ID, userId: 'user-admin' }),
    ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });

    await expect(
      registerMovement.execute({
        shiftId: SHIFT_ID,
        userId: 'user-admin',
        type: 'DEPOSIT',
        amountCents: 1_000,
      }),
    ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });

    await expect(
      closeShift.execute({
        shiftId: SHIFT_ID,
        userId: 'user-admin',
        declaredCashCents: 50_000,
      }),
    ).rejects.toMatchObject({ code: 'SHIFT_ACCESS_DENIED' });
  });

  it('cierra con corte Z, calcula diferencia y bloquea operaciones posteriores', async () => {
    await checkout.execute(buildSaleRequest());

    const result = await closeShift.execute({
      shiftId: SHIFT_ID,
      userId: USER_ID,
      declaredCashCents: 51_000,
      notes: 'Faltante revisado con supervisor',
    });

    expect(result.shift.status).toBe('CLOSED');
    expect(result.shift.closedAt).toEqual(FIXED_DATE);
    expect(result.shift.expectedCashCents).toBe(51_900);
    expect(result.shift.declaredCashCents).toBe(51_000);
    expect(result.shift.differenceCents).toBe(-900);
    expect(result.summary.shift.status).toBe('CLOSED');
    expect(result.summary.salesCount).toBe(1);
    expect(database.state.auditLogs.at(-1)?.action).toBe('SHIFT_CLOSE');

    const stored = await database.repositories.shifts.findById(SHIFT_ID);
    expect(stored?.status).toBe('CLOSED');

    await expect(checkout.execute(buildSaleRequest())).rejects.toMatchObject({
      code: 'SHIFT_NOT_OPEN',
    });
    await expect(
      registerMovement.execute({
        shiftId: SHIFT_ID,
        userId: USER_ID,
        type: 'DEPOSIT',
        amountCents: 1_000,
      }),
    ).rejects.toMatchObject({ code: 'SHIFT_NOT_OPEN' });
    await expect(
      closeShift.execute({ shiftId: SHIFT_ID, userId: USER_ID, declaredCashCents: 1_000 }),
    ).rejects.toMatchObject({ code: 'SHIFT_NOT_OPEN' });

    const summaryAfterClose = await getSummary.execute({ shiftId: SHIFT_ID, userId: USER_ID });
    expect(summaryAfterClose.expectedCashCents).toBe(51_900);
  });

  it('desglosa pagos mixtos e impuestos en el corte X', async () => {
    await checkout.execute(
      buildSaleRequest({
        payments: [
          { method: 'CASH', amountCents: 1_000 },
          { method: 'CARD', amountCents: 900, reference: 'AUTH-1' },
        ],
        cashTenderedCents: 1_000,
      }),
    );

    const summary = await getSummary.execute({ shiftId: SHIFT_ID, userId: USER_ID });
    const cash = summary.payments.find((payment) => payment.method === 'CASH');
    const card = summary.payments.find((payment) => payment.method === 'CARD');

    expect(summary.salesCount).toBe(1);
    expect(cash).toMatchObject({ count: 1, amountCents: 1_000 });
    expect(card).toMatchObject({ count: 1, amountCents: 900 });
    expect(summary.taxIvaCents).toBeGreaterThan(0);
    expect(summary.expectedCashCents).toBe(51_000);
  });

  it('rechaza importes inválidos con Zod antes de escribir', async () => {
    await expect(
      openShift.execute({ userId: 'user-admin', openingCashCents: -1 }),
    ).rejects.toThrow();
    await expect(
      openShift.execute({ userId: 'user-admin', openingCashCents: 10.5 }),
    ).rejects.toThrow();
    await expect(
      registerMovement.execute({
        shiftId: SHIFT_ID,
        userId: USER_ID,
        type: 'DEPOSIT',
        amountCents: 0,
      }),
    ).rejects.toThrow();
    await expect(
      closeShift.execute({ shiftId: SHIFT_ID, userId: USER_ID, declaredCashCents: -5 }),
    ).rejects.toThrow();

    expect(database.state.shifts.filter((shift) => shift.userId === 'user-admin')).toHaveLength(0);
    expect(await database.repositories.cashMovements.listByShiftId(SHIFT_ID)).toHaveLength(1);
  });
});
