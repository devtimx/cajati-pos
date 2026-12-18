import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoState } from '../../../infrastructure/database/demo-seed';
import { InMemoryDatabase } from '../../../infrastructure/repositories/in-memory/in-memory-database';
import { InMemoryEventBus } from '../../events/in-memory-event-bus';
import { WebCryptoPinHasher } from '../../../infrastructure/security/webcrypto-pin-hasher';
import { CompleteSale } from '../checkout/complete-sale';
import { ReturnSale } from '../checkout/return-sale';
import { AuthorizeSupervisor } from '../security/authorize-supervisor';
import { GetSalesReport } from './get-sales-report';

const FIXED_DATE = new Date('2026-12-15T12:00:00.000Z');

function sequentialIds() {
  let sequence = 0;
  return {
    newId: () => `id-${String(++sequence).padStart(6, '0')}`,
  };
}

describe('sales report', () => {
  let database: InMemoryDatabase;
  let now: Date;
  let checkout: CompleteSale;
  let returnSale: ReturnSale;
  let getReport: GetSalesReport;

  beforeEach(() => {
    database = new InMemoryDatabase(createDemoState(FIXED_DATE));
    now = FIXED_DATE;
    const clock = { now: () => now };
    const idGenerator = sequentialIds();
    const authorizeSupervisor = new AuthorizeSupervisor({
      unitOfWork: database,
      pinHasher: new WebCryptoPinHasher(10_000),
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
    returnSale = new ReturnSale({
      unitOfWork: database,
      clock,
      idGenerator,
      eventBus: new InMemoryEventBus(),
      authorizeSupervisor,
    });
    getReport = new GetSalesReport({ unitOfWork: database, clock });
  });

  async function sell(quantity: number, method: 'CASH' | 'CARD'): Promise<void> {
    const total = 1_900 * quantity;
    await checkout.execute({
      idempotencyKey: `report-sale-${now.getTime()}-${Math.random().toString(36).slice(2)}`,
      shiftId: 'shift-ana-001',
      userId: 'user-ana',
      lines: [{ productId: 'prod-refresco-cola-600', quantity, discountCents: 0 }],
      payments: [{ method, amountCents: total }],
      cashTenderedCents: method === 'CASH' ? total : undefined,
    });
  }

  it('agrega ventas, impuestos, pagos, utilidad y stock bajo en el rango', async () => {
    now = new Date('2026-12-14T10:00:00.000Z');
    await sell(1, 'CASH');
    now = new Date('2026-12-15T11:00:00.000Z');
    await sell(2, 'CARD');

    const report = await getReport.execute({
      actorUserId: 'user-sofia',
      from: new Date('2026-12-15T00:00:00.000Z'),
      to: new Date('2026-12-15T23:59:59.999Z'),
    });

    expect(report.salesCount).toBe(1);
    expect(report.grossSalesCents).toBe(3_800);
    expect(report.cashSalesCents).toBe(0);
    expect(report.averageTicketCents).toBe(3_800);

    const card = report.payments.find((payment) => payment.method === 'CARD');
    expect(card).toMatchObject({ count: 1, amountCents: 3_800 });
    expect(report.payments.find((payment) => payment.method === 'CASH')).toMatchObject({
      count: 0,
      amountCents: 0,
    });

    expect(report.topProducts).toHaveLength(1);
    expect(report.topProducts[0]).toMatchObject({
      productId: 'prod-refresco-cola-600',
      quantity: 2,
      revenueCents: 3_800,
    });

    const storedSale = database.state.sales.find((sale) => sale.totalCents === 3_800);
    expect(report.netSalesCents).toBe(storedSale?.subtotalCents);
    expect(report.taxIvaCents).toBe(storedSale?.taxIvaCents);
    expect(report.taxIepsCents).toBe(storedSale?.taxIepsCents);
    expect(report.discountCents).toBe(0);
    // Each refresco costs 11.50; 2 units = 23.00.
    expect(report.costCents).toBe(2_300);
    expect(report.profitCents).toBe((storedSale?.subtotalCents ?? 0) - 2_300);
    expect(report.lowStockProducts.some((product) => product.id === 'prod-jabon-barra-400')).toBe(
      true,
    );
    expect(report.generatedAt).toEqual(now);
    expect(report.from).toEqual(new Date('2026-12-15T00:00:00.000Z'));
  });

  it('incluye todas las ventas del rango y ordena top productos por ingreso', async () => {
    now = new Date('2026-12-14T10:00:00.000Z');
    await sell(1, 'CASH');
    now = new Date('2026-12-15T11:00:00.000Z');
    await checkout.execute({
      idempotencyKey: 'report-cafe-sale-001',
      shiftId: 'shift-ana-001',
      userId: 'user-ana',
      lines: [
        { productId: 'prod-cafe-molido-500', quantity: 1, discountCents: 0 },
        { productId: 'prod-platano-kg', quantity: 1.5, discountCents: 0 },
      ],
      payments: [{ method: 'CASH', amountCents: 12_900 + 3_290 * 1.5 }],
      cashTenderedCents: 12_900 + 3_290 * 1.5,
    });

    const report = await getReport.execute({
      actorUserId: 'user-admin',
      from: new Date('2026-12-14T00:00:00.000Z'),
      to: new Date('2026-12-15T23:59:59.999Z'),
    });

    expect(report.salesCount).toBe(2);
    expect(report.grossSalesCents).toBe(1_900 + 12_900 + 4_935);
    expect(report.cashSalesCents).toBe(1_900 + 12_900 + 4_935);
    expect(report.topProducts[0]?.productId).toBe('prod-cafe-molido-500');
    expect(report.topProducts).toHaveLength(3);
    expect(report.averageTicketCents).toBe(Math.round(report.grossSalesCents / 2));
    expect(report.lowStockProducts.map((product) => product.id)).toEqual([
      'prod-jabon-barra-400',
    ]);
  });

  it('netea devoluciones parciales en ventas brutas, impuestos, pagos y top productos', async () => {
    now = new Date('2026-12-15T11:00:00.000Z');
    const { sale } = await checkout.execute({
      idempotencyKey: 'report-return-sale-001',
      shiftId: 'shift-ana-001',
      userId: 'user-ana',
      lines: [{ productId: 'prod-refresco-cola-600', quantity: 2, discountCents: 0 }],
      payments: [{ method: 'CASH', amountCents: 3_800 }],
      cashTenderedCents: 3_800,
    });

    await returnSale.execute({
      saleId: sale.id,
      shiftId: 'shift-ana-001',
      userId: 'user-ana',
      reason: 'Producto dañado',
      lines: [{ saleLineId: sale.lines[0]!.id, quantity: 1 }],
      authorizerUserId: 'user-sofia',
      authorizerPin: '9999',
    });

    const report = await getReport.execute({
      actorUserId: 'user-admin',
      from: new Date('2026-12-15T00:00:00.000Z'),
      to: new Date('2026-12-15T23:59:59.999Z'),
    });

    expect(report.salesCount).toBe(1);
    expect(report.returnsCents).toBe(1_900);
    expect(report.grossSalesCents).toBe(1_900);
    expect(report.cashSalesCents).toBe(1_900);
    const storedReturn = database.state.saleReturns[0]!;
    expect(report.netSalesCents).toBe(sale.subtotalCents - storedReturn.subtotalCents);
    expect(report.taxIvaCents).toBe(sale.taxIvaCents - storedReturn.taxIvaCents);
    expect(report.taxIepsCents).toBe(sale.taxIepsCents - storedReturn.taxIepsCents);
    expect(report.payments.find((payment) => payment.method === 'CASH')).toMatchObject({
      count: 0,
      amountCents: 1_900,
    });
    expect(report.topProducts[0]).toMatchObject({
      productId: 'prod-refresco-cola-600',
      quantity: 1,
      revenueCents: 1_900,
    });
  });

  it('exige rol de administrador o supervisor', async () => {
    await expect(
      getReport.execute({
        actorUserId: 'user-ana',
        from: new Date('2026-12-15T00:00:00.000Z'),
        to: new Date('2026-12-15T23:59:59.999Z'),
      }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });

    database.state.users[1]!.active = false;
    await expect(
      getReport.execute({
        actorUserId: 'user-admin',
        from: new Date('2026-12-15T00:00:00.000Z'),
        to: new Date('2026-12-15T23:59:59.999Z'),
      }),
    ).rejects.toMatchObject({ code: 'USER_INACTIVE' });
  });

  it('rechaza rangos invertidos antes de consultar', async () => {
    await expect(
      getReport.execute({
        actorUserId: 'user-admin',
        from: new Date('2026-12-16T00:00:00.000Z'),
        to: new Date('2026-12-15T00:00:00.000Z'),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_REPORT_RANGE' });
  });
});
