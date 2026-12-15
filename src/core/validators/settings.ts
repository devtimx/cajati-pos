import { z } from 'zod';

const idSchema = z.string().trim().min(1).max(64);

export const updateBusinessSettingsSchema = z.object({
  actorUserId: idSchema,
  businessName: z.string().trim().min(1).max(120),
  rfc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/, 'El RFC no tiene un formato válido.')
    .optional()
    .or(z.literal('')),
  address: z.string().trim().max(200).optional().or(z.literal('')),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  ticketFooter: z.string().trim().max(200).optional().or(z.literal('')),
});

export const createBackupSchema = z.object({
  actorUserId: idSchema,
});

export const restoreBackupSchema = z.object({
  actorUserId: idSchema,
  fileName: z.string().trim().min(1).max(200),
  content: z.string().min(2).max(20_000_000),
});

export type UpdateBusinessSettingsRequest = z.input<typeof updateBusinessSettingsSchema>;
export type CreateBackupRequest = z.input<typeof createBackupSchema>;
export type RestoreBackupRequest = z.input<typeof restoreBackupSchema>;
