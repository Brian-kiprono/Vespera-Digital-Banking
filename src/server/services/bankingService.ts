import crypto from 'node:crypto';
import { jsPDF } from 'jspdf';
import type { DbClient } from '../db/client.ts';
import { AppError } from '../errors.ts';
import { formatMinorUnits, type SupportedCurrency } from '../../shared/currency.ts';
import type {
  BankAccountRow,
  LedgerEntryRow,
  LedgerTransactionRow,
} from './ledgerService.ts';
import { verifyLedgerIntegrity } from './ledgerService.ts';
import type { UserRole } from '../../shared/validation.ts';

export async function getUserAccounts(db: DbClient, userId: string): Promise<BankAccountRow[]> {
  return db.query<BankAccountRow>(
    `SELECT * FROM bank_accounts WHERE user_id = ? AND is_system = 0 ORDER BY created_at ASC`,
    [userId]
  );
}

export async function getUserAccountById(
  db: DbClient,
  userId: string,
  accountId: string
): Promise<BankAccountRow> {
  const account = await db.queryOne<BankAccountRow>(
    `SELECT * FROM bank_accounts WHERE id = ? AND is_system = 0`,
    [accountId]
  );
  if (!account) {
    throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Account not found.');
  }
  if (account.user_id !== userId) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this account.');
  }
  return account;
}

export async function createUserAccount(
  db: DbClient,
  userId: string,
  input: { displayName: string; accountType: 'CURRENT' | 'SAVINGS' | 'WALLET'; currency: SupportedCurrency },
  ipAddress: string
): Promise<BankAccountRow> {
  const countRow = await db.queryOne<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM bank_accounts WHERE user_id = ? AND is_system = 0`,
    [userId]
  );
  if (Number(countRow?.cnt ?? 0) >= 8) {
    throw new AppError(422, 'ACCOUNT_LIMIT_REACHED', 'Maximum of 8 simulated accounts per profile reached.');
  }

  const id = crypto.randomUUID();
  const last4 = String(crypto.randomInt(1000, 9999));
  const prefix = input.accountType === 'CURRENT' ? 'CUR' : input.accountType === 'SAVINGS' ? 'SAV' : 'WAL';
  const accountCode = `VSP-${prefix}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const maskedNumber = `VSP-••••-${last4}`;
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO bank_accounts (
        id, user_id, display_name, account_type, currency, masked_number, account_code,
        current_balance_minor, available_balance_minor, status, is_system, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 'ACTIVE', 0, ?, ?)`,
      [id, userId, input.displayName, input.accountType, input.currency, maskedNumber, accountCode, now, now]
    );
    await tx.execute(
      `INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
       VALUES (?, ?, 'CUSTOMER', 'ACCOUNT_CREATED', 'bank_account', ?, ?, ?, ?)`,
      [crypto.randomUUID(), userId, id, JSON.stringify({ accountType: input.accountType, currency: input.currency }), ipAddress, now]
    );
  });

  return getUserAccountById(db, userId, id);
}

export async function renameUserAccount(
  db: DbClient,
  userId: string,
  accountId: string,
  displayName: string
): Promise<BankAccountRow> {
  await getUserAccountById(db, userId, accountId);
  await db.execute(`UPDATE bank_accounts SET display_name = ?, updated_at = ? WHERE id = ?`, [
    displayName,
    new Date().toISOString(),
    accountId,
  ]);
  return getUserAccountById(db, userId, accountId);
}

export interface TransactionFilterParams {
  accountId?: string;
  search?: string;
  txType?: string;
  status?: string;
  category?: string;
  from?: string;
  to?: string;
  minAmountMinor?: number;
  maxAmountMinor?: number;
  sortBy?: 'created_at' | 'amount_minor';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export async function listUserTransactions(
  db: DbClient,
  userId: string,
  filters: TransactionFilterParams
): Promise<{
  items: Array<LedgerTransactionRow & { account_name: string; account_masked: string }>;
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
  const offset = (page - 1) * pageSize;

  const whereClauses: string[] = [
    `(t.user_id = ? OR a2.user_id = ?)`,
  ];
  const params: Array<string | number> = [userId, userId];

  if (filters.accountId) {
    whereClauses.push(`(t.primary_account_id = ? OR t.counterparty_account_id = ?)`);
    params.push(filters.accountId, filters.accountId);
  }
  if (filters.search) {
    whereClauses.push(`(LOWER(t.description) LIKE ? OR LOWER(t.reference) LIKE ? OR LOWER(t.category) LIKE ?)`);
    const q = `%${filters.search.toLowerCase()}%`;
    params.push(q, q, q);
  }
  if (filters.txType && filters.txType !== 'ALL') {
    whereClauses.push(`t.tx_type = ?`);
    params.push(filters.txType);
  }
  if (filters.status && filters.status !== 'ALL') {
    whereClauses.push(`t.status = ?`);
    params.push(filters.status);
  }
  if (filters.category && filters.category !== 'ALL') {
    whereClauses.push(`t.category = ?`);
    params.push(filters.category);
  }
  if (filters.from) {
    whereClauses.push(`t.created_at >= ?`);
    params.push(filters.from);
  }
  if (filters.to) {
    whereClauses.push(`t.created_at <= ?`);
    params.push(`${filters.to}T23:59:59.999Z`);
  }
  if (typeof filters.minAmountMinor === 'number') {
    whereClauses.push(`t.amount_minor >= ?`);
    params.push(filters.minAmountMinor);
  }
  if (typeof filters.maxAmountMinor === 'number') {
    whereClauses.push(`t.amount_minor <= ?`);
    params.push(filters.maxAmountMinor);
  }

  const whereSql = whereClauses.join(' AND ');
  const sortCol = filters.sortBy === 'amount_minor' ? 't.amount_minor' : 't.created_at';
  const sortDir = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';

  const countRow = await db.queryOne<{ total: number }>(
    `SELECT COUNT(*) AS total
     FROM ledger_transactions t
     JOIN bank_accounts a1 ON a1.id = t.primary_account_id
     LEFT JOIN bank_accounts a2 ON a2.id = t.counterparty_account_id
     WHERE ${whereSql}`,
    params
  );

  const items = await db.query<LedgerTransactionRow & { account_name: string; account_masked: string }>(
    `SELECT t.*, a1.display_name AS account_name, a1.masked_number AS account_masked
     FROM ledger_transactions t
     JOIN bank_accounts a1 ON a1.id = t.primary_account_id
     LEFT JOIN bank_accounts a2 ON a2.id = t.counterparty_account_id
     WHERE ${whereSql}
     ORDER BY ${sortCol} ${sortDir}
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  return {
    items,
    total: Number(countRow?.total ?? 0),
    page,
    pageSize,
  };
}

