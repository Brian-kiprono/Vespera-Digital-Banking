# Vespera Digital Banking

A full-stack digital banking simulation platform engineered with React, TypeScript, Express, double-entry ledger accounting, dual-driver SQLite/PostgreSQL persistence, server-side RBAC, TOTP multi-factor authentication, spending analytics, and reconciled PDF/CSV account statements.

> **Important Simulation Notice**: Vespera is a **simulated digital banking software prototype**. It is **not** a licensed bank, does **not** hold real customer deposits, does **not** perform genuine KYC/identity verification, and does **not** execute real bank-to-bank or mobile money transfers unless regulated external provider credentials and integrations are explicitly configured.

---

## Table of Contents

1. [Main Features](#main-features)
2. [Technology Stack](#technology-stack)
3. [Architecture Overview](#architecture-overview)
4. [Folder Structure](#folder-structure)
5. [Prerequisites](#prerequisites)
6. [Windows & VS Code Setup](#windows--vs-code-setup)
7. [Environment Configuration](#environment-configuration)
8. [Database Setup, Migrations & Seeding](#database-setup-migrations--seeding)
9. [Local Development & Production Build](#local-development--production-build)
10. [Testing](#testing)
11. [Vercel & Netlify Deployment](#vercel--netlify-deployment)
12. [API & Security Documentation](#api--security-documentation)
13. [Capability Matrix](#capability-matrix)
14. [License](#license)

---

## Main Features

- **Double-Entry Financial Ledger**: Integer minor-unit accounting (`amount_minor`), balanced `DEBIT`/`CREDIT` journal lines, atomic ACID transactions, idempotency key replay protection, and immutable compensating reversals.
- **Authentication & Onboarding**: Registration with strong password rules, starter simulated Current & Savings accounts, scrypt password hashing, 5-attempt lockout protection, TOTP MFA, session revocation (`current` & `all devices`), login history, and one-time first-run Administrator Claim bootstrap.
- **Personal Banking Dashboard**: Live currency-grouped balances, balance hide/reveal toggle, 90-day cash flow KPIs, Recharts balance trajectory, quick actions, and recent ledger inspection.
- **Account Management**: Multi-currency simulated Current, Savings, and Wallet accounts (`USD`, `EUR`, `GBP`, `KES`), account creation, renaming, and simulated deposits/withdrawals.
- **Atomic Internal Transfers**: Step-by-step transfer wizard with currency verification, balance checks, idempotency keys, and instant receipts. External rails remain cleanly disabled with integration adapters ready.
- **Beneficiaries & Virtual Cards**: Internal simulated recipient routing codes, unverified external placeholders, virtual card freeze/unfreeze controls, and daily/monthly limit controls (no CVV or real PANs stored).
- **Analytics & Reconciled Statements**: Recharts cash-flow & category visualizations from settled ledger entries, plus server-generated **PDF** and **CSV** statements clearly watermarked as demonstration records.
- **Notifications & Settings**: Unread alert tracking, alert preferences, private avatar upload (magic-byte verified), JSON data export, and profile deactivation retaining immutable ledger records.
- **Administrative Console**: Server-side RBAC (`ADMIN` / `SUPPORT`), real-time double-entry ledger invariant verifier, user restriction management, transaction monitoring, and immutable audit logs.

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript (strict), Tailwind CSS v4, Lucide React, Recharts |
| Backend | Express 4, Zod validation, Helmet security headers, jsPDF |
| Database | Dual-driver: Node 22 `node:sqlite` (zero-config local) & PostgreSQL (`pg`) + Prisma reference schema |
| Auth & Crypto | Node `crypto` (`scryptSync`, HMAC-SHA256 sessions, RFC 6238 TOTP MFA) |
| Testing | Vitest (unit, financial ledger integrity, IDOR, RBAC, and integration API tests) |
| Hosting | Express + Vite (`server.ts`), Vercel (`vercel.json`), Netlify (`netlify.toml`) |

---

## Architecture Overview

See [`docs/architecture.md`](docs/architecture.md) for the layered architecture and double-entry ledger specification.

---

## Folder Structure

```text
├── api/index.ts                 # Vercel serverless entrypoint
├── docs/                        # Architecture, database, API, security, deployment guides
├── netlify/functions/api.ts     # Netlify serverless adapter
├── prisma/schema.prisma         # PostgreSQL schema reference
├── src/
│   ├── components/              # AppShell, mobile navigation, UI primitives
│   ├── features/                # Auth, Dashboard, Accounts, Transactions, Transfers, Cards, Beneficiaries, Analytics, Statements, Notifications, Settings, Admin
│   ├── hooks/                   # AuthProvider, theme & privacy toggles
│   ├── lib/                     # Fetch API client & utilities
│   ├── server/                  # Env config, dual DB client, migrations, seed, auth, security, ledger & banking services, REST router
│   └── shared/                  # Shared minor-unit currency utilities & Zod schemas
├── tests/
│   ├── unit/                    # Currency precision, Zod schemas, TOTP MFA
│   └── integration/             # End-to-end API, ledger balance, IDOR, RBAC & lockout tests
├── docker-compose.yml           # Optional local PostgreSQL 16 container
├── netlify.toml
├── package.json
├── server.ts                    # Local & Node production full-stack server (port 3000)
├── tsconfig.json
└── vercel.json
```

---

## Prerequisites

- **Node.js v22.14+** (required for built-in `node:sqlite` zero-config persistence; check with `node -v`)
- **npm v10+**
- Optional for PostgreSQL local testing: **Docker Desktop**

---

## Windows & VS Code Setup

1. Open the repository folder in **VS Code**.
2. Open the integrated PowerShell or Command Prompt terminal (`Ctrl + ~`).
3. Install dependencies:

```powershell
npm install
```

4. Copy the example environment file:

```powershell
Copy-Item .env.example .env
```

5. Run database migrations and seed demonstration data:

```powershell
npm run db:migrate
npm run db:seed
```

6. Start the full-stack development server:

```powershell
npm run dev
```

7. Open `http://localhost:3000` in your browser.

---

## Environment Configuration

Copy `.env.example` to `.env`. Never commit `.env` files or place private secrets in `VITE_*` variables.

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No (default `3000`) | HTTP port for `server.ts` |
| `APP_URL` | No | Base application URL |
| `DATABASE_URL` | Optional | Leave empty for persistent local SQLite (`data/vespera.db`), or set `postgresql://...` for PostgreSQL |
| `SESSION_SECRET` | Recommended in prod | Hex secret for signing session tokens (falls back to in-memory random bytes in dev) |
| `ADMIN_BOOTSTRAP_PASSCODE` | Recommended in prod | Passcode required when claiming initial Admin role via first-run setup |
| `STORAGE_LOCAL_DIR` | No | Local private upload directory (`data/uploads`) |

Generate a secure 64-character `SESSION_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## Database Setup, Migrations & Seeding

### Zero-Config SQLite (Default)
Running `npm run dev` or `npm run db:migrate` initializes `data/vespera.db` automatically with foreign keys, check constraints, and system clearing contra accounts.

### Optional Local PostgreSQL via Docker
```bash
docker compose up -d
# Set DATABASE_URL="postgresql://vespera_user:vespera_local_dev_password@localhost:5432/vespera_banking" in .env
npm run db:migrate
npm run db:seed
```

### Demo Credentials & Admin Setup
- **Demo Customer**: Click **Load Demo Account** on the sign-in screen (`alex.mercer@vespera.demo`).
- **Administrator Access**: No default admin password is published. Use the **Admin setup** tab on first run to claim the initial Administrator profile (protected by `ADMIN_BOOTSTRAP_PASSCODE` when configured) and lock the bootstrap route.

---

## Local Development & Production Build

```bash
npm run dev        # Start Express + Vite dev server on http://localhost:3000
npm run typecheck  # Strict TypeScript check (tsc --noEmit)
npm run build      # Build optimized production frontend into dist/
npm run start      # Run production Express server serving dist/ and /api
```

---

## Testing

```bash
npm test           # Run Vitest unit, financial ledger integrity, IDOR, and RBAC integration tests
```

---

## Vercel & Netlify Deployment

Detailed deployment steps and serverless database requirements are documented in [`docs/deployment.md`](docs/deployment.md).

---

## API & Security Documentation

- [`docs/api.md`](docs/api.md) — Endpoint reference
- [`docs/database.md`](docs/database.md) — Schema & constraints
- [`docs/security.md`](docs/security.md) — Safeguards & pre-production security checklist

---

## Capability Matrix

| Category | Status | Scope |
| --- | --- | --- |
| **A. Fully Implemented Application Functionality** | Ready | Auth, sessions, MFA, RBAC, double-entry ledger, idempotency, reversals, analytics, PDF/CSV statements, audit logs, admin console |
| **B. Local Simulated Services** | Active in Demo | Simulated accounts, deposits/withdrawals, internal transfers, virtual cards, in-app notifications, local private file storage |
| **C. External API Credentials Required** | Adapter Interfaces Ready | Outbound SMTP/Resend email delivery, S3/Supabase cloud object storage, M-Pesa Daraja sandbox/live credentials |
| **D. Regulated Financial / Legal Requirements** | Disabled by Boundary | Real bank-to-bank ACH/SEPA wires, regulated custody of customer deposits, PCI card issuing, genuine KYC/AML identity verification |

---

## License

MIT — see [`LICENSE`](LICENSE).
