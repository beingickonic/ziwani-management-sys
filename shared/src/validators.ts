import { z } from 'zod';
import { PASSWORD_MIN_LENGTH, ROLES, USER_STATUSES } from './constants';

export const emailSchema = z
  .string({ required_error: 'Enter your email' })
  .trim()
  .min(1, 'Enter your email')
  .max(254)
  .email('Enter a valid email address')
  .transform((v) => v.toLowerCase());

export const passwordSchema = z
  .string({ required_error: 'Enter a password' })
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(128, 'Use 128 characters or fewer');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: 'Enter your password' }).min(1, 'Enter your password').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const phoneSchema = z
  .string({ required_error: 'Enter a phone number' })
  .trim()
  .regex(/^\+?[0-9][0-9 ()-]{6,19}$/, 'Enter a valid phone number');

export const registerSchema = z.object({
  fullName: z.string({ required_error: 'Enter your full name' }).trim().min(2, 'Enter your full name').max(100),
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  address: z
    .string()
    .trim()
    .max(300)
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const resetPasswordSchema = z.object({ newPassword: passwordSchema });
export const rejectCustomerSchema = z.object({ reason: z.string().trim().max(300).optional() });

export const STAFF_CREATE_ROLES = ['ADMIN', 'MANAGER', 'WORKER', 'DISPATCHER', 'DRIVER'] as const;

export const createStaffSchema = z.object({
  fullName: z.string({ required_error: 'Enter full name' }).trim().min(2, 'Enter full name').max(100),
  email: emailSchema,
  phone: phoneSchema.optional().or(z.literal('')).transform((v) => (v ? v : undefined)),
  password: passwordSchema,
  role: z.enum(STAFF_CREATE_ROLES, { required_error: 'Choose a role' }),
});
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

export const updateUserSchema = z
  .object({
    role: z.enum(ROLES).optional(),
    status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  })
  .refine((v) => v.role !== undefined || v.status !== undefined, {
    message: 'Provide a role or status to update.',
  });
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const userListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  role: z.enum(ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type UserListQuery = z.infer<typeof userListQuerySchema>;

export const auditLogQuerySchema = z.object({
  action: z.string().trim().max(64).optional(),
  entity: z.string().trim().max(64).optional(),
  userId: z.coerce.number().int().positive().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
