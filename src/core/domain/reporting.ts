import type { PaymentMethod, Product, Sale, SaleReturn } from './entities';
import { divideRoundHalfUp, toQuantityMilli } from './money';
import type { ShiftSummary } from './shift';

export interface ReportPaymentTotal {
  method: PaymentMethod;
  count: number;
  amountCents: number;
}

export interface TopProductReportRow {
  productId: string;
  name: string;
  quantity: number;
  revenueCents: number;
  profitCents: number;
}

export interface SalesReport {
  from: Date;
  to: Date;
  generatedAt: Date;
  salesCount: number;
  grossSalesCents: number;
  netSalesCents: number;
  taxIvaCents: number;
  taxIepsCents: number;
  discountCents: number;
  costCents: number;
  profitCents: number;
  averageTicketCents: number;
  cashSalesCents: number;
  returnsCents: number;
  payments: ReportPaymentTotal[];
  topProducts: TopProductReportRow[];
  lowStockProducts: Product[];
}

const PAYMENT_METHODS: readonly PaymentMethod[] = [
  'CASH',
  'CARD',
  'TRANSFER',
  'VOUCHER',
  'CREDIT',
];

function lineCostCents(line: Sale['lines'][number]): number {
  return divideRoundHalfUp(line.unitCostCents * toQuantityMilli(line.quantity), 1_000);
}

export function buildSalesReport(input: {
  sales: readonly Sale[];
  products: readonly Product[];
  from: Date;
  to: Date;
  generatedAt: Date;
  /** Partial returns processed in the reporting period. */
  saleReturns?: readonly SaleReturn[];
}): SalesReport {
  const completed = input.sales.filter((sale) => sale.status === 'COMPLETED');
  const saleReturns = input.saleReturns ?? [];
  const paymentTotals = new Map<PaymentMethod, ReportPaymentTotal>(
    PAYMENT_METHODS.map((method) => [method, { method, count: 0, amountCents: 0 }]),
  );
  const productTotals = new Map<string, TopProductReportRow>();

  let grossSalesCents = 0;
  let netSalesCents = 0;
  let taxIvaCents = 0;
  let taxIepsCents = 0;
  let discountCents = 0;
  let costCents = 0;
  let profitCents = 0;
  let returnsCents = 0;

  for (const sale of completed) {
    grossSalesCents += sale.totalCents;
    netSalesCents += sale.subtotalCents;
    taxIvaCents += sale.taxIvaCents;
    taxIepsCents += sale.taxIepsCents;
    discountCents += sale.discountCents;

    for (const payment of sale.payments) {
      const entry = paymentTotals.get(payment.method);
      if (entry) {
        entry.count += 1;
        entry.amountCents += payment.amountCents;
      }
    }

    for (const line of sale.lines) {
      const lineCost = lineCostCents(line);
      const lineProfit = line.subtotalCents - lineCost;
      costCents += lineCost;
      profitCents += lineProfit;

      const current = productTotals.get(line.productId);
      if (current) {
        current.quantity += line.quantity;
        current.revenueCents += line.totalCents;
        current.profitCents += lineProfit;
      } else {
        productTotals.set(line.productId, {
          productId: line.productId,
          name: line.productNameSnapshot,
          quantity: line.quantity,
          revenueCents: line.totalCents,
          profitCents: lineProfit,
        });
      }
    }
  }

  for (const saleReturn of saleReturns) {
    returnsCents += saleReturn.totalCents;
    grossSalesCents -= saleReturn.totalCents;
    netSalesCents -= saleReturn.subtotalCents;
    taxIvaCents -= saleReturn.taxIvaCents;
    taxIepsCents -= saleReturn.taxIepsCents;
    discountCents -= saleReturn.discountCents;

    for (const payment of saleReturn.payments) {
      const entry = paymentTotals.get(payment.method);
      if (entry) {
        entry.count -= 1;
        entry.amountCents -= payment.amountCents;
      }
    }

    for (const item of saleReturn.items) {
      const itemCost = lineCostCents({
        unitCostCents: item.unitCostCents,
        quantity: item.quantity,
      } as Sale['lines'][number]);
      const itemProfit = item.subtotalCents - itemCost;
      costCents -= itemCost;
      profitCents -= itemProfit;

      const current = productTotals.get(item.productId);
      if (current) {
        current.quantity -= item.quantity;
        current.revenueCents -= item.totalCents;
        current.profitCents -= itemProfit;
      }
    }
  }

  const lowStockProducts = input.products
    .filter(
      (product) =>
        product.active && product.trackInventory && product.stock <= product.minStock,
    )
    .sort((left, right) => left.stock - right.stock);

  return {
    from: input.from,
    to: input.to,
    generatedAt: input.generatedAt,
    salesCount: completed.length,
    grossSalesCents,
    netSalesCents,
    taxIvaCents,
    taxIepsCents,
    discountCents,
    costCents,
    profitCents,
    averageTicketCents:
      completed.length > 0 ? Math.round(grossSalesCents / completed.length) : 0,
    cashSalesCents:
      paymentTotals.get('CASH')?.amountCents ?? 0,
    returnsCents,
    payments: PAYMENT_METHODS.map(
      (method) => paymentTotals.get(method) ?? { method, count: 0, amountCents: 0 },
    ),
    topProducts: [...productTotals.values()]
      .sort((left, right) => right.revenueCents - left.revenueCents)
      .slice(0, 10),
    lowStockProducts,
  };
}

