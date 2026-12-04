import crypto from 'node:crypto';
import type { DbClient } from './client.ts';
import { runMigrations } from './migrate.ts';
import {
  executeDepositSimulation,
  executeWithdrawalOrPaymentSimulation,
} from '../services/ledgerService.ts';
import type { TransactionCategory } from '../../shared/validation.ts';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString();
}

/**
 * Seeds realistic synthetic demonstration customer accounts and ledger transactions.
 * Note: Administrator credentials are NEVER seeded with hardcoded passwords.
 * Admin access uses ADMIN_BOOTSTRAP_PASSCODE or the first-run Admin Claim workflow.
 */
export async function seedDemoData(db: DbClient): Promise<void> {
  await runMigrations(db);

  const demoEmail = 'alex.mercer@vespera.demo';
  const existing = await db.queryOne<{ id: string }>(
    `SELECT id FROM users WHERE email = ?`,
    [demoEmail]
  );
  if (existing) return;

  const now = new Date().toISOString();
  const userId = 'demo-customer-alex';
  // Demo customer password is only for the clearly-labeled non-privileged Customer Demo account
  const demoPasswordHash = hashPassword('VesperaDemo#2026');

  await db.execute(
    `INSERT INTO users (
      id, email, full_name, password_hash, role, status, email_verified,
      mfa_enabled, kyc_status, preferred_currency, preferred_language, preferred_theme,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'CUSTOMER', 'ACTIVE', 1, 0, 'SIMULATED_UNVERIFIED', 'USD', 'en', 'system', ?, ?)`,
    [userId, demoEmail, 'Alex Mercer', demoPasswordHash, daysAgoIso(95), now]
  );

  await db.execute(
    `INSERT INTO notification_preferences (user_id, transfer_alerts, security_alerts, statement_alerts, email_digest, updated_at)
     VALUES (?, 1, 1, 1, 0, ?)`,
    [userId, now]
  );

  const checkingId = 'acc-demo-current-usd';
  const savingsId = 'acc-demo-savings-usd';
  const walletId = 'acc-demo-wallet-eur';

  await db.execute(
    `INSERT INTO bank_accounts (
      id, user_id, display_name, account_type, currency, masked_number, account_code,
      current_balance_minor, available_balance_minor, status, is_system, created_at, updated_at
    ) VALUES
      (?, ?, 'Primary Current', 'CURRENT', 'USD', 'VSP-••••-4821', 'VSP-CUR-904821', 0, 0, 'ACTIVE', 0, ?, ?),
      (?, ?, 'Reserve Savings', 'SAVINGS', 'USD', 'VSP-••••-7104', 'VSP-SAV-317104', 0, 0, 'ACTIVE', 0, ?, ?),
      (?, ?, 'Euro Travel Wallet', 'WALLET', 'EUR', 'VSP-••••-2290', 'VSP-WAL-552290', 0, 0, 'ACTIVE', 0, ?, ?)`,
    [
      checkingId, userId, daysAgoIso(90), now,
      savingsId, userId, daysAgoIso(90), now,
      walletId, userId, daysAgoIso(60), now,
    ]
  );

  // Seed balanced double-entry deposits & spending over the past 90 days
  const deposits: Array<{
    accountId: string;
    amountMinor: number;
    description: string;
    category: TransactionCategory;
    daysAgo: number;
  }> = [
    { accountId: checkingId, amountMinor: 6850_00, description: 'Simulated Payroll Credit — Northstar Systems', category: 'Income', daysAgo: 84 },
    { accountId: checkingId, amountMinor: 6850_00, description: 'Simulated Payroll Credit — Northstar Systems', category: 'Income', daysAgo: 54 },
    { accountId: checkingId, amountMinor: 6850_00, description: 'Simulated Payroll Credit — Northstar Systems', category: 'Income', daysAgo: 24 },
    { accountId: checkingId, amountMinor: 1240_00, description: 'Simulated Freelance Retainer Settlement', category: 'Income', daysAgo: 10 },
    { accountId: savingsId, amountMinor: 14500_00, description: 'Simulated Initial Reserve Funding', category: 'Income', daysAgo: 88 },
    { accountId: savingsId, amountMinor: 1200_00, description: 'Simulated Monthly Reserve Top-up', category: 'Income', daysAgo: 18 },
    { accountId: walletId, amountMinor: 2400_00, description: 'Simulated Euro Travel Allocation', category: 'Income', daysAgo: 55 },
  ];

  for (let i = 0; i < deposits.length; i++) {
    const d = deposits[i];
    await executeDepositSimulation(db, {
      userId,
      userRole: 'CUSTOMER',
      accountId: d.accountId,
      amountMinor: d.amountMinor,
      description: d.description,
      category: d.category,
      idempotencyKey: `seed-deposit-${i}`,
      ipAddress: '127.0.0.1',
      createdAtOverride: daysAgoIso(d.daysAgo),
    });
  }

  const expenses: Array<{
    accountId: string;
    amountMinor: number;
    description: string;
    category: TransactionCategory;
    daysAgo: number;
  }> = [
    { accountId: checkingId, amountMinor: 2150_00, description: 'Harborview Apartments — Monthly Lease (Sim)', category: 'Housing', daysAgo: 80 },
    { accountId: checkingId, amountMinor: 2150_00, description: 'Harborview Apartments — Monthly Lease (Sim)', category: 'Housing', daysAgo: 50 },
    { accountId: checkingId, amountMinor: 2150_00, description: 'Harborview Apartments — Monthly Lease (Sim)', category: 'Housing', daysAgo: 20 },
    { accountId: checkingId, amountMinor: 164_50, description: 'Metro Grid Electric & Fiber (Sim)', category: 'Utilities', daysAgo: 46 },
    { accountId: checkingId, amountMinor: 172_80, description: 'Metro Grid Electric & Fiber (Sim)', category: 'Utilities', daysAgo: 16 },
    { accountId: checkingId, amountMinor: 128_40, description: 'FreshMarket Groceries (Sim)', category: 'Food', daysAgo: 38 },
    { accountId: checkingId, amountMinor: 94_20, description: 'Kestrel Coffee & Roasters (Sim)', category: 'Food', daysAgo: 14 },
    { accountId: checkingId, amountMinor: 146_75, description: 'FreshMarket Groceries (Sim)', category: 'Food', daysAgo: 5 },
    { accountId: checkingId, amountMinor: 78_00, description: 'City Transit & Rail Pass (Sim)', category: 'Transport', daysAgo: 28 },
    { accountId: checkingId, amountMinor: 64_90, description: 'City Transit & Rail Pass (Sim)', category: 'Transport', daysAgo: 7 },
    { accountId: checkingId, amountMinor: 312_00, description: 'Nordic Workspace Gear (Sim)', category: 'Shopping', daysAgo: 22 },
    { accountId: checkingId, amountMinor: 89_00, description: 'ClearView Dental Wellness (Sim)', category: 'Healthcare', daysAgo: 12 },
    { accountId: checkingId, amountMinor: 42_00, description: 'Meridian Streaming & Press (Sim)', category: 'Entertainment', daysAgo: 4 },
    { accountId: checkingId, amountMinor: 249_00, description: 'Oriel Systems Engineering Course (Sim)', category: 'Education', daysAgo: 9 },
    { accountId: walletId, amountMinor: 385_00, description: 'Lisbon Boutique Stay Deposit (Sim)', category: 'Housing', daysAgo: 15 },
  ];

  for (let i = 0; i < expenses.length; i++) {
    const e = expenses[i];
    await executeWithdrawalOrPaymentSimulation(db, {
      userId,
      userRole: 'CUSTOMER',
      accountId: e.accountId,
      txType: 'PAYMENT_SIM',
      amountMinor: e.amountMinor,
      description: e.description,
      category: e.category,
      idempotencyKey: `seed-expense-${i}`,
      ipAddress: '127.0.0.1',
      createdAtOverride: daysAgoIso(e.daysAgo),
    });
  }

  // Seed second simulated customer so internal beneficiary transfers can be tested realistically
  const recipientId = 'demo-customer-elena';
  await db.execute(
    `INSERT INTO users (
      id, email, full_name, password_hash, role, status, email_verified,
      mfa_enabled, kyc_status, preferred_currency, preferred_language, preferred_theme,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'CUSTOMER', 'ACTIVE', 1, 0, 'SIMULATED_UNVERIFIED', 'USD', 'en', 'system', ?, ?)`,
    [recipientId, 'elena.vance@vespera.demo', 'Elena Vance', hashPassword('VesperaDemo#2026'), daysAgoIso(60), now]
  );

  await db.execute(
    `INSERT INTO notification_preferences (user_id, transfer_alerts, security_alerts, statement_alerts, email_digest, updated_at)
     VALUES (?, 1, 1, 1, 0, ?)`,
    [recipientId, now]
  );

  const elenaCheckingId = 'acc-demo-elena-usd';
  await db.execute(
    `INSERT INTO bank_accounts (
      id, user_id, display_name, account_type, currency, masked_number, account_code,
      current_balance_minor, available_balance_minor, status, is_system, created_at, updated_at
    ) VALUES (?, ?, 'Elena Operating Account', 'CURRENT', 'USD', 'VSP-••••-8832', 'VSP-CUR-448832', 0, 0, 'ACTIVE', 0, ?, ?)`,
    [elenaCheckingId, recipientId, daysAgoIso(60), now]
  );

  await executeDepositSimulation(db, {
    userId: recipientId,
    userRole: 'CUSTOMER',
    accountId: elenaCheckingId,
    amountMinor: 3200_00,
    description: 'Simulated Opening Balance',
    category: 'Income',
    idempotencyKey: 'seed-elena-open',
    ipAddress: '127.0.0.1',
    createdAtOverride: daysAgoIso(45),
  });

  // Beneficiaries for Alex
  await db.execute(
    `INSERT INTO beneficiaries (
      id, user_id, display_name, beneficiary_type, target_account_id,
      masked_account, provider_name, currency, verification_status, created_at, updated_at
    ) VALUES
      (?, ?, 'Elena Vance (Vespera Internal)', 'INTERNAL_SIMULATED', ?, 'VSP-••••-8832', 'Vespera Simulation Network', 'USD', 'SIMULATED_INTERNAL', ?, ?),
      (?, ?, 'Harborview Property Management', 'EXTERNAL_PLACEHOLDER', NULL, 'EXT-••••-3109', 'External Bank (Provider Required)', 'USD', 'UNVERIFIED', ?, ?),
      (?, ?, 'Northstar Cloud Services', 'EXTERNAL_PLACEHOLDER', NULL, 'EXT-••••-9420', 'External ACH (Provider Required)', 'USD', 'UNVERIFIED', ?, ?)`,
    [
      'ben-demo-1', userId, elenaCheckingId, daysAgoIso(40), now,
      'ben-demo-2', userId, daysAgoIso(35), now,
      'ben-demo-3', userId, daysAgoIso(20), now,
    ]
  );

  // Virtual simulated debit cards (no real PAN, no CVV)
  await db.execute(
    `INSERT INTO cards (
      id, user_id, account_id, card_label, cardholder_name, masked_pan, last4,
      expiry_month, expiry_year, brand, status, daily_limit_minor, monthly_limit_minor, created_at, updated_at
    ) VALUES
      (?, ?, ?, 'Everyday Virtual Debit', 'ALEX MERCER', '4000 •••• •••• 4821', '4821', 11, 2029, 'Vespera Virtual Debit', 'ACTIVE', 2500_00, 12000_00, ?, ?),
      (?, ?, ?, 'Travel Euro Virtual Card', 'ALEX MERCER', '4000 •••• •••• 2290', '2290', 8, 2028, 'Vespera Virtual Debit', 'ACTIVE', 1500_00, 6000_00, ?, ?)`,
    [
      'card-demo-1', userId, checkingId, daysAgoIso(85), now,
      'card-demo-2', userId, walletId, daysAgoIso(55), now,
    ]
  );
}
