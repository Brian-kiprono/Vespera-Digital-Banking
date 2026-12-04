import crypto from 'node:crypto';
import type { DbClient } from '../db/client.ts';
import { hashPassword, verifyPassword } from '../db/seed.ts';
import { AppError } from '../errors.ts';
import { getServerConfig } from '../config/env.ts';
import { executeDepositSimulation } from '../services/ledgerService.ts';
import type { UserRole } from '../../shared/validation.ts';

export interface UserRecord {
  id: string;
  email: string;
  full_name: string;
  password_hash: string;
  role: UserRole;
  status: string;
  email_verified: number;
  mfa_enabled: number;
  mfa_secret: string | null;
  failed_login_attempts: number;
  locked_until: string | null;
  kyc_status: string;
  avatar_path: string | null;
  preferred_currency: string;
  preferred_language: string;
  preferred_theme: string;
  created_at: string;
  updated_at: string;
}

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: string;
  emailVerified: boolean;
  mfaEnabled: boolean;
  kycStatus: string;
  avatarUrl: string | null;
  preferredCurrency: string;
  preferredLanguage: string;
  preferredTheme: string;
  createdAt: string;
}

export function toSafeUser(u: UserRecord): SafeUser {
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    role: u.role,
    status: u.status,
    emailVerified: Boolean(u.email_verified),
    mfaEnabled: Boolean(u.mfa_enabled),
    kycStatus: u.kyc_status,
    avatarUrl: u.avatar_path ? `/api/profile/avatar/${encodeURIComponent(u.avatar_path)}` : null,
    preferredCurrency: u.preferred_currency,
    preferredLanguage: u.preferred_language,
    preferredTheme: u.preferred_theme,
    createdAt: u.created_at,
  };
}

function hashToken(rawToken: string): string {
  const secret = getServerConfig().sessionSecret;
  return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
}

// RFC 4648 Base32 for TOTP secrets
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpCode(secretBase32: string, timestampMs = Date.now(), stepSeconds = 30): string {
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const key = decodeBase32(secretBase32);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, candidateCode: string): boolean {
  const now = Date.now();
  for (const offsetSteps of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, now + offsetSteps * 30_000);
    if (
      candidateCode.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(candidateCode), Buffer.from(expected))
    ) {
      return true;
    }
  }
  return false;
}

function parseDeviceLabel(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  const browser = ua.includes('edg')
    ? 'Edge'
    : ua.includes('chrome')
      ? 'Chrome'
      : ua.includes('firefox')
        ? 'Firefox'
        : ua.includes('safari')
          ? 'Safari'
          : 'Web Client';
  const os = ua.includes('windows')
    ? 'Windows'
    : ua.includes('mac')
      ? 'macOS'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('iphone') || ua.includes('ipad')
          ? 'iOS'
          : 'Linux';
  return `${browser} on ${os}`;
}