export async function getTransactionDetail(
  db: DbClient,
  userId: string,
  userRole: UserRole,
  txId: string
): Promise<{
  transaction: LedgerTransactionRow;
  entries: Array<LedgerEntryRow & { account_name: string; masked_number: string; is_system: number }>;
}> {
  const tx = await db.queryOne<LedgerTransactionRow>(
    `SELECT * FROM ledger_transactions WHERE id = ?`,
    [txId]
  );
  if (!tx) {
    throw new AppError(404, 'TX_NOT_FOUND', 'Transaction not found.');
  }

  // Ownership check unless ADMIN/SUPPORT
  if (userRole === 'CUSTOMER' && tx.user_id !== userId) {
    const counterparty = tx.counterparty_account_id
      ? await db.queryOne<{ user_id: string }>(`SELECT user_id FROM bank_accounts WHERE id = ?`, [
          tx.counterparty_account_id,
        ])
      : null;
    if (!counterparty || counterparty.user_id !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view this transaction.');
    }
  }

  const entries = await db.query<
    LedgerEntryRow & { account_name: string; masked_number: string; is_system: number }
  >(
    `SELECT e.*, a.display_name AS account_name, a.masked_number, a.is_system
     FROM ledger_entries e
     JOIN bank_accounts a ON a.id = e.account_id
     WHERE e.ledger_tx_id = ?
     ORDER BY e.entry_type ASC`,
    [tx.id]
  );

  return { transaction: tx, entries };
}