function csvField(value: string | number | boolean | Date | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'number'
        ? String(value)
        : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRow(values: readonly (string | number | boolean | Date | null | undefined)[]): string {
  return values.map(csvField).join(',');
}

/** RFC 4180 CSV export for the sales report (all monetary values in centavos). */
export function salesReportToCsv(report: SalesReport): string {
  const lines: string[] = [];
  lines.push(
    csvRow([
      'desde',
      'hasta',
      'generado_en',
      'ventas',
      'ventas_brutas_centavos',
      'ventas_netas_centavos',
      'iva_centavos',
      'ieps_centavos',
      'descuentos_centavos',
      'costo_centavos',
      'utilidad_centavos',
      'ticket_promedio_centavos',
      'efectivo_centavos',
      'devoluciones_centavos',
    ]),
  );
  lines.push(
    csvRow([
      report.from,
      report.to,
      report.generatedAt,
      report.salesCount,
      report.grossSalesCents,
      report.netSalesCents,
      report.taxIvaCents,
      report.taxIepsCents,
      report.discountCents,
      report.costCents,
      report.profitCents,
      report.averageTicketCents,
      report.cashSalesCents,
      report.returnsCents,
    ]),
  );
  lines.push('');
  lines.push(csvRow(['metodo_pago', 'operaciones', 'monto_centavos']));
  for (const payment of report.payments) {
    lines.push(csvRow([payment.method, payment.count, payment.amountCents]));
  }
  lines.push('');
  lines.push(
    csvRow([
      'producto_id',
      'producto',
      'cantidad',
      'ingresos_centavos',
      'utilidad_centavos',
    ]),
  );
  for (const product of report.topProducts) {
    lines.push(
      csvRow([
        product.productId,
        product.name,
        product.quantity,
        product.revenueCents,
        product.profitCents,
      ]),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** RFC 4180 CSV export for a shift X/Z cut summary. */
export function shiftSummaryToCsv(summary: ShiftSummary): string {
  const rows: Array<[string, string | number | Date | null]> = [
    ['turno_id', summary.shift.id],
    ['usuario_id', summary.shift.userId],
    ['estado', summary.shift.status],
    ['abierto_en', summary.shift.openedAt],
    ['cerrado_en', summary.shift.closedAt],
    ['fondo_inicial_centavos', summary.shift.openingCashCents],
    ['ventas', summary.salesCount],
    ['ventas_brutas_centavos', summary.grossSalesCents],
    ['ventas_efectivo_centavos', summary.cashSalesCents],
    ['iva_centavos', summary.taxIvaCents],
    ['ieps_centavos', summary.taxIepsCents],
    ['descuentos_centavos', summary.discountCents],
    ['devoluciones_centavos', summary.returnsCents],
    ['reembolsos_efectivo_centavos', summary.refundCashCents],
    ['retiros_centavos', summary.withdrawalsCents],
    ['depositos_centavos', summary.depositsCents],
    ['gastos_centavos', summary.expensesCents],
    ['efectivo_esperado_centavos', summary.expectedCashCents],
    ['efectivo_declarado_centavos', summary.shift.declaredCashCents],
    ['diferencia_centavos', summary.shift.differenceCents],
    ['generado_en', summary.generatedAt],
  ];
  const lines = [csvRow(['concepto', 'valor'])];
  for (const [label, value] of rows) {
    lines.push(csvRow([label, value]));
  }
  lines.push('');
  lines.push(csvRow(['metodo_pago', 'operaciones', 'monto_centavos']));
  for (const payment of summary.payments) {
    lines.push(csvRow([payment.method, payment.count, payment.amountCents]));
  }
  return `${lines.join('\r\n')}\r\n`;
}