export async function registerUser(
  db: DbClient,
  params: {
    fullName: string;
    email: string;
    password: string;
    ipAddress: string;
    userAgent: string;
  }
): Promise<{
  user: SafeUser;
  sessionToken: string;
  expiresAt: string;
  simulatedVerificationToken: string;
}> {
  const email = params.email.trim().toLowerCase();
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM users WHERE email = ?`,
    [email]
  );
  if (existing) {
    throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email address already exists.');
  }

  const now = new Date().toISOString();
  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(params.password);

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO users (
        id, email, full_name, password_hash, role, status, email_verified,
        mfa_enabled, kyc_status, preferred_currency, preferred_language, preferred_theme,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'CUSTOMER', 'ACTIVE', 0, 0, 'SIMULATED_UNVERIFIED', 'USD', 'en', 'system', ?, ?)`,
      [userId, email, params.fullName.trim(), passwordHash, now, now]
    );

    await tx.execute(
      `INSERT INTO notification_preferences (user_id, transfer_alerts, security_alerts, statement_alerts, email_digest, updated_at)
       VALUES (?, 1, 1, 1, 0, ?)`,
      [userId, now]
    );

    // Create default simulated accounts for onboarding
    const currentId = crypto.randomUUID();
    const savingsId = crypto.randomUUID();
    const rand1 = crypto.randomInt(1000, 9999);
    const rand2 = crypto.randomInt(1000, 9999);

    await tx.execute(
      `INSERT INTO bank_accounts (
        id, user_id, display_name, account_type, currency, masked_number, account_code,
        current_balance_minor, available_balance_minor, status, is_system, created_at, updated_at
      ) VALUES
        (?, ?, 'Primary Current', 'CURRENT', 'USD', ?, ?, 0, 0, 'ACTIVE', 0, ?, ?),
        (?, ?, 'Savings Vault', 'SAVINGS', 'USD', ?, ?, 0, 0, 'ACTIVE', 0, ?, ?)`,
      [
        currentId, userId, `VSP-••••-${rand1}`, `VSP-CUR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, now, now,
        savingsId, userId, `VSP-••••-${rand2}`, `VSP-SAV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, now, now,
      ]
    );

    // Issue simulated starter virtual card
    await tx.execute(
      `INSERT INTO cards (
        id, user_id, account_id, card_label, cardholder_name, masked_pan, last4,
        expiry_month, expiry_year, brand, status, daily_limit_minor, monthly_limit_minor, created_at, updated_at
      ) VALUES (?, ?, ?, 'Virtual Debit Card', ?, ?, ?, 12, 2029, 'Vespera Virtual Debit', 'ACTIVE', 2000_00, 10000_00, ?, ?)`,
      [
        crypto.randomUUID(),
        userId,
        currentId,
        params.fullName.trim().toUpperCase().slice(0, 26),
        `4000 •••• •••• ${rand1}`,
        String(rand1),
        now,
        now,
      ]
    );

    await tx.execute(
      `INSERT INTO notifications (id, user_id, category, title, message, is_read, created_at)
       VALUES (?, ?, 'ACCOUNT', 'Welcome to Vespera Simulation', 'Your simulated Current and Savings accounts are ready. Please review security preferences and verify your email.', 0, ?)`,
      [crypto.randomUUID(), userId, now]
    );

    await tx.execute(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
       VALUES (?, ?, 'CUSTOMER', 'USER_REGISTERED', 'user', ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, userId, JSON.stringify({ email }), params.ipAddress, now]
    );
  });

  // Credit a simulated starter welcome bonus via double-entry ledger so new accounts balance cleanly
  const primaryAccount = await db.queryOne<{ id: string }>(
    `SELECT id FROM bank_accounts WHERE user_id = ? AND account_type = 'CURRENT'`,
    [userId]
  );
  if (primaryAccount) {
    await executeDepositSimulation(db, {
      userId,
      userRole: 'CUSTOMER',
      accountId: primaryAccount.id,
      amountMinor: 1000_00,
      description: 'Simulated Onboarding Starter Credit',
      category: 'Income',
      idempotencyKey: `onboarding-${userId}`,
      ipAddress: params.ipAddress,
    });
  }

  // Generate email verification token (returned in simulated dev mode only if email provider is simulated)
  const rawVerifyToken = crypto.randomBytes(24).toString('hex');
  const verifyExpires = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  await db.execute(
    `INSERT INTO verification_tokens (id, user_id, token_hash, purpose, expires_at, created_at)
     VALUES (?, ?, ?, 'EMAIL_VERIFICATION', ?, ?)`,
    [crypto.randomUUID(), userId, hashToken(rawVerifyToken), verifyExpires, now]
  );

  const { sessionToken, expiresAt } = await createSession(db, {
    userId,
    rememberDevice: false,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  const user = (await db.queryOne<UserRecord>(`SELECT * FROM users WHERE id = ?`, [userId]))!;
  return {
    user: toSafeUser(user),
    sessionToken,
    expiresAt,
    simulatedVerificationToken: rawVerifyToken,
  };
}

export async function createSession(
  db: DbClient,
  params: {
    userId: string;
    rememberDevice: boolean;
    ipAddress: string;
    userAgent: string;
  }
): Promise<{ sessionId: string; sessionToken: string; expiresAt: string }> {
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(sessionToken);
  const now = new Date().toISOString();
  const ttlHours = params.rememberDevice ? 24 * 14 : 12;
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
  const sessionId = crypto.randomUUID();

  await db.execute(
    `INSERT INTO sessions (
      id, user_id, token_hash, device_label, ip_address, remember_device, expires_at, created_at, last_active_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sessionId,
      params.userId,
      tokenHash,
      parseDeviceLabel(params.userAgent),
      params.ipAddress,
      params.rememberDevice ? 1 : 0,
      expiresAt,
      now,
      now,
    ]
  );

  return { sessionId, sessionToken, expiresAt };
}

export async function loginUser(
  db: DbClient,
  params: {
    email: string;
    password: string;
    rememberDevice: boolean;
    mfaCode?: string;
    ipAddress: string;
    userAgent: string;
  }
): Promise<
  | { mfaRequired: true }
  | { mfaRequired: false; user: SafeUser; sessionToken: string; expiresAt: string }
> {
  const email = params.email.trim().toLowerCase();
  const now = new Date();
  const nowIso = now.toISOString();
  const user = await db.queryOne<UserRecord>(`SELECT * FROM users WHERE email = ?`, [email]);

  if (!user || user.status === 'DELETED' || user.password_hash === 'LOCKED_SYSTEM_ACCOUNT') {
    await db.execute(
      `INSERT INTO login_events (id, user_id, email_attempted, success, ip_address, user_agent, failure_reason, created_at)
       VALUES (?, NULL, ?, 0, ?, ?, 'INVALID_CREDENTIALS', ?)`,
      [crypto.randomUUID(), email, params.ipAddress, params.userAgent.slice(0, 200), nowIso]
    );
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (user.status === 'SUSPENDED') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended by an administrator.');
  }

  if (user.locked_until && new Date(user.locked_until) > now) {
    await db.execute(
      `INSERT INTO login_events (id, user_id, email_attempted, success, ip_address, user_agent, failure_reason, created_at)
       VALUES (?, ?, ?, 0, ?, ?, 'ACCOUNT_LOCKED', ?)`,
      [crypto.randomUUID(), user.id, email, params.ipAddress, params.userAgent.slice(0, 200), nowIso]
    );
    throw new AppError(
      429,
      'ACCOUNT_LOCKED',
      'Too many failed sign-in attempts. Please wait 15 minutes before trying again.'
    );
  }

  const valid = verifyPassword(params.password, user.password_hash);
  if (!valid) {
    const nextAttempts = Number(user.failed_login_attempts) + 1;
    const lockedUntil =
      nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;

    await db.execute(
      `UPDATE users SET failed_login_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`,
      [nextAttempts, lockedUntil, nowIso, user.id]
    );
    await db.execute(
      `INSERT INTO login_events (id, user_id, email_attempted, success, ip_address, user_agent, failure_reason, created_at)
       VALUES (?, ?, ?, 0, ?, ?, 'INVALID_PASSWORD', ?)`,
      [crypto.randomUUID(), user.id, email, params.ipAddress, params.userAgent.slice(0, 200), nowIso]
    );
    if (lockedUntil) {
      await db.execute(
        `INSERT INTO notifications (id, user_id, category, title, message, is_read, created_at)
         VALUES (?, ?, 'SECURITY', 'Temporary Sign-In Lockout', 'Multiple failed sign-in attempts triggered a 15-minute account protection lock.', 0, ?)`,
        [crypto.randomUUID(), user.id, nowIso]
      );
    }
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  if (Boolean(user.mfa_enabled) && user.mfa_secret) {
    if (!params.mfaCode) {
      return { mfaRequired: true };
    }
    const mfaValid = verifyTotpCode(user.mfa_secret, params.mfaCode);
    if (!mfaValid) {
      await db.execute(
        `INSERT INTO login_events (id, user_id, email_attempted, success, ip_address, user_agent, failure_reason, created_at)
         VALUES (?, ?, ?, 0, ?, ?, 'INVALID_MFA', ?)`,
        [crypto.randomUUID(), user.id, email, params.ipAddress, params.userAgent.slice(0, 200), nowIso]
      );
      throw new AppError(401, 'INVALID_MFA', 'Invalid 6-digit verification code.');
    }
  }

  // Reset lockout counters and log success
  await db.execute(
    `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
    [nowIso, user.id]
  );

  await db.execute(
    `INSERT INTO login_events (id, user_id, email_attempted, success, ip_address, user_agent, failure_reason, created_at)
     VALUES (?, ?, ?, 1, ?, ?, NULL, ?)`,
    [crypto.randomUUID(), user.id, email, params.ipAddress, params.userAgent.slice(0, 200), nowIso]
  );

  await db.execute(
    `INSERT INTO notifications (id, user_id, category, title, message, is_read, created_at)
     VALUES (?, ?, 'SECURITY', 'New Sign-In Detected', ?, 0, ?)`,
    [
      crypto.randomUUID(),
      user.id,
      `Successful sign-in from ${parseDeviceLabel(params.userAgent)} (${params.ipAddress}).`,
      nowIso,
    ]
  );

  const { sessionToken, expiresAt } = await createSession(db, {
    userId: user.id,
    rememberDevice: params.rememberDevice,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return {
    mfaRequired: false,
    user: toSafeUser(user),
    sessionToken,
    expiresAt,
  };
}

export async function authenticateSessionToken(
  db: DbClient,
  rawToken: string
): Promise<{ user: UserRecord; sessionId: string } | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();

  const row = await db.queryOne<{
    session_id: string;
    expires_at: string;
    revoked_at: string | null;
    user_id: string;
  }>(
    `SELECT id AS session_id, expires_at, revoked_at, user_id
     FROM sessions
     WHERE token_hash = ?`,
    [tokenHash]
  );

  if (!row || row.revoked_at || row.expires_at <= nowIso) {
    return null;
  }

  const user = await db.queryOne<UserRecord>(
    `SELECT * FROM users WHERE id = ?`,
    [row.user_id]
  );
  if (!user || user.status === 'DELETED' || user.status === 'SUSPENDED') {
    return null;
  }

  await db.execute(`UPDATE sessions SET last_active_at = ? WHERE id = ?`, [nowIso, row.session_id]);
  return { user, sessionId: row.session_id };
}

export async function revokeSession(db: DbClient, sessionId: string): Promise<void> {
  await db.execute(`UPDATE sessions SET revoked_at = ? WHERE id = ?`, [
    new Date().toISOString(),
    sessionId,
  ]);
}

export async function revokeAllUserSessions(db: DbClient, userId: string): Promise<void> {
  await db.execute(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, [
    new Date().toISOString(),
    userId,
  ]);
}

export async function verifyEmailToken(db: DbClient, rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();
  const record = await db.queryOne<{
    id: string;
    user_id: string;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT id, user_id, expires_at, used_at FROM verification_tokens
     WHERE token_hash = ? AND purpose = 'EMAIL_VERIFICATION'`,
    [tokenHash]
  );

  if (!record || record.used_at || record.expires_at <= nowIso) {
    throw new AppError(400, 'INVALID_TOKEN', 'Verification token is invalid or has expired.');
  }

  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE verification_tokens SET used_at = ? WHERE id = ?`, [nowIso, record.id]);
    await tx.execute(`UPDATE users SET email_verified = 1, updated_at = ? WHERE id = ?`, [
      nowIso,
      record.user_id,
    ]);
  });
}

