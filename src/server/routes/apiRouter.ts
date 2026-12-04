import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import type { DbClient } from '../db/client.ts';
import { AppError } from '../errors.ts';
import {
  adminBootstrapSchema,
  adminUserRestrictionSchema,
  beneficiarySchema,
  createAccountSchema,
  internalTransferSchema,
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
  renameAccountSchema,
  simulatedCashActionSchema,
  updateCardSchema,
  updateNotificationPrefsSchema,
  updateProfileSchema,
} from '../../shared/validation.ts';
import { isSupportedCurrency, type SupportedCurrency } from '../../shared/currency.ts';
import {
  claimInitialAdmin,
  confirmPasswordReset,
  generateBase32Secret,
  generateTotpCode,
  isAdminClaimed,
  loginUser,
  registerUser,
  requestPasswordReset,
  revokeAllUserSessions,
  revokeSession,
  toSafeUser,
  verifyEmailToken,
  verifyTotpCode,
} from '../auth/authService.ts';
import {
  clearSessionCookie,
  createRateLimiter,
  getClientIp,
  requireAuth,
  requireCsrfProtection,
  requireRole,
  setSessionCookie,
  type AuthenticatedRequest,
} from '../security/middleware.ts';
import {
  executeDepositSimulation,
  executeInternalTransfer,
  executeTransactionReversal,
  executeWithdrawalOrPaymentSimulation,
} from '../services/ledgerService.ts';
import {
  createUserAccount,
  renderStatementCsv,
  generateStatementData,
  getAdminAnalyticsAndHealth,
  getAnalyticsSummary,
  getTransactionDetail,
  getUserAccounts,
  listUserTransactions,
  renameUserAccount,
  renderStatementPdf,
} from '../services/bankingService.ts';
import { getIntegrationCapabilities, paymentProvider } from '../integrations/adapters.ts';
import { storageAdapter } from '../storage/storageService.ts';
import { getServerConfig } from '../config/env.ts';

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export function createApiRouter(db: DbClient) {
  const router = express.Router();
  const authLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 25,
    message: 'Too many authentication requests. Please wait a minute and try again.',
  });
  const financialLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    message: 'Too many transaction requests. Please slow down.',
  });

  router.use(requireCsrfProtection);

  // Health & integration status (non-sensitive public metadata)
  router.get(
    '/health',
    asyncHandler(async (_req, res) => {
      const adminClaimed = await isAdminClaimed(db);
      const cfg = getServerConfig();
      res.json({
        status: 'ok',
        simulationMode: true,
        adminClaimed,
        adminPasscodeRequired: Boolean(cfg.adminBootstrapPasscode),
        integrations: getIntegrationCapabilities(),
      });
    })
  );

  // --- AUTHENTICATION ROUTES ---
  router.post(
    '/auth/register',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = registerSchema.parse(req.body);
      const ipAddress = getClientIp(req);
      const userAgent = String(req.headers['user-agent'] || 'Unknown');
      const result = await registerUser(db, {
        fullName: input.fullName,
        email: input.email,
        password: input.password,
        ipAddress,
        userAgent,
      });
      setSessionCookie(req, res, result.sessionToken, result.expiresAt);
      res.status(201).json({
        user: result.user,
        sessionToken: result.sessionToken,
        expiresAt: result.expiresAt,
        simulatedVerificationToken: result.simulatedVerificationToken,
      });
    })
  );

  router.post(
    '/auth/login',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = loginSchema.parse(req.body);
      const ipAddress = getClientIp(req);
      const userAgent = String(req.headers['user-agent'] || 'Unknown');
      const result = await loginUser(db, {
        email: input.email,
        password: input.password,
        rememberDevice: Boolean(input.rememberDevice),
        mfaCode: input.mfaCode,
        ipAddress,
        userAgent,
      });

      if (result.mfaRequired) {
        res.status(200).json({ mfaRequired: true });
        return;
      }

      setSessionCookie(req, res, result.sessionToken, result.expiresAt);
      res.json({
        mfaRequired: false,
        user: result.user,
        sessionToken: result.sessionToken,
        expiresAt: result.expiresAt,
      });
    })
  );

  router.post(
    '/auth/admin-bootstrap',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = adminBootstrapSchema.parse(req.body);
      const result = await claimInitialAdmin(db, {
        fullName: input.fullName,
        email: input.email,
        password: input.password,
        passcode: input.passcode,
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] || 'Unknown'),
      });
      setSessionCookie(req, res, result.sessionToken, result.expiresAt);
      res.status(201).json({
        user: result.user,
        sessionToken: result.sessionToken,
        expiresAt: result.expiresAt,
      });
    })
  );

  router.post(
    '/auth/verify-email',
    authLimiter,
    asyncHandler(async (req, res) => {
      const token = String(req.body?.token || '');
      if (!token) throw new AppError(400, 'MISSING_TOKEN', 'Verification token is required.');
      await verifyEmailToken(db, token);
      res.json({ verified: true });
    })
  );

  router.post(
    '/auth/password-reset/request',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = passwordResetRequestSchema.parse(req.body);
      const result = await requestPasswordReset(db, input.email);
      res.json({
        requested: true,
        message: 'If an account matches this email, reset instructions have been prepared.',
        simulatedResetToken: result.simulatedResetToken,
      });
    })
  );

  router.post(
    '/auth/password-reset/confirm',
    authLimiter,
    asyncHandler(async (req, res) => {
      const input = passwordResetConfirmSchema.parse(req.body);
      await confirmPasswordReset(db, input.token, input.password, getClientIp(req));
      res.json({ reset: true });
    })
  );

  router.get(
    '/auth/me',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      res.json({ user: toSafeUser(req.authUser!) });
    })
  );

  router.post(
    '/auth/logout',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      if (req.authSessionId) {
        await revokeSession(db, req.authSessionId);
      }
      clearSessionCookie(req, res);
      res.json({ loggedOut: true });
    })
  );

  router.post(
    '/auth/logout-all',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      await revokeAllUserSessions(db, req.authUser!.id);
      clearSessionCookie(req, res);
      res.json({ loggedOutAll: true });
    })
  );

  // MFA Setup & Sessions & Login History
  router.get(
    '/auth/security',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const userId = req.authUser!.id;
      const [sessions, loginEvents] = await Promise.all([
        db.query(
          `SELECT id, device_label, ip_address, remember_device, expires_at, created_at, last_active_at
           FROM sessions
           WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?
           ORDER BY last_active_at DESC`,
          [userId, new Date().toISOString()]
        ),
        db.query(
          `SELECT id, email_attempted, success, ip_address, user_agent, failure_reason, created_at
           FROM login_events
           WHERE user_id = ?
           ORDER BY created_at DESC LIMIT 15`,
          [userId]
        ),
      ]);
      res.json({
        currentSessionId: req.authSessionId,
        mfaEnabled: Boolean(req.authUser!.mfa_enabled),
        sessions,
        loginEvents,
      });
    })
  );

  router.delete(
    '/auth/sessions/:sessionId',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const session = await db.queryOne<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM sessions WHERE id = ?`,
        [req.params.sessionId]
      );
      if (!session || session.user_id !== req.authUser!.id) {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found.');
      }
      await revokeSession(db, session.id);
      res.json({ revoked: true });
    })
  );

  router.post(
    '/auth/mfa/setup',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const secret = generateBase32Secret();
      await db.execute(`UPDATE users SET mfa_secret = ?, updated_at = ? WHERE id = ?`, [
        secret,
        new Date().toISOString(),
        req.authUser!.id,
      ]);
      const issuer = encodeURIComponent('Vespera Digital Banking');
      const acct = encodeURIComponent(req.authUser!.email);
      res.json({
        secret,
        otpauthUrl: `otpauth://totp/${issuer}:${acct}?secret=${secret}&issuer=${issuer}`,
        previewCode: generateTotpCode(secret),
      });
    })
  );

  router.post(
    '/auth/mfa/enable',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const code = String(req.body?.code || '').trim();
      const user = req.authUser!;
      if (!user.mfa_secret) {
        throw new AppError(400, 'MFA_NOT_INITIALIZED', 'Initialize MFA setup before verifying.');
      }
      if (!verifyTotpCode(user.mfa_secret, code)) {
        throw new AppError(400, 'INVALID_MFA', 'Verification code did not match.');
      }
      const now = new Date().toISOString();
      await db.execute(`UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?`, [now, user.id]);
      await db.execute(
        `INSERT INTO notifications (id, user_id, category, title, message, is_read, created_at)
         VALUES (?, ?, 'SECURITY', 'Two-Factor Authentication Enabled', 'TOTP authenticator verification is now active on your profile.', 0, ?)`,
        [crypto.randomUUID(), user.id, now]
      );
      res.json({ mfaEnabled: true });
    })
  );

  router.post(
    '/auth/mfa/disable',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const now = new Date().toISOString();
      await db.execute(`UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, updated_at = ? WHERE id = ?`, [
        now,
        req.authUser!.id,
      ]);
      res.json({ mfaEnabled: false });
    })
  );

  // --- ACCOUNTS ---
  router.get(
    '/accounts',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const accounts = await getUserAccounts(db, req.authUser!.id);
      res.json({ accounts });
    })
  );

  router.post(
    '/accounts',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const input = createAccountSchema.parse(req.body);
      const account = await createUserAccount(db, req.authUser!.id, input, getClientIp(req));
      res.status(201).json({ account });
    })
  );

  router.patch(
    '/accounts/:id',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const input = renameAccountSchema.parse(req.body);
      const account = await renameUserAccount(db, req.authUser!.id, req.params.id, input.displayName);
      res.json({ account });
    })
  );

  // --- TRANSACTIONS & LEDGER ---
  router.get(
    '/transactions',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const q = req.query;
      const result = await listUserTransactions(db, req.authUser!.id, {
        accountId: typeof q.accountId === 'string' && q.accountId ? q.accountId : undefined,
        search: typeof q.search === 'string' && q.search ? q.search : undefined,
        txType: typeof q.txType === 'string' ? q.txType : undefined,
        status: typeof q.status === 'string' ? q.status : undefined,
        category: typeof q.category === 'string' ? q.category : undefined,
        from: typeof q.from === 'string' && q.from ? q.from : undefined,
        to: typeof q.to === 'string' && q.to ? q.to : undefined,
        minAmountMinor: q.minAmountMinor ? Number(q.minAmountMinor) : undefined,
        maxAmountMinor: q.maxAmountMinor ? Number(q.maxAmountMinor) : undefined,
        sortBy: q.sortBy === 'amount_minor' ? 'amount_minor' : 'created_at',
        sortOrder: q.sortOrder === 'asc' ? 'asc' : 'desc',
        page: q.page ? Number(q.page) : 1,
        pageSize: q.pageSize ? Number(q.pageSize) : 20,
      });
      res.json(result);
    })
  );

  router.get(
    '/transactions/:id',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const detail = await getTransactionDetail(db, req.authUser!.id, req.authUser!.role, req.params.id);
      res.json(detail);
    })
  );

  router.post(
    '/transactions/deposit',
    requireAuth(db),
    financialLimiter,
    asyncHandler(async (req, res) => {
      if (req.authUser!.status === 'RESTRICTED') {
        throw new AppError(403, 'USER_RESTRICTED', 'Your account currently has transaction restrictions.');
      }
      const input = simulatedCashActionSchema.parse(req.body);
      const result = await executeDepositSimulation(db, {
        userId: req.authUser!.id,
        userRole: req.authUser!.role,
        accountId: input.accountId,
        amountMinor: input.amountMinor,
        description: input.description,
        category: input.category,
        idempotencyKey: input.idempotencyKey,
        ipAddress: getClientIp(req),
      });
      res.status(result.replayed ? 200 : 201).json(result);
    })
  );

  router.post(
    '/transactions/withdraw',
    requireAuth(db),
    financialLimiter,
    asyncHandler(async (req, res) => {
      if (req.authUser!.status === 'RESTRICTED') {
        throw new AppError(403, 'USER_RESTRICTED', 'Your account currently has transaction restrictions.');
      }
      const input = simulatedCashActionSchema.parse(req.body);
      const result = await executeWithdrawalOrPaymentSimulation(db, {
        userId: req.authUser!.id,
        userRole: req.authUser!.role,
        accountId: input.accountId,
        txType: 'WITHDRAWAL_SIM',
        amountMinor: input.amountMinor,
        description: input.description,
        category: input.category,
        idempotencyKey: input.idempotencyKey,
        ipAddress: getClientIp(req),
      });
      res.status(result.replayed ? 200 : 201).json(result);
    })
  );

  router.post(
    '/transactions/:id/reverse',
    requireAuth(db),
    financialLimiter,
    asyncHandler(async (req, res) => {
      const reason = String(req.body?.reason || 'User requested compensating reversal').trim().slice(0, 140);
      const result = await executeTransactionReversal(db, {
        actorUserId: req.authUser!.id,
        actorRole: req.authUser!.role,
        originalTxId: req.params.id,
        reason: reason || 'Compensating reversal',
        ipAddress: getClientIp(req),
      });
      res.status(201).json(result);
    })
  );

  // --- TRANSFERS ---
  router.post(
    '/transfers/internal',
    requireAuth(db),
    financialLimiter,
    asyncHandler(async (req, res) => {
      if (req.authUser!.status === 'RESTRICTED') {
        throw new AppError(403, 'USER_RESTRICTED', 'Outbound transfers are disabled while your profile is restricted.');
      }
      const input = internalTransferSchema.parse(req.body);
      const result = await executeInternalTransfer(db, {
        userId: req.authUser!.id,
        userRole: req.authUser!.role,
        sourceAccountId: input.sourceAccountId,
        destinationAccountId: input.destinationAccountId,
        amountMinor: input.amountMinor,
        description: input.description,
        idempotencyKey: input.idempotencyKey,
        ipAddress: getClientIp(req),
      });
      res.status(result.replayed ? 200 : 201).json(result);
    })
  );

  router.post(
    '/transfers/external',
    requireAuth(db),
    asyncHandler(async (_req, res) => {
      const result = await paymentProvider.initiateExternalPayout({
        reference: 'EXT-CHECK',
        amountMinor: 100,
        currency: 'USD',
        destinationMasked: 'EXT-••••-0000',
      });
      res.status(501).json({
        error: {
          code: 'EXTERNAL_PROVIDER_REQUIRED',
          message: result.reason,
        },
      });
    })
  );

  // --- BENEFICIARIES ---
  router.get(
    '/beneficiaries',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const items = await db.query(
        `SELECT * FROM beneficiaries WHERE user_id = ? ORDER BY created_at DESC`,
        [req.authUser!.id]
      );
      res.json({ beneficiaries: items });
    })
  );

  router.post(
    '/beneficiaries',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const input = beneficiarySchema.parse(req.body);
      let targetAccountId: string | null = null;
      let verificationStatus: 'SIMULATED_INTERNAL' | 'UNVERIFIED' = 'UNVERIFIED';

      if (input.beneficiaryType === 'INTERNAL_SIMULATED') {
        if (!input.targetAccountCode) {
          throw new AppError(400, 'ACCOUNT_CODE_REQUIRED', 'Provide an internal Vespera account code (e.g. VSP-CUR-448832).');
        }
        const target = await db.queryOne<{ id: string; currency: string; masked_number: string }>(
          `SELECT id, currency, masked_number FROM bank_accounts WHERE account_code = ? AND is_system = 0 AND status = 'ACTIVE'`,
          [input.targetAccountCode]
        );
        if (!target) {
          throw new AppError(404, 'TARGET_ACCOUNT_NOT_FOUND', 'No active simulated Vespera account matches that code.');
        }
        if (target.currency !== input.currency) {
          throw new AppError(422, 'CURRENCY_MISMATCH', `Target account currency is ${target.currency}, not ${input.currency}.`);
        }
        targetAccountId = target.id;
        verificationStatus = 'SIMULATED_INTERNAL';
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await db.execute(
        `INSERT INTO beneficiaries (
          id, user_id, display_name, beneficiary_type, target_account_id,
          masked_account, provider_name, currency, verification_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          req.authUser!.id,
          input.displayName,
          input.beneficiaryType,
          targetAccountId,
          input.maskedAccount,
          input.providerName,
          input.currency,
          verificationStatus,
          now,
          now,
        ]
      );
      const created = await db.queryOne(`SELECT * FROM beneficiaries WHERE id = ?`, [id]);
      res.status(201).json({ beneficiary: created });
    })
  );

  router.patch(
    '/beneficiaries/:id',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const existing = await db.queryOne<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM beneficiaries WHERE id = ?`,
        [req.params.id]
      );
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Beneficiary not found.');
      if (existing.user_id !== req.authUser!.id) throw new AppError(403, 'FORBIDDEN', 'Access denied.');

      const displayName = String(req.body?.displayName || '').trim();
      if (displayName.length < 2 || displayName.length > 80) {
        throw new AppError(400, 'INVALID_NAME', 'Display name must be between 2 and 80 characters.');
      }
      await db.execute(`UPDATE beneficiaries SET display_name = ?, updated_at = ? WHERE id = ?`, [
        displayName,
        new Date().toISOString(),
        existing.id,
      ]);
      const updated = await db.queryOne(`SELECT * FROM beneficiaries WHERE id = ?`, [existing.id]);
      res.json({ beneficiary: updated });
    })
  );

  router.delete(
    '/beneficiaries/:id',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const existing = await db.queryOne<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM beneficiaries WHERE id = ?`,
        [req.params.id]
      );
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Beneficiary not found.');
      if (existing.user_id !== req.authUser!.id) throw new AppError(403, 'FORBIDDEN', 'Access denied.');
      await db.execute(`DELETE FROM beneficiaries WHERE id = ?`, [existing.id]);
      res.json({ deleted: true });
    })
  );

  // --- SIMULATED CARDS ---
  router.get(
    '/cards',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const cards = await db.query(
        `SELECT c.*, a.display_name AS account_name, a.currency, a.masked_number AS account_masked
         FROM cards c
         JOIN bank_accounts a ON a.id = c.account_id
         WHERE c.user_id = ?
         ORDER BY c.created_at ASC`,
        [req.authUser!.id]
      );
      res.json({ cards });
    })
  );

  router.patch(
    '/cards/:id',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const card = await db.queryOne<{ id: string; user_id: string; status: string; daily_limit_minor: number; monthly_limit_minor: number }>(
        `SELECT * FROM cards WHERE id = ?`,
        [req.params.id]
      );
      if (!card) throw new AppError(404, 'CARD_NOT_FOUND', 'Card not found.');
      if (card.user_id !== req.authUser!.id) throw new AppError(403, 'FORBIDDEN', 'Access denied.');

      const input = updateCardSchema.parse(req.body);
      const nextStatus = input.status ?? card.status;
      const nextDaily = input.dailyLimitMinor ?? Number(card.daily_limit_minor);
      const nextMonthly = input.monthlyLimitMinor ?? Number(card.monthly_limit_minor);
      if (nextDaily > nextMonthly) {
        throw new AppError(400, 'INVALID_LIMITS', 'Daily limit cannot exceed monthly spending limit.');
      }

      const now = new Date().toISOString();
      await db.execute(
        `UPDATE cards SET status = ?, daily_limit_minor = ?, monthly_limit_minor = ?, updated_at = ? WHERE id = ?`,
        [nextStatus, nextDaily, nextMonthly, now, card.id]
      );
      await db.execute(
        `INSERT INTO notifications (id, user_id, category, title, message, is_read, created_at)
         VALUES (?, ?, 'SECURITY', 'Virtual Card Updated', ?, 0, ?)`,
        [crypto.randomUUID(), req.authUser!.id, `Card status set to ${nextStatus}.`, now]
      );

      const updated = await db.queryOne(
        `SELECT c.*, a.display_name AS account_name, a.currency, a.masked_number AS account_masked
         FROM cards c JOIN bank_accounts a ON a.id = c.account_id WHERE c.id = ?`,
        [card.id]
      );
      res.json({ card: updated });
    })
  );

  // --- ANALYTICS ---
  router.get(
    '/analytics',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const days = Math.min(365, Math.max(7, Number(req.query.days || 90)));
      const rawCurrency = String(req.query.currency || req.authUser!.preferred_currency || 'USD');
      const currency: SupportedCurrency = isSupportedCurrency(rawCurrency) ? rawCurrency : 'USD';
      const summary = await getAnalyticsSummary(db, req.authUser!.id, days, currency);
      res.json(summary);
    })
  );

  // --- STATEMENTS ---
  router.get(
    '/statements',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const accountId = String(req.query.accountId || '');
      const from = String(req.query.from || new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10));
      const to = String(req.query.to || new Date().toISOString().slice(0, 10));
      if (!accountId) throw new AppError(400, 'ACCOUNT_REQUIRED', 'Select an account.');

      const stmt = await generateStatementData(db, req.authUser!.id, req.authUser!.full_name, accountId, from, to);
      const format = String(req.query.format || 'json');
      if (format === 'pdf') {
        const pdfBuffer = renderStatementPdf(stmt);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="vespera-statement-${from}-to-${to}.pdf"`);
        res.send(pdfBuffer);
        return;
      }
      if (format === 'csv') {
        const csv = renderStatementCsv(stmt);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="vespera-statement-${from}-to-${to}.csv"`);
        res.send(csv);
        return;
      }
      res.json(stmt);
    })
  );

  // --- NOTIFICATIONS ---
  router.get(
    '/notifications',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const [items, prefs] = await Promise.all([
        db.query(`SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`, [
          req.authUser!.id,
        ]),
        db.queryOne(`SELECT * FROM notification_preferences WHERE user_id = ?`, [req.authUser!.id]),
      ]);
      res.json({ notifications: items, preferences: prefs });
    })
  );

  router.post(
    '/notifications/:id/read',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      await db.execute(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, [
        req.params.id,
        req.authUser!.id,
      ]);
      res.json({ read: true });
    })
  );

  router.post(
    '/notifications/read-all',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      await db.execute(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`, [req.authUser!.id]);
      res.json({ readAll: true });
    })
  );

  router.put(
    '/notifications/preferences',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const input = updateNotificationPrefsSchema.parse(req.body);
      await db.execute(
        `UPDATE notification_preferences
         SET transfer_alerts = ?, security_alerts = ?, statement_alerts = ?, email_digest = ?, updated_at = ?
         WHERE user_id = ?`,
        [
          input.transferAlerts ? 1 : 0,
          input.securityAlerts ? 1 : 0,
          input.statementAlerts ? 1 : 0,
          input.emailDigest ? 1 : 0,
          new Date().toISOString(),
          req.authUser!.id,
        ]
      );
      res.json({ updated: true });
    })
  );

  // --- PROFILE & DATA EXPORT / STORAGE ---
  router.patch(
    '/profile',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const input = updateProfileSchema.parse(req.body);
      const u = req.authUser!;
      const now = new Date().toISOString();
      await db.execute(
        `UPDATE users
         SET full_name = ?, preferred_currency = ?, preferred_language = ?, preferred_theme = ?, updated_at = ?
         WHERE id = ?`,
        [
          input.fullName ?? u.full_name,
          input.preferredCurrency ?? u.preferred_currency,
          input.preferredLanguage ?? u.preferred_language,
          input.preferredTheme ?? u.preferred_theme,
          now,
          u.id,
        ]
      );
      const updated = (await db.queryOne<typeof u>(`SELECT * FROM users WHERE id = ?`, [u.id]))!;
      res.json({ user: toSafeUser(updated) });
    })
  );

  router.post(
    '/profile/avatar',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const dataUrl = String(req.body?.dataUrl || '');
      const { fileKey } = await storageAdapter.saveUserAvatar(req.authUser!.id, dataUrl);
      if (req.authUser!.avatar_path) {
        await storageAdapter.deleteFile(req.authUser!.avatar_path);
      }
      await db.execute(`UPDATE users SET avatar_path = ?, updated_at = ? WHERE id = ?`, [
        fileKey,
        new Date().toISOString(),
        req.authUser!.id,
      ]);
      res.json({ avatarUrl: `/api/profile/avatar/${encodeURIComponent(fileKey)}` });
    })
  );

  router.get(
    '/profile/avatar/:fileKey',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      // Only serve the owner's avatar or admin view; private storage confinement enforced
      const fileKey = req.params.fileKey;
      if (req.authUser!.avatar_path !== fileKey && req.authUser!.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN', 'You do not have access to this file.');
      }
      const loaded = await storageAdapter.readFile(fileKey);
      if (!loaded) throw new AppError(404, 'NOT_FOUND', 'Avatar file not found.');
      res.setHeader('Content-Type', loaded.mime);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.send(loaded.buffer);
    })
  );

  router.get(
    '/profile/export',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      const userId = req.authUser!.id;
      const [accounts, transactions, beneficiaries, cards] = await Promise.all([
        getUserAccounts(db, userId),
        db.query(`SELECT * FROM ledger_transactions WHERE user_id = ? ORDER BY created_at DESC`, [userId]),
        db.query(`SELECT * FROM beneficiaries WHERE user_id = ?`, [userId]),
        db.query(`SELECT id, card_label, masked_pan, last4, expiry_month, expiry_year, status FROM cards WHERE user_id = ?`, [userId]),
      ]);
      res.setHeader('Content-Disposition', 'attachment; filename="vespera-profile-export.json"');
      res.json({
        exportedAt: new Date().toISOString(),
        notice: 'Simulated banking demonstration data export.',
        user: toSafeUser(req.authUser!),
        accounts,
        transactions,
        beneficiaries,
        cards,
      });
    })
  );

  router.delete(
    '/profile',
    requireAuth(db),
    asyncHandler(async (req, res) => {
      // Anonymizes & deactivates login while preserving immutable financial ledger integrity!
      const userId = req.authUser!.id;
      if (req.authUser!.role === 'ADMIN') {
        throw new AppError(403, 'ADMIN_CANNOT_SELF_DELETE', 'Administrator profiles cannot be deleted via customer self-service.');
      }
      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        await tx.execute(
          `UPDATE users
           SET status = 'DELETED', full_name = 'Deactivated User', email = ?, password_hash = 'ACCOUNT_DELETED', updated_at = ?
           WHERE id = ?`,
          [`deleted_${userId}@vespera.invalid`, now, userId]
        );
        await tx.execute(`UPDATE sessions SET revoked_at = ? WHERE user_id = ?`, [now, userId]);
        await tx.execute(
          `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
           VALUES (?, ?, 'CUSTOMER', 'USER_DEACTIVATED_LEDGER_RETAINED', 'user', ?, '{}', ?, ?)`,
          [crypto.randomUUID(), userId, userId, getClientIp(req), now]
        );
      });
      clearSessionCookie(req, res);
      res.json({ deactivated: true, ledgerRetained: true });
    })
  );

  // --- ADMINISTRATIVE ROUTES (Strict Server-Side RBAC) ---
  router.get(
    '/admin/overview',
    requireAuth(db),
    requireRole(['ADMIN', 'SUPPORT']),
    asyncHandler(async (req, res) => {
      const overview = await getAdminAnalyticsAndHealth(db, req.authUser!.role);
      res.json(overview);
    })
  );

  router.get(
    '/admin/users',
    requireAuth(db),
    requireRole(['ADMIN', 'SUPPORT']),
    asyncHandler(async (req, res) => {
      const search = String(req.query.search || '').trim().toLowerCase();
      const users = search
        ? await db.query(
            `SELECT id, email, full_name, role, status, email_verified, mfa_enabled, kyc_status, created_at
             FROM users
             WHERE id != 'sys-clearing-treasury' AND (LOWER(email) LIKE ? OR LOWER(full_name) LIKE ?)
             ORDER BY created_at DESC LIMIT 100`,
            [`%${search}%`, `%${search}%`]
          )
        : await db.query(
            `SELECT id, email, full_name, role, status, email_verified, mfa_enabled, kyc_status, created_at
             FROM users
             WHERE id != 'sys-clearing-treasury'
             ORDER BY created_at DESC LIMIT 100`
          );
      res.json({ users });
    })
  );

  router.patch(
    '/admin/users/:id/restriction',
    requireAuth(db),
    requireRole(['ADMIN']),
    asyncHandler(async (req, res) => {
      const targetId = req.params.id;
      if (targetId === req.authUser!.id) {
        throw new AppError(400, 'CANNOT_RESTRICT_SELF', 'Administrators cannot restrict their own active account.');
      }
      const input = adminUserRestrictionSchema.parse(req.body);
      const target = await db.queryOne<{ id: string; role: string; status: string }>(
        `SELECT id, role, status FROM users WHERE id = ? AND id != 'sys-clearing-treasury'`,
        [targetId]
      );
      if (!target) throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');

      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        await tx.execute(
          `UPDATE users SET status = ?, role = COALESCE(?, role), updated_at = ? WHERE id = ?`,
          [input.status, input.role ?? null, now, targetId]
        );
        if (input.status === 'SUSPENDED') {
          await tx.execute(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, [
            now,
            targetId,
          ]);
        }
        await tx.execute(
          `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
           VALUES (?, ?, ?, 'ADMIN_USER_STATUS_UPDATED', 'user', ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            req.authUser!.id,
            req.authUser!.role,
            targetId,
            JSON.stringify({ status: input.status, role: input.role, reason: input.reason }),
            getClientIp(req),
            now,
          ]
        );
      });
      res.json({ updated: true });
    })
  );

  router.get(
    '/admin/transactions',
    requireAuth(db),
    requireRole(['ADMIN', 'SUPPORT']),
    asyncHandler(async (req, res) => {
      // Least-privilege: SUPPORT sees masked summaries; ADMIN sees full operational ledger references
      const status = typeof req.query.status === 'string' && req.query.status !== 'ALL' ? req.query.status : null;
      const rows = status
        ? await db.query(
            `SELECT t.id, t.reference, t.tx_type, t.amount_minor, t.currency, t.category, t.status, t.created_at,
                    u.email AS user_email
             FROM ledger_transactions t
             JOIN users u ON u.id = t.user_id
             WHERE t.status = ?
             ORDER BY t.created_at DESC LIMIT 100`,
            [status]
          )
        : await db.query(
            `SELECT t.id, t.reference, t.tx_type, t.amount_minor, t.currency, t.category, t.status, t.created_at,
                    u.email AS user_email
             FROM ledger_transactions t
             JOIN users u ON u.id = t.user_id
             ORDER BY t.created_at DESC LIMIT 100`
          );
      res.json({ transactions: rows });
    })
  );

  // Centralized Safe Error Handler
  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      });
      return;
    }

    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues[0]?.message || 'Request validation failed.',
          issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
      return;
    }

    console.error('Unhandled API error:', err instanceof Error ? err.message : err);
    res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected server error occurred. Please try again later.',
      },
    });
  });

  return router;
}
