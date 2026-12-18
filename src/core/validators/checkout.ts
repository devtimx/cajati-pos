import { z } from 'zod';

export const paymentMethodSchema = z.enum(['CASH', 'CARD', 'TRANSFER', 'VOUCHER', 'CREDIT']);

export const checkoutLineSchema = z.object({
  productId: z.string().trim().min(1).max(64),
  quantity: z.number().finite().positive().max(100_000),
  discountCents: z.number().int().min(0).default(0),
});

export const checkoutPaymentSchema = z.object({
  method: paymentMethodSchema,
  amountCents: z.number().int().positive(),
  reference: z.string().trim().max(120).optional(),
});

export const checkoutRequestSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  customerId: z.string().trim().min(1).max(64).optional(),
  lines: z.array(checkoutLineSchema).min(1).max(200),
  /** Ticket-level discount allocated proportionally before taxes. */
  globalDiscountCents: z.number().int().min(0).max(100_000_000).default(0),
  payments: z.array(checkoutPaymentSchema).min(1).max(8),
  cashTenderedCents: z.number().int().min(0).optional(),
  notes: z.string().trim().max(500).optional(),
  /** Required only when the ticket contains a manual or global discount. */
  authorizerUserId: z.string().trim().min(1).max(64).optional(),
  authorizerPin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/)
    .optional(),
});

export const cancelSaleSchema = z.object({
  saleId: z.string().trim().min(1).max(64),
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  reason: z.string().trim().min(3, 'Indica el motivo de la cancelación.').max(300),
  authorizerUserId: z.string().trim().min(1).max(64),
  authorizerPin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/),
});

export const returnSaleLineSchema = z.object({
  saleLineId: z.string().trim().min(1).max(64),
  quantity: z.number().finite().positive().max(100_000),
});

export const returnSaleSchema = z.object({
  saleId: z.string().trim().min(1).max(64),
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  reason: z.string().trim().min(3, 'Indica el motivo de la devolución.').max(300),
  lines: z
    .array(returnSaleLineSchema)
    .min(1)
    .max(200)
    .refine(
      (lines) => new Set(lines.map((line) => line.saleLineId)).size === lines.length,
      'No se puede repetir la misma línea en una devolución.',
    ),
  authorizerUserId: z.string().trim().min(1).max(64),
  authorizerPin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/),
});

export const listShiftSalesSchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
});

export const lookupSaleSchema = z.object({
  folio: z.number().int().positive().max(999_999_999),
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
});

export type CheckoutRequest = z.input<typeof checkoutRequestSchema>;
export type CheckoutRequestParsed = z.output<typeof checkoutRequestSchema>;
export type CancelSaleRequest = z.input<typeof cancelSaleSchema>;
export type CancelSaleRequestParsed = z.output<typeof cancelSaleSchema>;
export type ReturnSaleRequest = z.input<typeof returnSaleSchema>;
export type ReturnSaleRequestParsed = z.output<typeof returnSaleSchema>;
export type ListShiftSalesRequest = z.input<typeof listShiftSalesSchema>;
export type LookupSaleRequest = z.input<typeof lookupSaleSchema>;
