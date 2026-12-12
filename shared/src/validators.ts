import { z } from 'zod';
import { PASSWORD_MIN_LENGTH } from './constants';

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
