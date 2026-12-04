# Vespera Architecture Overview

## Layered Structure

```text
src/
  shared/               # Domain-pure TypeScript shared by client and server
    currency.ts         # ISO currency config, minor-unit formatting, float-safe decimal parser
    validation.ts       # Zod input validation schemas
  server/
    config/env.ts       # Environment validation & ephemeral session signing fallback
    db/
      client.ts         # Dual-driver DbClient (node:sqlite default / pg.Pool when DATABASE_URL is set)
      migrate.ts        # Relational DDL, constraints, indexes, and clearing contra accounts
      seed.ts           # Scrypt password hashing & synthetic 90-day customer demo seed
    auth/authService.ts # Registration, login, lockout, TOTP MFA, sessions, admin claim bootstrap
    security/           # Rate limiting, CSRF protection, RBAC, HttpOnly/Bearer token middleware
    services/
      ledgerService.ts  # Atomic double-entry accounting engine, idempotency, reversals, invariant checks
      bankingService.ts # Accounts, filtered queries, analytics, PDF/CSV statements, admin reports
    integrations/       # Provider interfaces & simulated adapters (Payment, Banking, KYC, Email)
    storage/            # Local private storage adapter with magic-byte verification & path confinement
    routes/apiRouter.ts # Express REST API router
    app.ts              # Express app factory with Helmet security headers
  features/             # Modular React UI feature pages
  components/           # AppShell, mobile navigation, and reusable hairline UI primitives
  hooks/                # AuthContext, theme state, and balance privacy toggle
  lib/                  # Memory-held Bearer/cookie fetch client & helpers
prisma/schema.prisma    # PostgreSQL reference schema for Neon / Supabase / Docker PostgreSQL
api/index.ts            # Vercel serverless adapter
netlify/functions/      # Netlify Function v2 adapter
```

## Financial Ledger Foundation

1. **Integer Minor Units**: All monetary amounts are stored and computed as integer minor units (`amount_minor`, e.g., `$12.50` -> `1250`).
2. **Double-Entry Journals**: Every financial movement posts a `ledger_transactions` header and balanced `ledger_entries` rows (`SUM(DEBIT) === SUM(CREDIT)`).
3. **System Clearing Contra Accounts**: Simulated deposits and withdrawals balance against `SYSTEM_CLEARING` contra accounts (`SYS-CLR-USD`, `SYS-CLR-EUR`, `SYS-CLR-GBP`, `SYS-CLR-KES`).
4. **Atomic ACID Execution**: SQLite `BEGIN IMMEDIATE` and PostgreSQL `SERIALIZABLE` transactions ensure concurrent transfers cannot overdraw balances.
5. **Immutability**: Completed `ledger_entries` are never edited or deleted. Corrections post a compensating `REVERSAL` transaction linked via `related_tx_id`.
