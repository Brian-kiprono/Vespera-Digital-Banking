# Database Architecture

## Dual-Driver Persistence

- **Zero-Config Local / Preview Mode**: Uses Node.js built-in `node:sqlite` (`DatabaseSync` with WAL mode and foreign keys enabled) storing data in `data/vespera.db`. Requires no external database server or native C++ compiler on Windows.
- **PostgreSQL Production / Docker Mode**: Activated automatically when `DATABASE_URL` starts with `postgres://` or `postgresql://`, using `pg.Pool` with `SERIALIZABLE` transaction isolation. See `prisma/schema.prisma` and `docker-compose.yml`.

## Relational Tables

| Table | Purpose | Key Constraints |
| --- | --- | --- |
| `users` | Profiles, RBAC roles, MFA & lockout state | Unique `email`, role & status checks |
| `sessions` | Server-side revocable device sessions | Unique `token_hash`, FK `users.id` |
| `verification_tokens` | Email verification & password reset tokens | Unique `token_hash`, purpose check |
| `login_events` | Authentication audit log | Tracks IP, UA, failure reason |
| `bank_accounts` | Simulated accounts & clearing accounts | Unique `account_code`, non-negative check |
| `ledger_transactions` | Double-entry transaction headers | Unique `reference`, `amount_minor > 0` |
| `ledger_entries` | Immutable DEBIT / CREDIT lines | `entry_type IN ('DEBIT','CREDIT')` |
| `idempotency_keys` | Duplicate request protection | Composite PK `(user_id, endpoint, key)` |
| `beneficiaries` | Internal simulated & external placeholders | Verification status check |
| `cards` | Simulated virtual debit cards (no CVV) | Daily/monthly limits `> 0` |
| `notifications` | In-app alerts & read state | Indexed by `(user_id, is_read, created_at)` |
| `notification_preferences` | Per-user alert preferences | PK `user_id` |
| `audit_logs` | Immutable security & admin audit trail | Actor role, action, target, IP |

## Commands

```bash
npm run db:migrate
npm run db:seed
```
