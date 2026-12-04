# REST API Documentation

All endpoints are served under `/api`. Protected routes accept either an `HttpOnly` session cookie (with `X-Requested-With: XMLHttpRequest` or matching `Origin`) or `Authorization: Bearer <token>`.

## Health & Capabilities
- `GET /api/health` — Returns service status, whether initial admin has been claimed, and integration adapter capabilities.

## Authentication & Sessions
- `POST /api/auth/register` — Register customer profile, provision starter Current + Savings accounts, virtual card, and onboarding deposit.
- `POST /api/auth/login` — Authenticate with lockout protection (5 failures -> 15 min lock) and optional TOTP MFA code.
- `POST /api/auth/admin-bootstrap` — One-time first-run Administrator claim (locks permanently once an admin exists).
- `POST /api/auth/verify-email` — Confirm email verification token.
- `POST /api/auth/password-reset/request` — Generate time-limited password reset token.
- `POST /api/auth/password-reset/confirm` — Reset password and revoke all prior sessions.
- `GET /api/auth/me` — Return authenticated user profile.
- `POST /api/auth/logout` — Revoke current session.
- `POST /api/auth/logout-all` — Revoke all active sessions for current user.
- `GET /api/auth/security` — List active sessions, MFA status, and recent login events.
- `DELETE /api/auth/sessions/:sessionId` — Revoke a specific session.
- `POST /api/auth/mfa/setup` / `enable` / `disable` — Manage RFC 6238 TOTP MFA.

## Accounts, Transactions & Transfers
- `GET /api/accounts` — List authenticated user's simulated accounts.
- `POST /api/accounts` — Open a new simulated Current, Savings, or Wallet account.
- `PATCH /api/accounts/:id` — Rename account display name.
- `GET /api/transactions` — Filter, search, sort, and paginate user transactions.
- `GET /api/transactions/:id` — Inspect transaction metadata and balanced `ledger_entries`.
- `POST /api/transactions/deposit` — Execute idempotent simulated deposit.
- `POST /api/transactions/withdraw` — Execute idempotent simulated withdrawal (enforces available balance).
- `POST /api/transactions/:id/reverse` — Post immutable compensating reversal transaction.
- `POST /api/transfers/internal` — Execute atomic same-currency internal transfer.
- `POST /api/transfers/external` — Returns `501` explaining regulated payment provider is not configured.

## Beneficiaries, Cards, Analytics, Statements & Settings
- `GET/POST /api/beneficiaries`, `PATCH/DELETE /api/beneficiaries/:id`
- `GET /api/cards`, `PATCH /api/cards/:id`
- `GET /api/analytics?days=90&currency=USD`
- `GET /api/statements?accountId=...&from=YYYY-MM-DD&to=YYYY-MM-DD&format=json|pdf|csv`
- `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`, `PUT /api/notifications/preferences`
- `PATCH /api/profile`, `POST/GET /api/profile/avatar`, `GET /api/profile/export`, `DELETE /api/profile`

## Administration (Server-Side RBAC: `ADMIN` / `SUPPORT`)
- `GET /api/admin/overview` — Platform stats, real-time double-entry ledger invariant verification, and audit logs.
- `GET /api/admin/users` — Search registered users.
- `PATCH /api/admin/users/:id/restriction` — (`ADMIN` only) Update user restriction/role and log audit event.
- `GET /api/admin/transactions` — Monitor platform transactions by status.