export async function getAnalyticsSummary(
  db: DbClient,
  userId: string,
  days = 90,
  currency: SupportedCurrency = 'USD'
) {
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - days);
  const sinceIso = since.toISOString();

  const prevSince = new Date();
  prevSince.setUTCDate(prevSince.getUTCDate() - days * 2);
  const prevSinceIso = prevSince.toISOString();

  // Only completed transactions for selected currency (never count FAILED/CANCELLED/PENDING as settled flow)
  const completedRows = await db.query<LedgerTransactionRow>(
    `SELECT * FROM ledger_transactions
     WHERE user_id = ? AND currency = ? AND status = 'COMPLETED' AND created_at >= ?
     ORDER BY created_at ASC`,
    [userId, currency, prevSinceIso]
  );

  const pendingRow = await db.queryOne<{ pending_count: number; pending_total: number }>(
    `SELECT COUNT(*) AS pending_count, COALESCE(SUM(amount_minor), 0) AS pending_total
     FROM ledger_transactions
     WHERE user_id = ? AND currency = ? AND status IN ('PENDING', 'PROCESSING')`,
    [userId, currency]
  );

  let totalIncomeMinor = 0;
  let totalExpenseMinor = 0;
  let totalTransfersMinor = 0;
  let prevIncomeMinor = 0;
  let prevExpenseMinor = 0;

  const categoryMap = new Map<string, number>();
  const monthlyMap = new Map<string, { month: string; incomeMinor: number; expenseMinor: number }>();

  for (const tx of completedRows) {
    const inCurrentWindow = tx.created_at >= sinceIso;
    const isIncome = tx.tx_type === 'DEPOSIT_SIM' || tx.tx_type === 'REFUND';
    const isExpense = tx.tx_type === 'PAYMENT_SIM' || tx.tx_type === 'WITHDRAWAL_SIM';
    const isTransfer = tx.tx_type === 'INTERNAL_TRANSFER';

    if (inCurrentWindow) {
      if (isIncome) totalIncomeMinor += Number(tx.amount_minor);
      if (isExpense) {
        totalExpenseMinor += Number(tx.amount_minor);
        categoryMap.set(tx.category, (categoryMap.get(tx.category) ?? 0) + Number(tx.amount_minor));
      }
      if (isTransfer) totalTransfersMinor += Number(tx.amount_minor);

      const monthKey = tx.created_at.slice(0, 7); // YYYY-MM
      const bucket = monthlyMap.get(monthKey) ?? { month: monthKey, incomeMinor: 0, expenseMinor: 0 };
      if (isIncome) bucket.incomeMinor += Number(tx.amount_minor);
      if (isExpense) bucket.expenseMinor += Number(tx.amount_minor);
      monthlyMap.set(monthKey, bucket);
    } else {
      if (isIncome) prevIncomeMinor += Number(tx.amount_minor);
      if (isExpense) prevExpenseMinor += Number(tx.amount_minor);
    }
  }

  // Balance trend from user's ledger entries
  const balanceTrendRows = await db.query<{
    day: string;
    net_delta: number;
  }>(
    `SELECT substr(e.created_at, 1, 10) AS day,
       SUM(CASE WHEN e.entry_type = 'CREDIT' THEN e.amount_minor ELSE -e.amount_minor END) AS net_delta
     FROM ledger_entries e
     JOIN bank_accounts a ON a.id = e.account_id
     WHERE a.user_id = ? AND a.is_system = 0 AND a.currency = ?
     GROUP BY substr(e.created_at, 1, 10)
     ORDER BY day ASC`,
    [userId, currency]
  );

  let runningBalance = 0;
  const balanceTrend: Array<{ date: string; balanceMinor: number }> = [];
  for (const row of balanceTrendRows) {
    runningBalance += Number(row.net_delta);
    if (row.day >= sinceIso.slice(0, 10)) {
      balanceTrend.push({ date: row.day, balanceMinor: runningBalance });
    }
  }

  const byCategory = Array.from(categoryMap.entries())
    .map(([category, amountMinor]) => ({ category, amountMinor }))
    .sort((a, b) => b.amountMinor - a.amountMinor);

  const monthlyCashFlow = Array.from(monthlyMap.values()).sort((a, b) =>
    a.month.localeCompare(b.month)
  );

  return {
    currency,
    days,
    totalIncomeMinor,
    totalExpenseMinor,
    totalTransfersMinor,
    netCashFlowMinor: totalIncomeMinor - totalExpenseMinor,
    previousPeriodIncomeMinor: prevIncomeMinor,
    previousPeriodExpenseMinor: prevExpenseMinor,
    pendingCount: Number(pendingRow?.pending_count ?? 0),
    pendingAmountMinor: Number(pendingRow?.pending_total ?? 0),
    byCategory,
    monthlyCashFlow,
    balanceTrend,
  };
}

