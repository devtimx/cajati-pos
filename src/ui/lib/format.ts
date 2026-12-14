import type { PaymentMethod, ProductUnit } from '../../core/domain/entities';

export function formatQuantity(quantity: number): string {
  return new Intl.NumberFormat('es-MX', {
    maximumFractionDigits: 3,
    minimumFractionDigits: 0,
  }).format(quantity);
}

export function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat('es-MX', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(value);
}

export function formatLongDate(value: Date): string {
  return new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(value);
}

export function formatTime(value: Date): string {
  return new Intl.DateTimeFormat('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(value);
}

export function unitLabel(unit: ProductUnit): string {
  const labels: Record<ProductUnit, string> = {
    PIECE: 'pza',
    KG: 'kg',
    LITER: 'L',
    PACKAGE: 'paq',
  };
  return labels[unit];
}

export function paymentMethodLabel(method: PaymentMethod): string {
  const labels: Record<PaymentMethod, string> = {
    CASH: 'Efectivo',
    CARD: 'Tarjeta',
    TRANSFER: 'SPEI',
    VOUCHER: 'Vales',
    CREDIT: 'Crédito',
  };
  return labels[method];
}

export function taxLabel(product: {
  taxIvaBasisPoints: number;
  taxIepsBasisPoints: number;
  taxIepsFixedCentsPerUnit: number;
}): string {
  if (product.taxIepsBasisPoints > 0) {
    return `IEPS ${product.taxIepsBasisPoints / 100}%`;
  }
  if (product.taxIepsFixedCentsPerUnit > 0) {
    return 'IEPS cuota';
  }
  if (product.taxIvaBasisPoints === -1) {
    return 'Exento';
  }
  if (product.taxIvaBasisPoints === 0) {
    return 'Tasa 0%';
  }
  return `IVA ${product.taxIvaBasisPoints / 100}%`;
}
