import crypto from 'node:crypto';
import type { DbClient, DbExecutor } from '../db/client.ts';
import { AppError } from '../errors.ts';
import type { SupportedCurrency } from '../../shared/currency.ts';
import type { TransactionCategory } from '../../shared/validation.ts';

export interface BankAccountRow {
  id: string;
  user_id: string;
  display_name: string;
  account_type: string;
  currency: SupportedCurrency;
  masked_number: string;
  account_code: string;
  current_balance_minor: number;
  available_balance_minor: number;
  status: string;
  is_system: number;
  created_at: string;
  updated_at: string;
}

export interface LedgerTransactionRow {
  id: string;
  reference: string;
  user_id: string;
  primary_account_id: string;
  counterparty_account_id: string | null;
  tx_type: string;
  amount_minor: number;
  currency: SupportedCurrency;
  description: string;
  category: string;
  status: string;
  related_tx_id: string | null;
  idempotency_key: string | null;
  metadata_json: string | null;
  created_at: string;
  processed_at: string | null;
}

export interface LedgerEntryRow {
  id: string;
  ledger_tx_id: string;
  account_id: string;
  entry_type: 'DEBIT' | 'CREDIT';
  amount_minor: number;
  currency: SupportedCurrency;
  balance_after_minor: number;
  created_at: string;
}

export interface LedgerIntegrityReport {
  balanced: boolean;
  totalJournalsChecked: number;
  unbalancedJournalIds: string[];
  accountDiscrepancies: Array<{
    accountId: string;
    storedBalance: number;
    ledgerDerivedBalance: number;
  }>;
  negativeCustomerAccounts: string[];
  globalDebitMinor: number;
  globalCreditMinor: number;
  checkedAt: string;
}

function makeReference(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `TXN-${datePart}-${randPart}`;
}

function hashRequest(payload: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');
}

async function checkIdempotency(
  tx: DbExecutor,
  userId: string,
  endpoint: string,
  idempotencyKey: string,
  requestPayload: unknown
): Promise<{ hit: true; body: Record<string, unknown> } | { hit: false; requestHash: string }> {
  const requestHash = hashRequest(requestPayload);
  const existing = await tx.queryOne<{
    request_hash: string;
    response_body: string;
  }>(
    `SELECT request_hash, response_body FROM idempotency_keys
     WHERE user_id = ? AND endpoint = ? AND idempotency_key = ?`,
    [userId, endpoint, idempotencyKey]
  );

  if (!existing) {
    return { hit: false, requestHash };
  }

  if (existing.request_hash !== requestHash) {
    throw new AppError(
      409,
      'IDEMPOTENCY_CONFLICT',
      'Idempotency key was already used with a different transaction payload.'
    );
  }

  return {
    hit: true,
    body: JSON.parse(existing.response_body) as Record<string, unknown>,
  };
}

async function saveIdempotency(
  tx: DbExecutor,
  userId: string,
  endpoint: string,
  idempotencyKey: string,
  requestHash: string,
  responseStatus: number,
  body: Record<string, unknown>,
  now: string
): Promise<void> {
  await tx.execute(
    `INSERT INTO idempotency_keys (
      idempotency_key, user_id, endpoint, request_hash, response_status, response_body, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [idempotencyKey, userId, endpoint, requestHash, responseStatus, JSON.stringify(body), now]
  );
}

async function assertJournalBalanced(tx: DbExecutor, ledgerTxId: string): Promise<void> {
  const totals = await tx.queryOne<{ debits: number; credits: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN entry_type = 'DEBIT' THEN amount_minor ELSE 0 END), 0) AS debits,
       COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount_minor ELSE 0 END), 0) AS credits
     FROM ledger_entries
     WHERE ledger_tx_id = ?`,
    [ledgerTxId]
  );

  if (!totals || Number(totals.debits) !== Number(totals.credits) || Number(totals.debits) <= 0) {
    throw new AppError(
      500,
      'LEDGER_IMBALANCE',
      'Double-entry ledger invariant check failed. Transaction rolled back.'
    );
  }
}

