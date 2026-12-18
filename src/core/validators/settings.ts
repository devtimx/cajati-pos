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

const backupPassphraseSchema = z
  .string()
  .min(8, 'La contraseña del respaldo debe tener al menos 8 caracteres.')
  .max(200, 'La contraseña del respaldo no puede exceder 200 caracteres.');

export const createBackupSchema = z.object({
  actorUserId: idSchema,
  passphrase: backupPassphraseSchema,
});

export const restoreBackupSchema = z.object({
  actorUserId: idSchema,
  fileName: z.string().trim().min(1).max(200),
  content: z.string().min(2).max(20_000_000),
  // Optional because legacy v1 backups are still accepted; encrypted v2 files
  // fail with BACKUP_PASSPHRASE_REQUIRED when omitted.
  passphrase: z.string().max(200).optional(),
  /** Optional one-time recovery code for v3 backups. */
  recoveryCode: z.string().max(200).optional(),
  /** Optional detached `.sig` file content; verified before decrypting. */
  signatureContent: z.string().min(2).max(8_192).optional(),
});

export type UpdateBusinessSettingsRequest = z.input<typeof updateBusinessSettingsSchema>;
export type CreateBackupRequest = z.input<typeof createBackupSchema>;
export type RestoreBackupRequest = z.input<typeof restoreBackupSchema>;
