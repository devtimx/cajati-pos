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
  payments: z.array(checkoutPaymentSchema).min(1).max(8),
  cashTenderedCents: z.number().int().min(0).optional(),
  notes: z.string().trim().max(500).optional(),
  /** Required only when the ticket contains a manual discount. */
  authorizerUserId: z.string().trim().min(1).max(64).optional(),
  authorizerPin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/)
    .optional(),
});

export type CheckoutRequest = z.input<typeof checkoutRequestSchema>;
export type CheckoutRequestParsed = z.output<typeof checkoutRequestSchema>;