async function createNotification(
  tx: DbExecutor,
  userId: string,
  category: 'TRANSFER' | 'SECURITY' | 'TRANSACTION' | 'ACCOUNT',
  title: string,
  message: string,
  now: string
): Promise<void> {
  await tx.execute(
    `INSERT INTO notifications (id, user_id, category, title, message, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
    [crypto.randomUUID(), userId, category, title, message, now]
  );
}

async function writeAuditLog(
  tx: DbExecutor,
  actorUserId: string,
  actorRole: string,
  action: string,
  targetType: string,
  targetId: string,
  details: Record<string, unknown>,
  ipAddress: string,
  now: string
): Promise<void> {
  await tx.execute(
    `INSERT INTO audit_logs (
      id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      crypto.randomUUID(),
      actorUserId,
      actorRole,
      action,
      targetType,
      targetId,
      JSON.stringify(details),
      ipAddress,
      now,
    ]
  );
}

export async function executeDepositSimulation(
  db: DbClient,
  params: {
    userId: string;
    userRole: string;
    accountId: string;
    amountMinor: number;
    description: string;
    category: TransactionCategory;
    idempotencyKey: string;
    ipAddress: string;
    createdAtOverride?: string;
  }
): Promise<{ transaction: LedgerTransactionRow; account: BankAccountRow; replayed: boolean }> {
  const endpoint = 'POST:/api/transactions/deposit';
  return db.transaction(async (tx) => {
    const idem = await checkIdempotency(tx, params.userId, endpoint, params.idempotencyKey, {
      accountId: params.accountId,
      amountMinor: params.amountMinor,
      description: params.description,
      category: params.category,
    });
    if (idem.hit) {
      return {
        ...(idem.body as { transaction: LedgerTransactionRow; account: BankAccountRow }),
        replayed: true,
      };
    }

    if (!Number.isSafeInteger(params.amountMinor) || params.amountMinor <= 0) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Deposit amount must be a positive minor-unit integer.');
    }

    const account = await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ? AND is_system = 0`,
      [params.accountId]
    );
    if (!account) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Target account not found.');
    }
    if (account.user_id !== params.userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this account.');
    }
    if (account.status !== 'ACTIVE') {
      throw new AppError(422, 'ACCOUNT_INACTIVE', 'Deposits can only be posted to active accounts.');
    }

    const clearingId = `sys-clearing-${account.currency.toLowerCase()}`;
    const clearing = await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ? AND is_system = 1`,
      [clearingId]
    );
    if (!clearing) {
      throw new AppError(500, 'CLEARING_UNAVAILABLE', 'System clearing contra account is unavailable.');
    }

    const now = params.createdAtOverride ?? new Date().toISOString();
    const newAccountBalance = Number(account.current_balance_minor) + params.amountMinor;
    const newAvailableBalance = Number(account.available_balance_minor) + params.amountMinor;
    const newClearingBalance = Number(clearing.current_balance_minor) - params.amountMinor;

    await tx.execute(
      `UPDATE bank_accounts
       SET current_balance_minor = ?, available_balance_minor = ?, updated_at = ?
       WHERE id = ?`,
      [newAccountBalance, newAvailableBalance, now, account.id]
    );
    await tx.execute(
      `UPDATE bank_accounts
       SET current_balance_minor = ?, available_balance_minor = ?, updated_at = ?
       WHERE id = ?`,
      [newClearingBalance, newClearingBalance, now, clearing.id]
    );

    const txId = crypto.randomUUID();
    const reference = makeReference();

    await tx.execute(
      `INSERT INTO ledger_transactions (
        id, reference, user_id, primary_account_id, counterparty_account_id,
        tx_type, amount_minor, currency, description, category, status,
        idempotency_key, metadata_json, created_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, 'DEPOSIT_SIM', ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?)`,
      [
        txId,
        reference,
        params.userId,
        account.id,
        clearing.id,
        params.amountMinor,
        account.currency,
        params.description,
        params.category,
        params.idempotencyKey,
        JSON.stringify({ simulated: true, channel: 'INTERNAL_CLEARING' }),
        now,
        now,
      ]
    );

    // Double-entry: DEBIT clearing contra, CREDIT user account
    await tx.execute(
      `INSERT INTO ledger_entries (id, ledger_tx_id, account_id, entry_type, amount_minor, currency, balance_after_minor, created_at)
       VALUES (?, ?, ?, 'DEBIT', ?, ?, ?, ?)`,
      [crypto.randomUUID(), txId, clearing.id, params.amountMinor, account.currency, newClearingBalance, now]
    );
    await tx.execute(
      `INSERT INTO ledger_entries (id, ledger_tx_id, account_id, entry_type, amount_minor, currency, balance_after_minor, created_at)
       VALUES (?, ?, ?, 'CREDIT', ?, ?, ?, ?)`,
      [crypto.randomUUID(), txId, account.id, params.amountMinor, account.currency, newAccountBalance, now]
    );

    await assertJournalBalanced(tx, txId);

    const createdTx = (await tx.queryOne<LedgerTransactionRow>(
      `SELECT * FROM ledger_transactions WHERE id = ?`,
      [txId]
    ))!;
    const updatedAccount = (await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ?`,
      [account.id]
    ))!;

    await createNotification(
      tx,
      params.userId,
      'TRANSACTION',
      'Simulated Deposit Completed',
      `Simulated deposit of ${params.amountMinor} minor units (${account.currency}) credited to ${account.display_name}. Ref: ${reference}`,
      now
    );
    await writeAuditLog(
      tx,
      params.userId,
      params.userRole,
      'DEPOSIT_SIM_COMPLETED',
      'ledger_transaction',
      txId,
      { reference, accountId: account.id, amountMinor: params.amountMinor, currency: account.currency },
      params.ipAddress,
      now
    );

    const payload = { transaction: createdTx, account: updatedAccount };
    await saveIdempotency(tx, params.userId, endpoint, params.idempotencyKey, idem.requestHash, 201, payload, now);

    return { ...payload, replayed: false };
  });
}

export async function executeWithdrawalOrPaymentSimulation(
  db: DbClient,
  params: {
    userId: string;
    userRole: string;
    accountId: string;
    txType: 'WITHDRAWAL_SIM' | 'PAYMENT_SIM';
    amountMinor: number;
    description: string;
    category: TransactionCategory;
    idempotencyKey: string;
    ipAddress: string;
    createdAtOverride?: string;
  }
): Promise<{ transaction: LedgerTransactionRow; account: BankAccountRow; replayed: boolean }> {
  const endpoint = `POST:/api/transactions/${params.txType.toLowerCase()}`;
  return db.transaction(async (tx) => {
    const idem = await checkIdempotency(tx, params.userId, endpoint, params.idempotencyKey, {
      accountId: params.accountId,
      txType: params.txType,
      amountMinor: params.amountMinor,
      description: params.description,
      category: params.category,
    });
    if (idem.hit) {
      return {
        ...(idem.body as { transaction: LedgerTransactionRow; account: BankAccountRow }),
        replayed: true,
      };
    }

    if (!Number.isSafeInteger(params.amountMinor) || params.amountMinor <= 0) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Amount must be a positive minor-unit integer.');
    }

    const account = await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ? AND is_system = 0`,
      [params.accountId]
    );
    if (!account) {
      throw new AppError(404, 'ACCOUNT_NOT_FOUND', 'Source account not found.');
    }
    if (account.user_id !== params.userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this account.');
    }
    if (account.status !== 'ACTIVE') {
      throw new AppError(422, 'ACCOUNT_INACTIVE', 'Account must be active to process transactions.');
    }
    if (Number(account.available_balance_minor) < params.amountMinor) {
      throw new AppError(422, 'INSUFFICIENT_FUNDS', 'Insufficient available balance for this transaction.');
    }

    const clearingId = `sys-clearing-${account.currency.toLowerCase()}`;
    const clearing = await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ? AND is_system = 1`,
      [clearingId]
    );
    if (!clearing) {
      throw new AppError(500, 'CLEARING_UNAVAILABLE', 'System clearing contra account is unavailable.');
    }

    const now = params.createdAtOverride ?? new Date().toISOString();
    const newAccountBalance = Number(account.current_balance_minor) - params.amountMinor;
    const newAvailableBalance = Number(account.available_balance_minor) - params.amountMinor;
    const newClearingBalance = Number(clearing.current_balance_minor) + params.amountMinor;

    await tx.execute(
      `UPDATE bank_accounts
       SET current_balance_minor = ?, available_balance_minor = ?, updated_at = ?
       WHERE id = ?`,
      [newAccountBalance, newAvailableBalance, now, account.id]
    );
    await tx.execute(
      `UPDATE bank_accounts
       SET current_balance_minor = ?, available_balance_minor = ?, updated_at = ?
       WHERE id = ?`,
      [newClearingBalance, newClearingBalance, now, clearing.id]
    );

    const txId = crypto.randomUUID();
    const reference = makeReference();

    await tx.execute(
      `INSERT INTO ledger_transactions (
        id, reference, user_id, primary_account_id, counterparty_account_id,
        tx_type, amount_minor, currency, description, category, status,
        idempotency_key, metadata_json, created_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?)`,
      [
        txId,
        reference,
        params.userId,
        account.id,
        clearing.id,
        params.txType,
        params.amountMinor,
        account.currency,
        params.description,
        params.category,
        params.idempotencyKey,
        JSON.stringify({ simulated: true }),
        now,
        now,
      ]
    );

    // Double-entry: DEBIT user account, CREDIT clearing contra
    await tx.execute(
      `INSERT INTO ledger_entries (id, ledger_tx_id, account_id, entry_type, amount_minor, currency, balance_after_minor, created_at)
       VALUES (?, ?, ?, 'DEBIT', ?, ?, ?, ?)`,
      [crypto.randomUUID(), txId, account.id, params.amountMinor, account.currency, newAccountBalance, now]
    );
    await tx.execute(
      `INSERT INTO ledger_entries (id, ledger_tx_id, account_id, entry_type, amount_minor, currency, balance_after_minor, created_at)
       VALUES (?, ?, ?, 'CREDIT', ?, ?, ?, ?)`,
      [crypto.randomUUID(), txId, clearing.id, params.amountMinor, account.currency, newClearingBalance, now]
    );

    await assertJournalBalanced(tx, txId);

    const createdTx = (await tx.queryOne<LedgerTransactionRow>(
      `SELECT * FROM ledger_transactions WHERE id = ?`,
      [txId]
    ))!;
    const updatedAccount = (await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ?`,
      [account.id]
    ))!;

    await createNotification(
      tx,
      params.userId,
      'TRANSACTION',
      params.txType === 'PAYMENT_SIM' ? 'Simulated Payment Processed' : 'Simulated Withdrawal Completed',
      `${params.description} (${account.currency}) debited from ${account.display_name}. Ref: ${reference}`,
      now
    );
    await writeAuditLog(
      tx,
      params.userId,
      params.userRole,
      `${params.txType}_COMPLETED`,
      'ledger_transaction',
      txId,
      { reference, accountId: account.id, amountMinor: params.amountMinor, currency: account.currency },
      params.ipAddress,
      now
    );

    const payload = { transaction: createdTx, account: updatedAccount };
    await saveIdempotency(tx, params.userId, endpoint, params.idempotencyKey, idem.requestHash, 201, payload, now);

    return { ...payload, replayed: false };
  });
}

