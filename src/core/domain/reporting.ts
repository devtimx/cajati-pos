import type { PaymentMethod, Product, Sale } from './entities';
import { divideRoundHalfUp, toQuantityMilli } from './money';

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
}): SalesReport {
  const completed = input.sales.filter((sale) => sale.status === 'COMPLETED');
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
    payments: PAYMENT_METHODS.map(
      (method) => paymentTotals.get(method) ?? { method, count: 0, amountCents: 0 },
    ),
    topProducts: [...productTotals.values()]
      .sort((left, right) => right.revenueCents - left.revenueCents)
      .slice(0, 10),
    lowStockProducts,
  };
}
