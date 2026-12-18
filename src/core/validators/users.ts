import { z } from 'zod';

const idSchema = z.string().trim().min(1).max(64);
export const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, 'El PIN debe tener entre 4 y 6 dígitos numéricos.');
export const passwordSchema = z
  .string()
  .min(8, 'La contraseña debe tener al menos 8 caracteres.')
  .max(128, 'La contraseña no puede exceder 128 caracteres.')
  .regex(/[A-Za-z]/, 'La contraseña debe incluir al menos una letra.')
  .regex(/\d/, 'La contraseña debe incluir al menos un número.');

export const authenticateSchema = z.object({
  userId: idSchema,
  pin: pinSchema,
});

export const authenticatePasswordSchema = z.object({
  userId: idSchema,
  password: passwordSchema,
});

/**
 * High-privilege first-run request: it has no `actorUserId` because it is only
 * accepted while the local installation has no users at all.
 */
export const createFirstAdminSchema = z.object({
  name: z.string().trim().min(1).max(80),
  pin: pinSchema,
  password: passwordSchema.optional(),
});

export const createUserSchema = z.object({
  actorUserId: idSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']),
  pin: pinSchema,
  password: passwordSchema.optional(),
});

export const updateUserSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']),
  active: z.boolean(),
});

export const resetPinSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  pin: pinSchema,
});

export const resetPasswordSchema = z.object({
  actorUserId: idSchema,
  userId: idSchema,
  password: passwordSchema,
});

export const changeOwnPinSchema = z.object({
  userId: idSchema,
  currentPin: pinSchema,
  newPin: pinSchema,
});

export const changeOwnPasswordSchema = z.object({
  userId: idSchema,
  currentPin: pinSchema,
  newPassword: passwordSchema,
});

export const authorizeSupervisorSchema = z.object({
  authorizerUserId: idSchema,
  pin: pinSchema,
});

export type AuthenticateRequest = z.input<typeof authenticateSchema>;
export type AuthenticatePasswordRequest = z.input<typeof authenticatePasswordSchema>;
export type CreateFirstAdminRequest = z.input<typeof createFirstAdminSchema>;
export type CreateUserRequest = z.input<typeof createUserSchema>;
export type UpdateUserRequest = z.input<typeof updateUserSchema>;
export type ResetPinRequest = z.input<typeof resetPinSchema>;
export type ResetPasswordRequest = z.input<typeof resetPasswordSchema>;
export type ChangeOwnPinRequest = z.input<typeof changeOwnPinSchema>;
export type ChangeOwnPasswordRequest = z.input<typeof changeOwnPasswordSchema>;
export type AuthorizeSupervisorRequest = z.input<typeof authorizeSupervisorSchema>;
