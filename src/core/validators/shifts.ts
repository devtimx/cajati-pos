import { z } from 'zod';

export const cashMovementInputTypeSchema = z.enum(['WITHDRAWAL', 'DEPOSIT', 'EXPENSE']);

export const openShiftSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  openingCashCents: z.number().int().min(0).max(100_000_000),
});

export const cashMovementSchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  type: cashMovementInputTypeSchema,
  amountCents: z.number().int().positive().max(100_000_000),
  notes: z.string().trim().max(300).optional(),
  /** Retiros y gastos requieren autorización de supervisor/administrador. */
  authorizerUserId: z.string().trim().min(1).max(64).optional(),
  authorizerPin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/)
    .optional(),
});

export const closeShiftSchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
  declaredCashCents: z.number().int().min(0).max(100_000_000),
  notes: z.string().trim().max(500).optional(),
});

export const shiftSummarySchema = z.object({
  shiftId: z.string().trim().min(1).max(64),
  userId: z.string().trim().min(1).max(64),
});

export type OpenShiftRequest = z.input<typeof openShiftSchema>;
export type CashMovementRequest = z.input<typeof cashMovementSchema>;
export type CloseShiftRequest = z.input<typeof closeShiftSchema>;
export type ShiftSummaryRequest = z.input<typeof shiftSummarySchema>;
export type CashMovementInputType = z.output<typeof cashMovementInputTypeSchema>;