export interface StatementData {
  account: BankAccountRow;
  fromDate: string;
  toDate: string;
  openingBalanceMinor: number;
  closingBalanceMinor: number;
  totalCreditsMinor: number;
  totalDebitsMinor: number;
  generatedAt: string;
  ownerName: string;
  entries: Array<{
    createdAt: string;
    reference: string;
    description: string;
    category: string;
    entryType: 'DEBIT' | 'CREDIT';
    amountMinor: number;
    balanceAfterMinor: number;
  }>;
}

export async function generateStatementData(
  db: DbClient,
  userId: string,
  ownerName: string,
  accountId: string,
  fromDate: string,
  toDate: string
): Promise<StatementData> {
  const account = await getUserAccountById(db, userId, accountId);
  const fromIso = `${fromDate}T00:00:00.000Z`;
  const toIso = `${toDate}T23:59:59.999Z`;

  const priorRow = await db.queryOne<{ prior_net: number }>(
    `SELECT COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount_minor ELSE -amount_minor END), 0) AS prior_net
     FROM ledger_entries
     WHERE account_id = ? AND created_at < ?`,
    [account.id, fromIso]
  );

  const entries = await db.query<{
    created_at: string;
    reference: string;
    description: string;
    category: string;
    entry_type: 'DEBIT' | 'CREDIT';
    amount_minor: number;
    balance_after_minor: number;
  }>(
    `SELECT e.created_at, t.reference, t.description, t.category, e.entry_type, e.amount_minor, e.balance_after_minor
     FROM ledger_entries e
     JOIN ledger_transactions t ON t.id = e.ledger_tx_id
     WHERE e.account_id = ? AND e.created_at >= ? AND e.created_at <= ?
     ORDER BY e.created_at ASC`,
    [account.id, fromIso, toIso]
  );

  const openingBalanceMinor = Number(priorRow?.prior_net ?? 0);
  let totalCreditsMinor = 0;
  let totalDebitsMinor = 0;

  for (const e of entries) {
    if (e.entry_type === 'CREDIT') totalCreditsMinor += Number(e.amount_minor);
    else totalDebitsMinor += Number(e.amount_minor);
  }

  const closingBalanceMinor = openingBalanceMinor + totalCreditsMinor - totalDebitsMinor;

  return {
    account,
    fromDate,
    toDate,
    openingBalanceMinor,
    closingBalanceMinor,
    totalCreditsMinor,
    totalDebitsMinor,
    generatedAt: new Date().toISOString(),
    ownerName,
    entries: entries.map((e) => ({
      createdAt: e.created_at,
      reference: e.reference,
      description: e.description,
      category: e.category,
      entryType: e.entry_type,
      amountMinor: Number(e.amount_minor),
      balanceAfterMinor: Number(e.balance_after_minor),
    })),
  };
}

