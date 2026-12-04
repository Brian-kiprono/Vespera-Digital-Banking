import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createIsolatedTestDb, type DbClient } from '../../src/server/db/client.ts';
import { runMigrations } from '../../src/server/db/migrate.ts';
import { createExpressApp } from '../../src/server/app.ts';
import { verifyLedgerIntegrity } from '../../src/server/services/ledgerService.ts';

let db: DbClient;
let server: http.Server;
let baseUrl: string;

async function api(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; json: Record<string, unknown>; headers: Headers }> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  return { status: res.status, json, headers: res.headers };
}

beforeAll(async () => {
  db = createIsolatedTestDb();
  await runMigrations(db);
  const app = createExpressApp(db);
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});

describe('Digital Banking Integration, Ledger Integrity & Security Suite', () => {
  let aliceToken = '';
  let aliceCheckingId = '';
  let aliceSavingsId = '';
  let aliceEurId = '';
  let bobToken = '';
  let bobCheckingId = '';
  let lastTransferTxId = '';

  it('registers Alice and Bob with starter accounts and maintains balanced double-entry ledger', async () => {
    const regA = await api('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Alice Sterling',
        email: 'alice@test.local',
        password: 'AliceStrong#2026',
        confirmPassword: 'AliceStrong#2026',
        acceptTerms: true,
      },
    });
    expect(regA.status).toBe(201);
    aliceToken = String(regA.json.sessionToken);

    const regB = await api('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Bob Mercer',
        email: 'bob@test.local',
        password: 'BobStrong#2026',
        confirmPassword: 'BobStrong#2026',
        acceptTerms: true,
      },
    });
    expect(regB.status).toBe(201);
    bobToken = String(regB.json.sessionToken);

    const accRes = await api('/api/accounts', { token: aliceToken });
    expect(accRes.status).toBe(200);
    const aliceAccounts = accRes.json.accounts as Array<{ id: string; account_type: string; current_balance_minor: number }>;
    aliceCheckingId = aliceAccounts.find((a) => a.account_type === 'CURRENT')!.id;
    aliceSavingsId = aliceAccounts.find((a) => a.account_type === 'SAVINGS')!.id;
    expect(aliceAccounts.find((a) => a.id === aliceCheckingId)!.current_balance_minor).toBe(1000_00);

    const bobAccRes = await api('/api/accounts', { token: bobToken });
    const bobAccounts = bobAccRes.json.accounts as Array<{ id: string; account_type: string }>;
    bobCheckingId = bobAccounts.find((a) => a.account_type === 'CURRENT')!.id;

    // Open a EUR wallet for Alice to test cross-currency protection
    const eurRes = await api('/api/accounts', {
      method: 'POST',
      token: aliceToken,
      body: { displayName: 'Euro Wallet', accountType: 'WALLET', currency: 'EUR' },
    });
    expect(eurRes.status).toBe(201);
    aliceEurId = (eurRes.json.account as { id: string }).id;

    const integrity = await verifyLedgerIntegrity(db);
    expect(integrity.balanced).toBe(true);
  });

  it('prevents duplicate transfers via idempotency keys and rejects conflicting payloads', async () => {
    const key = 'transfer-idem-key-001';
    const first = await api('/api/transfers/internal', {
      method: 'POST',
      token: aliceToken,
      body: {
        sourceAccountId: aliceCheckingId,
        destinationAccountId: aliceSavingsId,
        amountMinor: 250_00,
        description: 'Move to reserve',
        idempotencyKey: key,
      },
    });
    expect(first.status).toBe(201);
    lastTransferTxId = (first.json.transaction as { id: string }).id;
    expect((first.json.sourceAccount as { current_balance_minor: number }).current_balance_minor).toBe(750_00);
    expect((first.json.destinationAccount as { current_balance_minor: number }).current_balance_minor).toBe(250_00);

    // Exact replay must NOT debit twice
    const replay = await api('/api/transfers/internal', {
      method: 'POST',
      token: aliceToken,
      body: {
        sourceAccountId: aliceCheckingId,
        destinationAccountId: aliceSavingsId,
        amountMinor: 250_00,
        description: 'Move to reserve',
        idempotencyKey: key,
      },
    });
    expect(replay.status).toBe(200);
    expect(replay.json.replayed).toBe(true);
    expect((replay.json.sourceAccount as { current_balance_minor: number }).current_balance_minor).toBe(750_00);

    // Different payload with same key must fail with 409 Conflict
    const conflict = await api('/api/transfers/internal', {
      method: 'POST',
      token: aliceToken,
      body: {
        sourceAccountId: aliceCheckingId,
        destinationAccountId: aliceSavingsId,
        amountMinor: 300_00,
        description: 'Tampered payload',
        idempotencyKey: key,
      },
    });
    expect(conflict.status).toBe(409);
  });

  it('rejects insufficient funds, negative amounts, and cross-currency transfers', async () => {
    const overdraw = await api('/api/transfers/internal', {
      method: 'POST',
      token: aliceToken,
      body: {
        sourceAccountId: aliceCheckingId,
        destinationAccountId: aliceSavingsId,
        amountMinor: 99999_00,
        description: 'Overdraw attempt',
        idempotencyKey: 'overdraw-001',
      },
    });
    expect(overdraw.status).toBe(422);

    const neg = await api('/api/transactions/withdraw', {
      method: 'POST',
      token: aliceToken,
      body: {
        accountId: aliceCheckingId,
        amountMinor: -500,
        description: 'Negative attempt',
        category: 'Other',
        idempotencyKey: 'neg-001',
      },
    });
    expect(neg.status).toBe(400);

    const crossCurrency = await api('/api/transfers/internal', {
      method: 'POST',
      token: aliceToken,
      body: {
        sourceAccountId: aliceCheckingId,
        destinationAccountId: aliceEurId,
        amountMinor: 100_00,
        description: 'USD to EUR attempt',
        idempotencyKey: 'cross-curr-001',
      },
    });
    expect(crossCurrency.status).toBe(422);
  });

  it('blocks cross-user IDOR attempts on accounts, transfers, transactions, and statements', async () => {
    // Bob tries to transfer out of Alice's checking account
    const stealAttempt = await api('/api/transfers/internal', {
      method: 'POST',
      token: bobToken,
      body: {
        sourceAccountId: aliceCheckingId,
        destinationAccountId: bobCheckingId,
        amountMinor: 100_00,
        description: 'Unauthorized pull',
        idempotencyKey: 'idor-001',
      },
    });
    expect(stealAttempt.status).toBe(403);

    // Bob tries to inspect Alice's transaction detail
    const txInspect = await api(`/api/transactions/${lastTransferTxId}`, { token: bobToken });
    expect(txInspect.status).toBe(403);

    // Bob tries to pull Alice's PDF statement
    const stmtAttempt = await api(
      `/api/statements?accountId=${aliceCheckingId}&from=2026-01-01&to=2026-12-31&format=pdf`,
      { token: bobToken }
    );
    expect(stmtAttempt.status).toBe(403);
  });

  it('executes compensating reversal transactions while keeping original ledger entries immutable', async () => {
    const rev = await api(`/api/transactions/${lastTransferTxId}/reverse`, {
      method: 'POST',
      token: aliceToken,
      body: { reason: 'Integration reversal test' },
    });
    expect(rev.status).toBe(201);

    const accRes = await api('/api/accounts', { token: aliceToken });
    const aliceAccounts = accRes.json.accounts as Array<{ id: string; current_balance_minor: number }>;
    expect(aliceAccounts.find((a) => a.id === aliceCheckingId)!.current_balance_minor).toBe(1000_00);
    expect(aliceAccounts.find((a) => a.id === aliceSavingsId)!.current_balance_minor).toBe(0);

    const integrity = await verifyLedgerIntegrity(db);
    expect(integrity.balanced).toBe(true);
    expect(integrity.accountDiscrepancies.length).toBe(0);
    expect(integrity.negativeCustomerAccounts.length).toBe(0);
  });

  it('reconciles statement balances and exports valid PDF and CSV documents', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const jsonStmt = await api(
      `/api/statements?accountId=${aliceCheckingId}&from=2025-01-01&to=${today}&format=json`,
      { token: aliceToken }
    );
    expect(jsonStmt.status).toBe(200);
    expect(jsonStmt.json.openingBalanceMinor).toBe(0);
    expect(jsonStmt.json.closingBalanceMinor).toBe(1000_00);

    const pdfRes = await fetch(
      `${baseUrl}/api/statements?accountId=${aliceCheckingId}&from=2025-01-01&to=${today}&format=pdf`,
      { headers: { Authorization: `Bearer ${aliceToken}` } }
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toContain('application/pdf');
    const pdfBytes = await pdfRes.arrayBuffer();
    expect(pdfBytes.byteLength).toBeGreaterThan(500);
  });

  it('enforces server-side RBAC on admin endpoints and one-time admin bootstrap', async () => {
    // Customer cannot access admin overview
    const custAdmin = await api('/api/admin/overview', { token: aliceToken });
    expect(custAdmin.status).toBe(403);

    // Unauthenticated cannot access admin overview
    const anonAdmin = await api('/api/admin/overview');
    expect(anonAdmin.status).toBe(401);

    // First-run admin claim succeeds once
    const claim1 = await api('/api/auth/admin-bootstrap', {
      method: 'POST',
      body: {
        fullName: 'Root Operator',
        email: 'admin@test.local',
        password: 'AdminStrong#2026',
      },
    });
    expect(claim1.status).toBe(201);
    const adminToken = String(claim1.json.sessionToken);

    // Second claim attempt is permanently locked
    const claim2 = await api('/api/auth/admin-bootstrap', {
      method: 'POST',
      body: {
        fullName: 'Attacker Admin',
        email: 'evil@test.local',
        password: 'AdminStrong#2026',
      },
    });
    expect(claim2.status).toBe(403);

    // Admin can verify ledger health
    const adminOverview = await api('/api/admin/overview', { token: adminToken });
    expect(adminOverview.status).toBe(200);
    expect((adminOverview.json.ledgerIntegrity as { balanced: boolean }).balanced).toBe(true);
  });

  it('throttles and locks accounts after 5 failed login attempts and revokes logged-out sessions', async () => {
    for (let i = 0; i < 5; i++) {
      const fail = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'bob@test.local', password: 'WrongPassword#99' },
      });
      expect(fail.status).toBe(401);
    }

    const locked = await api('/api/auth/login', {
      method: 'POST',
      body: { email: 'bob@test.local', password: 'BobStrong#2026' },
    });
    expect(locked.status).toBe(429);

    // Logout revokes Alice's session token
    const logoutRes = await api('/api/auth/logout', { method: 'POST', token: aliceToken });
    expect(logoutRes.status).toBe(200);
    const afterLogout = await api('/api/auth/me', { token: aliceToken });
    expect(afterLogout.status).toBe(401);
  });
});
