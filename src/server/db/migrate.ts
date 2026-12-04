import type { DbClient } from './client.ts';
import { SUPPORTED_CURRENCIES } from '../../shared/currency.ts';

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'CUSTOMER' CHECK (role IN ('CUSTOMER', 'SUPPORT', 'ADMIN')),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RESTRICTED', 'SUSPENDED', 'DELETED')),
    email_verified INTEGER NOT NULL DEFAULT 0,
    mfa_enabled INTEGER NOT NULL DEFAULT 0,
    mfa_secret TEXT,
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT,
    kyc_status TEXT NOT NULL DEFAULT 'SIMULATED_UNVERIFIED',
    avatar_path TEXT,
    preferred_currency TEXT NOT NULL DEFAULT 'USD',
    preferred_language TEXT NOT NULL DEFAULT 'en',
    preferred_theme TEXT NOT NULL DEFAULT 'system',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    device_label TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    remember_device INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL,
    last_active_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS verification_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    purpose TEXT NOT NULL CHECK (purpose IN ('EMAIL_VERIFICATION', 'PASSWORD_RESET')),
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS login_events (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    email_attempted TEXT NOT NULL,
    success INTEGER NOT NULL,
    ip_address TEXT NOT NULL,
    user_agent TEXT NOT NULL,
    failure_reason TEXT,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS bank_accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    account_type TEXT NOT NULL CHECK (account_type IN ('CURRENT', 'SAVINGS', 'WALLET', 'SYSTEM_CLEARING')),
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP', 'KES')),
    masked_number TEXT NOT NULL,
    account_code TEXT NOT NULL UNIQUE,
    current_balance_minor INTEGER NOT NULL DEFAULT 0,
    available_balance_minor INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED')),
    is_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (is_system = 1 OR (current_balance_minor >= 0 AND available_balance_minor >= 0))
  )`,

  `CREATE TABLE IF NOT EXISTS ledger_transactions (
    id TEXT PRIMARY KEY,
    reference TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id),
    primary_account_id TEXT NOT NULL REFERENCES bank_accounts(id),
    counterparty_account_id TEXT REFERENCES bank_accounts(id),
    tx_type TEXT NOT NULL CHECK (tx_type IN ('DEPOSIT_SIM', 'WITHDRAWAL_SIM', 'INTERNAL_TRANSFER', 'PAYMENT_SIM', 'REFUND', 'REVERSAL')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP', 'KES')),
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED', 'REVERSED')),
    related_tx_id TEXT REFERENCES ledger_transactions(id),
    idempotency_key TEXT,
    metadata_json TEXT,
    created_at TEXT NOT NULL,
    processed_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS ledger_entries (
    id TEXT PRIMARY KEY,
    ledger_tx_id TEXT NOT NULL REFERENCES ledger_transactions(id),
    account_id TEXT NOT NULL REFERENCES bank_accounts(id),
    entry_type TEXT NOT NULL CHECK (entry_type IN ('DEBIT', 'CREDIT')),
    amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP', 'KES')),
    balance_after_minor INTEGER NOT NULL,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS idempotency_keys (
    idempotency_key TEXT NOT NULL,
    user_id TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    response_status INTEGER NOT NULL,
    response_body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, endpoint, idempotency_key)
  )`,

  `CREATE TABLE IF NOT EXISTS beneficiaries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    beneficiary_type TEXT NOT NULL CHECK (beneficiary_type IN ('INTERNAL_SIMULATED', 'EXTERNAL_PLACEHOLDER')),
    target_account_id TEXT REFERENCES bank_accounts(id) ON DELETE SET NULL,
    masked_account TEXT NOT NULL,
    provider_name TEXT NOT NULL,
    currency TEXT NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP', 'KES')),
    verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN ('SIMULATED_INTERNAL', 'UNVERIFIED')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS cards (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
    card_label TEXT NOT NULL,
    cardholder_name TEXT NOT NULL,
    masked_pan TEXT NOT NULL,
    last4 TEXT NOT NULL,
    expiry_month INTEGER NOT NULL CHECK (expiry_month BETWEEN 1 AND 12),
    expiry_year INTEGER NOT NULL,
    brand TEXT NOT NULL DEFAULT 'Vespera Virtual Debit',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'FROZEN')),
    daily_limit_minor INTEGER NOT NULL CHECK (daily_limit_minor > 0),
    monthly_limit_minor INTEGER NOT NULL CHECK (monthly_limit_minor > 0),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK (category IN ('TRANSFER', 'SECURITY', 'TRANSACTION', 'ACCOUNT')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    transfer_alerts INTEGER NOT NULL DEFAULT 1,
    security_alerts INTEGER NOT NULL DEFAULT 1,
    statement_alerts INTEGER NOT NULL DEFAULT 1,
    email_digest INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT,
    details_json TEXT,
    ip_address TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS system_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,

  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_bank_accounts_user ON bank_accounts(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_tx_user_created ON ledger_transactions(user_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_tx_primary ON ledger_transactions(primary_account_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON ledger_entries(ledger_tx_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ledger_entries_account ON ledger_entries(account_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at)`
];

export async function runMigrations(db: DbClient): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await db.execute(stmt);
  }

  // Ensure system user and per-currency clearing contra accounts exist for double-entry balancing
  const now = new Date().toISOString();
  const sysUser = await db.queryOne<{ id: string }>(
    `SELECT id FROM users WHERE id = ?`,
    ['sys-clearing-treasury']
  );

  if (!sysUser) {
    await db.execute(
      `INSERT INTO users (id, email, full_name, password_hash, role, status, email_verified, kyc_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE', 1, 'SYSTEM_CLEARING', ?, ?)`,
      [
        'sys-clearing-treasury',
        'clearing@internal.vespera.local',
        'Vespera Simulated Clearing Treasury',
        'LOCKED_SYSTEM_ACCOUNT',
        now,
        now,
      ]
    );
  }

  for (const currency of SUPPORTED_CURRENCIES) {
    const accountId = `sys-clearing-${currency.toLowerCase()}`;
    const existing = await db.queryOne<{ id: string }>(
      `SELECT id FROM bank_accounts WHERE id = ?`,
      [accountId]
    );
    if (!existing) {
      await db.execute(
        `INSERT INTO bank_accounts (
          id, user_id, display_name, account_type, currency, masked_number, account_code,
          current_balance_minor, available_balance_minor, status, is_system, created_at, updated_at
        ) VALUES (?, ?, ?, 'SYSTEM_CLEARING', ?, ?, ?, 0, 0, 'ACTIVE', 1, ?, ?)`,
        [
          accountId,
          'sys-clearing-treasury',
          `Simulated Clearing (${currency})`,
          currency,
          `SYS-••••-${currency}`,
          `SYS-CLR-${currency}`,
          now,
          now,
        ]
      );
    }
  }
}