export function renderStatementPdf(stmt: StatementData): Buffer {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const currency = stmt.account.currency;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('VESPERA DIGITAL BANKING', 40, 48);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(120, 40, 40);
  doc.text('DEMONSTRATION RECORD — SIMULATED ACCOUNT STATEMENT (NOT A REGULATED BANK)', 40, 66);

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(10);
  doc.text(`Account Holder: ${stmt.ownerName}`, 40, 96);
  doc.text(`Account: ${stmt.account.display_name} (${stmt.account.masked_number})`, 40, 112);
  doc.text(`Account Type: ${stmt.account.account_type} · Currency: ${currency}`, 40, 128);
  doc.text(`Statement Period: ${stmt.fromDate} to ${stmt.toDate}`, 360, 96);
  doc.text(`Generated: ${stmt.generatedAt.slice(0, 19).replace('T', ' ')} UTC`, 360, 112);

  // Summary box
  doc.setDrawColor(203, 213, 225);
  doc.rect(40, 148, 515, 56);
  doc.setFont('helvetica', 'bold');
  doc.text('Opening Balance', 54, 168);
  doc.text('Total Credits', 184, 168);
  doc.text('Total Debits', 314, 168);
  doc.text('Closing Balance', 434, 168);

  doc.setFont('helvetica', 'normal');
  doc.text(formatMinorUnits(stmt.openingBalanceMinor, currency), 54, 188);
  doc.text(formatMinorUnits(stmt.totalCreditsMinor, currency), 184, 188);
  doc.text(formatMinorUnits(stmt.totalDebitsMinor, currency), 314, 188);
  doc.text(formatMinorUnits(stmt.closingBalanceMinor, currency), 434, 188);

  // Table headers
  let y = 232;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('Date', 40, y);
  doc.text('Reference', 105, y);
  doc.text('Description', 205, y);
  doc.text('Type', 385, y);
  doc.text('Amount', 430, y);
  doc.text('Balance', 498, y);
  doc.line(40, y + 5, 555, y + 5);
  y += 20;

  doc.setFont('helvetica', 'normal');
  for (const row of stmt.entries) {
    if (y > 760) {
      doc.addPage();
      y = 50;
    }
    doc.text(row.createdAt.slice(0, 10), 40, y);
    doc.text(row.reference.slice(0, 18), 105, y);
    doc.text(row.description.slice(0, 34), 205, y);
    doc.text(row.entryType, 385, y);
    doc.text(
      formatMinorUnits(row.entryType === 'CREDIT' ? row.amountMinor : -row.amountMinor, currency, {
        showSign: true,
      }),
      430,
      y
    );
    doc.text(formatMinorUnits(row.balanceAfterMinor, currency), 498, y);
    y += 16;
  }

  if (stmt.entries.length === 0) {
    doc.text('No settled ledger entries recorded in this period.', 40, y);
  }

  const arrayBuf = doc.output('arraybuffer');
  return Buffer.from(arrayBuf);
}

export function renderStatementCsv(stmt: StatementData): string {
  const esc = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const lines = [
    ['Notice', 'DEMONSTRATION RECORD - SIMULATED BANKING STATEMENT'].map(esc).join(','),
    ['Account', `${stmt.account.display_name} (${stmt.account.masked_number})`, 'Currency', stmt.account.currency]
      .map(esc)
      .join(','),
    [
      'Opening Balance',
      formatMinorUnits(stmt.openingBalanceMinor, stmt.account.currency),
      'Closing Balance',
      formatMinorUnits(stmt.closingBalanceMinor, stmt.account.currency),
    ]
      .map(esc)
      .join(','),
    '',
    ['Date', 'Reference', 'Description', 'Category', 'Entry Type', 'Amount (Minor)', 'Balance After (Minor)']
      .map(esc)
      .join(','),
  ];

  for (const e of stmt.entries) {
    lines.push(
      [
        e.createdAt,
        e.reference,
        e.description,
        e.category,
        e.entryType,
        String(e.amountMinor),
        String(e.balanceAfterMinor),
      ]
        .map(esc)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

export async function getAdminAnalyticsAndHealth(db: DbClient, callerRole: UserRole) {
  const [userStats, txStats, ledgerIntegrity, recentAudit] = await Promise.all([
    db.queryOne<{ total_users: number; active_users: number; restricted_users: number }>(
      `SELECT
         COUNT(*) AS total_users,
         SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END) AS active_users,
         SUM(CASE WHEN status IN ('RESTRICTED', 'SUSPENDED') THEN 1 ELSE 0 END) AS restricted_users
       FROM users WHERE id != 'sys-clearing-treasury'`
    ),
    db.queryOne<{ total_tx: number; completed_tx: number; failed_tx: number; reversed_tx: number }>(
      `SELECT
         COUNT(*) AS total_tx,
         SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed_tx,
         SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed_tx,
         SUM(CASE WHEN status = 'REVERSED' THEN 1 ELSE 0 END) AS reversed_tx
       FROM ledger_transactions`
    ),
    verifyLedgerIntegrity(db),
    db.query(
      `SELECT id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at
       FROM audit_logs ORDER BY created_at DESC LIMIT 30`
    ),
  ]);

  return {
    callerRole,
    userStats: {
      totalUsers: Number(userStats?.total_users ?? 0),
      activeUsers: Number(userStats?.active_users ?? 0),
      restrictedUsers: Number(userStats?.restricted_users ?? 0),
    },
    txStats: {
      totalTx: Number(txStats?.total_tx ?? 0),
      completedTx: Number(txStats?.completed_tx ?? 0),
      failedTx: Number(txStats?.failed_tx ?? 0),
      reversedTx: Number(txStats?.reversed_tx ?? 0),
    },
    ledgerIntegrity,
    recentAudit,
  };
}