export async function executeInternalTransfer(
  db: DbClient,
  params: {
    userId: string;
    userRole: string;
    sourceAccountId: string;
    destinationAccountId: string;
    amountMinor: number;
    description: string;
    idempotencyKey: string;
    ipAddress: string;
  }
): Promise<{
  transaction: LedgerTransactionRow;
  sourceAccount: BankAccountRow;
  destinationAccount: BankAccountRow;
  replayed: boolean;
}> {
  const endpoint = 'POST:/api/transfers/internal';
  return db.transaction(async (tx) => {
    const idem = await checkIdempotency(tx, params.userId, endpoint, params.idempotencyKey, {
      sourceAccountId: params.sourceAccountId,
      destinationAccountId: params.destinationAccountId,
      amountMinor: params.amountMinor,
      description: params.description,
    });
    if (idem.hit) {
      return {
        ...(idem.body as {
          transaction: LedgerTransactionRow;
          sourceAccount: BankAccountRow;
          destinationAccount: BankAccountRow;
        }),
        replayed: true,
      };
    }

    if (!Number.isSafeInteger(params.amountMinor) || params.amountMinor <= 0) {
      throw new AppError(400, 'INVALID_AMOUNT', 'Transfer amount must be greater than zero.');
    }

    if (params.sourceAccountId === params.destinationAccountId) {
      throw new AppError(400, 'SAME_ACCOUNT', 'Source and destination accounts must be different.');
    }

    const source = await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ? AND is_system = 0`,
      [params.sourceAccountId]
    );
    if (!source) {
      throw new AppError(404, 'SOURCE_NOT_FOUND', 'Source account not found.');
    }
    if (source.user_id !== params.userId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not own the selected source account.');
    }
    if (source.status !== 'ACTIVE') {
      throw new AppError(422, 'SOURCE_INACTIVE', 'Source account must be active.');
    }

    const destination = await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ? AND is_system = 0`,
      [params.destinationAccountId]
    );
    if (!destination) {
      throw new AppError(404, 'DESTINATION_NOT_FOUND', 'Destination account not found.');
    }
    if (destination.status !== 'ACTIVE') {
      throw new AppError(422, 'DESTINATION_INACTIVE', 'Destination account is not active.');
    }

    // Authorize destination: either same user's account OR linked internal simulated beneficiary
    if (destination.user_id !== params.userId) {
      const beneficiary = await tx.queryOne<{ id: string }>(
        `SELECT id FROM beneficiaries
         WHERE user_id = ? AND target_account_id = ? AND beneficiary_type = 'INTERNAL_SIMULATED'`,
        [params.userId, destination.id]
      );
      if (!beneficiary) {
        throw new AppError(
          403,
          'DESTINATION_NOT_AUTHORIZED',
          'Transfers are permitted only to your own accounts or registered internal simulated beneficiaries.'
        );
      }
    }

    if (source.currency !== destination.currency) {
      throw new AppError(
        422,
        'CURRENCY_MISMATCH',
        `Cross-currency transfers (${source.currency} to ${destination.currency}) are not permitted without an FX desk.`
      );
    }

    if (Number(source.available_balance_minor) < params.amountMinor) {
      throw new AppError(422, 'INSUFFICIENT_FUNDS', 'Insufficient available balance for transfer.');
    }

    const now = new Date().toISOString();
    const newSourceBalance = Number(source.current_balance_minor) - params.amountMinor;
    const newSourceAvailable = Number(source.available_balance_minor) - params.amountMinor;
    const newDestBalance = Number(destination.current_balance_minor) + params.amountMinor;
    const newDestAvailable = Number(destination.available_balance_minor) + params.amountMinor;

    await tx.execute(
      `UPDATE bank_accounts
       SET current_balance_minor = ?, available_balance_minor = ?, updated_at = ?
       WHERE id = ?`,
      [newSourceBalance, newSourceAvailable, now, source.id]
    );
    await tx.execute(
      `UPDATE bank_accounts
       SET current_balance_minor = ?, available_balance_minor = ?, updated_at = ?
       WHERE id = ?`,
      [newDestBalance, newDestAvailable, now, destination.id]
    );

    const txId = crypto.randomUUID();
    const reference = makeReference();

    await tx.execute(
      `INSERT INTO ledger_transactions (
        id, reference, user_id, primary_account_id, counterparty_account_id,
        tx_type, amount_minor, currency, description, category, status,
        idempotency_key, metadata_json, created_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, 'INTERNAL_TRANSFER', ?, ?, ?, 'Transfers', 'COMPLETED', ?, ?, ?, ?)`,
      [
        txId,
        reference,
        params.userId,
        source.id,
        destination.id,
        params.amountMinor,
        source.currency,
        params.description || `Transfer to ${destination.display_name}`,
        params.idempotencyKey,
        JSON.stringify({
          simulated: true,
          sourceMasked: source.masked_number,
          destinationMasked: destination.masked_number,
        }),
        now,
        now,
      ]
    );

    // Double-entry: DEBIT source, CREDIT destination
    await tx.execute(
      `INSERT INTO ledger_entries (id, ledger_tx_id, account_id, entry_type, amount_minor, currency, balance_after_minor, created_at)
       VALUES (?, ?, ?, 'DEBIT', ?, ?, ?, ?)`,
      [crypto.randomUUID(), txId, source.id, params.amountMinor, source.currency, newSourceBalance, now]
    );
    await tx.execute(
      `INSERT INTO ledger_entries (id, ledger_tx_id, account_id, entry_type, amount_minor, currency, balance_after_minor, created_at)
       VALUES (?, ?, ?, 'CREDIT', ?, ?, ?, ?)`,
      [crypto.randomUUID(), txId, destination.id, params.amountMinor, source.currency, newDestBalance, now]
    );

    await assertJournalBalanced(tx, txId);

    const createdTx = (await tx.queryOne<LedgerTransactionRow>(
      `SELECT * FROM ledger_transactions WHERE id = ?`,
      [txId]
    ))!;
    const updatedSource = (await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ?`,
      [source.id]
    ))!;
    const updatedDestination = (await tx.queryOne<BankAccountRow>(
      `SELECT * FROM bank_accounts WHERE id = ?`,
      [destination.id]
    ))!;

    await createNotification(
      tx,
      params.userId,
      'TRANSFER',
      'Internal Transfer Completed',
      `Transferred from ${source.display_name} to ${destination.display_name}. Ref: ${reference}`,
      now
    );

    if (destination.user_id !== params.userId) {
      await createNotification(
        tx,
        destination.user_id,
        'TRANSFER',
        'Incoming Simulated Transfer',
        `Received internal transfer into ${destination.display_name}. Ref: ${reference}`,
        now
      );
    }

    await writeAuditLog(
      tx,
      params.userId,
      params.userRole,
      'INTERNAL_TRANSFER_COMPLETED',
      'ledger_transaction',
      txId,
      {
        reference,
        sourceAccountId: source.id,
        destinationAccountId: destination.id,
        amountMinor: params.amountMinor,
        currency: source.currency,
      },
      params.ipAddress,
      now
    );

    const payload = {
      transaction: createdTx,
      sourceAccount: updatedSource,
      destinationAccount: updatedDestination,
    };
    await saveIdempotency(tx, params.userId, endpoint, params.idempotencyKey, idem.requestHash, 201, payload, now);

    return { ...payload, replayed: false };
  });
}

export async function executeTransactionReversal(
  db: DbClient,
  params: {
    actorUserId: string;
    actorRole: string;
    originalTxId: string;
    reason: string;
    ipAddress: string;
  }
): Promise<{ reversalTransaction: LedgerTransactionRow; originalTransaction: LedgerTransactionRow }> {
  return db.transaction(async (tx) => {
    const original = await tx.queryOne<LedgerTransactionRow>(
      `SELECT * FROM ledger_transactions WHERE id = ?`,
      [params.originalTxId]
    );
    if (!original) {
      throw new AppError(404, 'TX_NOT_FOUND', 'Original transaction not found.');
    }
    if (original.status !== 'COMPLETED') {
      throw new AppError(422, 'INVALID_TX_STATE', 'Only completed transactions can be reversed.');
    }
    if (original.tx_type === 'REVERSAL') {
      throw new AppError(422, 'CANNOT_REVERSE_REVERSAL', 'A reversal transaction cannot be reversed directly.');
    }

    // Only owner or ADMIN can trigger reversal
    if (params.actorRole !== 'ADMIN' && original.user_id !== params.actorUserId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to reverse this transaction.');
    }

    const entries = await tx.query<LedgerEntryRow>(
      `SELECT * FROM ledger_entries WHERE ledger_tx_id = ?`,
      [original.id]
    );
    if (entries.length < 2) {
      throw new AppError(500, 'CORRUPT_JOURNAL', 'Original transaction lacks balanced ledger entries.');
    }

    const now = new Date().toISOString();
    const reversalId = crypto.randomUUID();
    const reference = makeReference();

    // Mark original transaction as REVERSED (entries remain immutable!)
    await tx.execute(
      `UPDATE ledger_transactions SET status = 'REVERSED' WHERE id = ?`,
      [original.id]
    );

    await tx.execute(
      `INSERT INTO ledger_transactions (
        id, reference, user_id, primary_account_id, counterparty_account_id,
        tx_type, amount_minor, currency, description, category, status,
        related_tx_id, metadata_json, created_at, processed_at
      ) VALUES (?, ?, ?, ?, ?, 'REVERSAL', ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?)`,
      [
        reversalId,
        reference,
        original.user_id,
        original.primary_account_id,
        original.counterparty_account_id,
        original.amount_minor,
        original.currency,
        `Reversal (${original.reference}): ${params.reason}`,
        original.category,
        original.id,
        JSON.stringify({ reversedTxId: original.id, reason: params.reason }),
        now,
        now,
      ]
    );

    // Post compensating opposite entries
    for (const entry of entries) {
      const account = (await tx.queryOne<BankAccountRow>(
        `SELECT * FROM bank_accounts WHERE id = ?`,
        [entry.account_id]
      ))!;
      const compensatingType = entry.entry_type === 'DEBIT' ? 'CREDIT' : 'DEBIT';
      const delta = compensatingType === 'CREDIT' ? entry.amount_minor : -entry.amount_minor;
      const nextCurrent = Number(account.current_balance_minor) + delta;
      const nextAvailable = Number(account.available_balance_minor) + delta;

      if (account.is_system === 0 && nextCurrent < 0) {
        throw new AppError(
          422,
          'REVERSAL_INSUFFICIENT_FUNDS',
          'Recipient account no longer holds sufficient balance to complete this reversal.'
        );
      }

      await tx.execute(
        `UPDATE bank_accounts
         SET current_balance_minor = ?, available_balance_minor = ?, updated_at = ?
         WHERE id = ?`,
        [nextCurrent, nextAvailable, now, account.id]
      );

      await tx.execute(
        `INSERT INTO ledger_entries (id, ledger_tx_id, account_id, entry_type, amount_minor, currency, balance_after_minor, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          reversalId,
          account.id,
          compensatingType,
          entry.amount_minor,
          entry.currency,
          nextCurrent,
          now,
        ]
      );
    }

    await assertJournalBalanced(tx, reversalId);

    const reversalTransaction = (await tx.queryOne<LedgerTransactionRow>(
      `SELECT * FROM ledger_transactions WHERE id = ?`,
      [reversalId]
    ))!;
    const originalTransaction = (await tx.queryOne<LedgerTransactionRow>(
      `SELECT * FROM ledger_transactions WHERE id = ?`,
      [original.id]
    ))!;

    await createNotification(
      tx,
      original.user_id,
      'TRANSACTION',
      'Transaction Reversed',
      `Compensating reversal ${reference} posted for ${original.reference}.`,
      now
    );

    await writeAuditLog(
      tx,
      params.actorUserId,
      params.actorRole,
      'TRANSACTION_REVERSED',
      'ledger_transaction',
      reversalId,
      { originalTxId: original.id, originalRef: original.reference, reason: params.reason },
      params.ipAddress,
      now
    );

    return { reversalTransaction, originalTransaction };
  });
}

