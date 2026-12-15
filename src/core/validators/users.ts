import { z } from 'zod';

const idSchema = z.string().trim().min(1).max(64);
export const pinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, 'El PIN debe tener entre 4 y 6 dígitos numéricos.');

export const authenticateSchema = z.object({
  userId: idSchema,
  pin: pinSchema,
});

/**
 * High-privilege first-run request: it has no `actorUserId` because it is only
 * accepted while the local installation has no users at all.
 */
export const createFirstAdminSchema = z.object({
  name: z.string().trim().min(1).max(80),
  pin: pinSchema,
});

export const createUserSchema = z.object({
  actorUserId: idSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'SUPERVISOR', 'CASHIER']),
  pin: pinSchema,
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

export const authorizeSupervisorSchema = z.object({
  authorizerUserId: idSchema,
  pin: pinSchema,
});

export type AuthenticateRequest = z.input<typeof authenticateSchema>;
export type CreateFirstAdminRequest = z.input<typeof createFirstAdminSchema>;
export type CreateUserRequest = z.input<typeof createUserSchema>;
export type UpdateUserRequest = z.input<typeof updateUserSchema>;
export type ResetPinRequest = z.input<typeof resetPinSchema>;
export type AuthorizeSupervisorRequest = z.input<typeof authorizeSupervisorSchema>;