export async function requestPasswordReset(
  db: DbClient,
  email: string
): Promise<{ simulatedResetToken: string | null }> {
  const cleanEmail = email.trim().toLowerCase();
  const user = await db.queryOne<{ id: string }>(
    `SELECT id FROM users WHERE email = ? AND status != 'DELETED'`,
    [cleanEmail]
  );
  if (!user) {
    // Do not leak email existence
    return { simulatedResetToken: null };
  }
  const rawToken = crypto.randomBytes(24).toString('hex');
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

  await db.execute(
    `INSERT INTO verification_tokens (id, user_id, token_hash, purpose, expires_at, created_at)
     VALUES (?, ?, ?, 'PASSWORD_RESET', ?, ?)`,
    [crypto.randomUUID(), user.id, hashToken(rawToken), expiresAt, nowIso]
  );

  return { simulatedResetToken: rawToken };
}

export async function confirmPasswordReset(
  db: DbClient,
  rawToken: string,
  newPassword: string,
  ipAddress: string
): Promise<void> {
  const tokenHash = hashToken(rawToken);
  const nowIso = new Date().toISOString();
  const record = await db.queryOne<{
    id: string;
    user_id: string;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT id, user_id, expires_at, used_at FROM verification_tokens
     WHERE token_hash = ? AND purpose = 'PASSWORD_RESET'`,
    [tokenHash]
  );

  if (!record || record.used_at || record.expires_at <= nowIso) {
    throw new AppError(400, 'INVALID_TOKEN', 'Password reset token is invalid or expired.');
  }

  const nextHash = hashPassword(newPassword);
  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE verification_tokens SET used_at = ? WHERE id = ?`, [nowIso, record.id]);
    await tx.execute(
      `UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
      [nextHash, nowIso, record.user_id]
    );
    await tx.execute(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`, [
      nowIso,
      record.user_id,
    ]);
    await tx.execute(
      `INSERT INTO notifications (id, user_id, category, title, message, is_read, created_at)
       VALUES (?, ?, 'SECURITY', 'Password Changed', 'Your password was reset and all previous active sessions were revoked.', 0, ?)`,
      [crypto.randomUUID(), record.user_id, nowIso]
    );
    await tx.execute(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
       VALUES (?, ?, 'CUSTOMER', 'PASSWORD_RESET_COMPLETED', 'user', ?, '{}', ?, ?)`,
      [crypto.randomUUID(), record.user_id, record.user_id, ipAddress, nowIso]
    );
  });
}

export async function isAdminClaimed(db: DbClient): Promise<boolean> {
  const admin = await db.queryOne<{ id: string }>(
    `SELECT id FROM users WHERE role = 'ADMIN' AND id != 'sys-clearing-treasury' AND status != 'DELETED'`
  );
  return Boolean(admin);
}

/**
 * One-time secure first-run Admin setup/claim (locks once claimed, or requires ADMIN_BOOTSTRAP_PASSCODE if configured).
 */
export async function claimInitialAdmin(
  db: DbClient,
  params: {
    fullName: string;
    email: string;
    password: string;
    passcode?: string;
    ipAddress: string;
    userAgent: string;
  }
): Promise<{ user: SafeUser; sessionToken: string; expiresAt: string }> {
  const cfg = getServerConfig();
  const alreadyClaimed = await isAdminClaimed(db);
  if (alreadyClaimed) {
    throw new AppError(403, 'ADMIN_ALREADY_CLAIMED', 'Initial administrator has already been configured.');
  }

  if (cfg.adminBootstrapPasscode) {
    const provided = (params.passcode || '').trim();
    const expectedBuf = Buffer.from(cfg.adminBootstrapPasscode);
    const providedBuf = Buffer.from(provided);
    if (
      expectedBuf.length !== providedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, providedBuf)
    ) {
      throw new AppError(403, 'INVALID_BOOTSTRAP_PASSCODE', 'Invalid server administrator bootstrap passcode.');
    }
  }

  const email = params.email.trim().toLowerCase();
  const existing = await db.queryOne<{ id: string }>(`SELECT id FROM users WHERE email = ?`, [email]);
  if (existing) {
    throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }

  const userId = crypto.randomUUID();
  const now = new Date().toISOString();
  const pwHash = hashPassword(params.password);

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO users (
        id, email, full_name, password_hash, role, status, email_verified,
        mfa_enabled, kyc_status, preferred_currency, preferred_language, preferred_theme,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', 1, 0, 'ADMIN_OPERATOR', 'USD', 'en', 'system', ?, ?)`,
      [userId, email, params.fullName.trim(), pwHash, now, now]
    );
    await tx.execute(
      `INSERT INTO notification_preferences (user_id, transfer_alerts, security_alerts, statement_alerts, email_digest, updated_at)
       VALUES (?, 1, 1, 1, 0, ?)`,
      [userId, now]
    );
    await tx.execute(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
       VALUES (?, ?, 'ADMIN', 'ADMIN_BOOTSTRAPPED', 'user', ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, userId, JSON.stringify({ email }), params.ipAddress, now]
    );
  });

  const { sessionToken, expiresAt } = await createSession(db, {
    userId,
    rememberDevice: false,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  const user = (await db.queryOne<UserRecord>(`SELECT * FROM users WHERE id = ?`, [userId]))!;
  return { user: toSafeUser(user), sessionToken, expiresAt };
}
