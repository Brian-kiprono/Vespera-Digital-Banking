import { z } from 'zod';
import { SUPPORTED_CURRENCIES } from './currency.ts';

export const TRANSACTION_CATEGORIES = [
  'Food',
  'Transport',
  'Shopping',
  'Housing',
  'Utilities',
  'Entertainment',
  'Healthcare',
  'Education',
  'Transfers',
  'Income',
  'Other',
] as const;

export type TransactionCategory = (typeof TRANSACTION_CATEGORIES)[number];

export const ACCOUNT_TYPES = ['CURRENT', 'SAVINGS', 'WALLET'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const USER_ROLES = ['CUSTOMER', 'SUPPORT', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(128, 'Password must be at most 128 characters.')
  .regex(/[A-Z]/, 'Password must include at least one uppercase letter.')
  .regex(/[a-z]/, 'Password must include at least one lowercase letter.')
  .regex(/[0-9]/, 'Password must include at least one digit.')
  .regex(/[^A-Za-z0-9]/, 'Password must include at least one special character.');

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required.').max(80),
    email: z.string().trim().email('Enter a valid email address.').max(160).toLowerCase(),
    password: passwordSchema,
    confirmPassword: z.string(),
    acceptTerms: z.literal(true, {
      message: 'You must accept the simulated banking terms and privacy policy.',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').toLowerCase(),
  password: z.string().min(1, 'Password is required.').max(128),
  rememberDevice: z.boolean().optional().default(false),
  mfaCode: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit verification code.').optional(),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').toLowerCase(),
});

export const passwordResetConfirmSchema = z
  .object({
    token: z.string().min(16, 'Invalid reset token.'),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export const createAccountSchema = z.object({
  displayName: z.string().trim().min(2, 'Account name must be at least 2 characters.').max(50),
  accountType: z.enum(ACCOUNT_TYPES),
  currency: z.enum(SUPPORTED_CURRENCIES),
});

export const renameAccountSchema = z.object({
  displayName: z.string().trim().min(2, 'Account name must be at least 2 characters.').max(50),
});

export const amountMinorSchema = z
  .number()
  .int('Amount must be an integer in minor units.')
  .positive('Amount must be greater than zero.')
  .max(100_000_000_00, 'Amount exceeds single-transaction simulation limit.');

export const simulatedCashActionSchema = z.object({
  accountId: z.string().min(1, 'Account is required.'),
  amountMinor: amountMinorSchema,
  description: z.string().trim().min(2, 'Description is required.').max(140),
  category: z.enum(TRANSACTION_CATEGORIES).default('Other'),
  idempotencyKey: z.string().trim().min(8).max(128),
});

export const internalTransferSchema = z
  .object({
    sourceAccountId: z.string().min(1, 'Source account is required.'),
    destinationAccountId: z.string().min(1, 'Destination account is required.'),
    amountMinor: amountMinorSchema,
    description: z.string().trim().max(140).optional().default('Internal transfer'),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .refine((d) => d.sourceAccountId !== d.destinationAccountId, {
    message: 'Source and destination accounts must be different.',
    path: ['destinationAccountId'],
  });

export const beneficiarySchema = z.object({
  displayName: z.string().trim().min(2, 'Recipient name is required.').max(80),
  beneficiaryType: z.enum(['INTERNAL_SIMULATED', 'EXTERNAL_PLACEHOLDER']),
  maskedAccount: z
    .string()
    .trim()
    .min(4, 'Account reference must be at least 4 characters.')
    .max(32),
  providerName: z.string().trim().min(2, 'Provider or bank name is required.').max(60),
  currency: z.enum(SUPPORTED_CURRENCIES),
  targetAccountCode: z.string().trim().max(32).optional(),
});

export const updateCardSchema = z.object({
  status: z.enum(['ACTIVE', 'FROZEN']).optional(),
  dailyLimitMinor: z.number().int().min(1000).max(50_000_000).optional(),
  monthlyLimitMinor: z.number().int().min(5000).max(200_000_000).optional(),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(80).optional(),
  preferredCurrency: z.enum(SUPPORTED_CURRENCIES).optional(),
  preferredLanguage: z.enum(['en', 'fr', 'es', 'de']).optional(),
  preferredTheme: z.enum(['light', 'dark', 'system']).optional(),
});

export const updateNotificationPrefsSchema = z.object({
  transferAlerts: z.boolean(),
  securityAlerts: z.boolean(),
  statementAlerts: z.boolean(),
  emailDigest: z.boolean(),
});

export const adminBootstrapSchema = z.object({
  fullName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().toLowerCase(),
  password: passwordSchema,
  passcode: z.string().optional(),
});

export const adminUserRestrictionSchema = z.object({
  status: z.enum(['ACTIVE', 'RESTRICTED', 'SUSPENDED']),
  role: z.enum(USER_ROLES).optional(),
  reason: z.string().trim().min(4, 'Provide an audit reason.').max(200),
});
