import { z } from 'zod';

const idSchema = z.string().trim().min(1).max(64);
const moneySchema = z.number().int().min(0).max(100_000_000);
const rfcSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/, 'El RFC no tiene un formato válido.');

export const customerWriteSchema = z.object({
  actorUserId: idSchema,
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
  rfc: rfcSchema.optional().or(z.literal('')),
  fiscalRegime: z
    .string()
    .trim()
    .regex(/^\d{3}$/, 'El régimen fiscal debe ser una clave de 3 dígitos.')
    .optional()
    .or(z.literal('')),
  zipCode: z
    .string()
    .trim()
    .regex(/^\d{5}$/, 'El código postal debe tener 5 dígitos.')
    .optional()
    .or(z.literal('')),
  creditLimitCents: moneySchema,
});

export const createCustomerSchema = customerWriteSchema;

export const updateCustomerSchema = customerWriteSchema.extend({
  customerId: idSchema,
});

export const deactivateCustomerSchema = z.object({
  actorUserId: idSchema,
  customerId: idSchema,
});

export const reactivateCustomerSchema = z.object({
  actorUserId: idSchema,
  customerId: idSchema,
});

export const customerPaymentSchema = z.object({
  userId: idSchema,
  customerId: idSchema,
  amountCents: z.number().int().positive().max(100_000_000),
  method: z.enum(['CASH', 'CARD', 'TRANSFER', 'VOUCHER']),
  shiftId: idSchema.optional(),
  reference: z.string().trim().max(120).optional(),
});

export const listCustomerPaymentsSchema = z.object({
  actorUserId: idSchema,
  customerId: idSchema,
});

export type CustomerWriteRequest = z.input<typeof customerWriteSchema>;
export type CreateCustomerRequest = z.input<typeof createCustomerSchema>;
export type UpdateCustomerRequest = z.input<typeof updateCustomerSchema>;
export type CustomerPaymentRequest = z.input<typeof customerPaymentSchema>;
export type CustomerWriteParsed = z.output<typeof customerWriteSchema>;