export async function verifyLedgerIntegrity(db: DbClient): Promise<LedgerIntegrityReport> {
  const journalCheckRows = await db.query<{
    ledger_tx_id: string;
    debits: number;
    credits: number;
  }>(
    `SELECT
       ledger_tx_id,
       COALESCE(SUM(CASE WHEN entry_type = 'DEBIT' THEN amount_minor ELSE 0 END), 0) AS debits,
       COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount_minor ELSE 0 END), 0) AS credits
     FROM ledger_entries
     GROUP BY ledger_tx_id`
  );

  const unbalancedJournalIds = journalCheckRows
    .filter((r) => Number(r.debits) !== Number(r.credits))
    .map((r) => r.ledger_tx_id);

  let globalDebitMinor = 0;
  let globalCreditMinor = 0;
  for (const r of journalCheckRows) {
    globalDebitMinor += Number(r.debits);
    globalCreditMinor += Number(r.credits);
  }

  const accounts = await db.query<{
    id: string;
    current_balance_minor: number;
    is_system: number;
    ledger_net: number;
  }>(
    `SELECT
       a.id,
       a.current_balance_minor,
       a.is_system,
       COALESCE(SUM(CASE WHEN e.entry_type = 'CREDIT' THEN e.amount_minor ELSE -e.amount_minor END), 0) AS ledger_net
     FROM bank_accounts a
     LEFT JOIN ledger_entries e ON e.account_id = a.id
     GROUP BY a.id, a.current_balance_minor, a.is_system`
  );

  const accountDiscrepancies = accounts
    .filter((a) => Number(a.current_balance_minor) !== Number(a.ledger_net))
    .map((a) => ({
      accountId: a.id,
      storedBalance: Number(a.current_balance_minor),
      ledgerDerivedBalance: Number(a.ledger_net),
    }));

  const negativeCustomerAccounts = accounts
    .filter((a) => Number(a.is_system) === 0 && Number(a.current_balance_minor) < 0)
    .map((a) => a.id);

  const balanced =
    unbalancedJournalIds.length === 0 &&
    accountDiscrepancies.length === 0 &&
    negativeCustomerAccounts.length === 0 &&
    globalDebitMinor === globalCreditMinor;

  return {
    balanced,
    totalJournalsChecked: journalCheckRows.length,
    unbalancedJournalIds,
    accountDiscrepancies,
    negativeCustomerAccounts,
    globalDebitMinor,
    globalCreditMinor,
    checkedAt: new Date().toISOString(),
  };
}
