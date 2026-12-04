# Security Architecture & Remaining Production Risks

## Implemented Safeguards

1. **Password Hashing**: `crypto.scryptSync` (`N=16384, r=8, p=1`) with unique 16-byte random salts and `crypto.timingSafeEqual`.
2. **Session Security**: Opaque 256-bit tokens hashed with HMAC-SHA256 before persistence. Delivered via `HttpOnly` cookies (`SameSite=None; Secure; Partitioned` over HTTPS) and/or memory-held `Authorization: Bearer` headers (never `localStorage`).
3. **Brute-Force & Lockout**: Sliding-window per-IP rate limiters on auth and financial routes, plus 15-minute account lockouts after 5 consecutive failed password attempts.
4. **CSRF Protection**: State-changing cookie-authenticated requests require matching `Origin`/`Host` or `X-Requested-With: XMLHttpRequest`.
5. **IDOR Prevention & RBAC**: Every account, transaction, beneficiary, card, statement, and uploaded avatar enforces server-side ownership checks. Admin routes verify `ADMIN` or `SUPPORT` roles strictly on the server.
6. **Financial Integrity**: Integer minor units, atomic database transactions, idempotency keys with payload hash conflict detection (`409`), and immutable double-entry ledger postings.
7. **Storage Confinement**: Avatar uploads validate PNG/JPEG/WebP magic bytes (not extensions alone), enforce a 2 MB limit, normalize paths with `path.resolve`, and serve privately with ownership checks.
8. **Security Headers**: Helmet CSP, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store` on API responses.

## Remaining Risks & Required Pre-Production Reviews

- **Independent Penetration Test**: Required before exposing any financial product to public traffic.
- **Distributed Rate Limiting**: Current rate limiter is in-memory per process; multi-instance serverless deployments should back rate limiting with Redis (e.g., Upstash).
- **Regulated Financial Rails**: Real deposits, card issuing, ACH/SEPA, M-Pesa Daraja, and KYC require PCI-DSS compliance, banking licenses/sponsorship, and regulated vendor agreements.
- **Database Hosting**: Local SQLite (`data/vespera.db`) is intended for local development and single-instance previews; serverless deployments on Vercel/Netlify must configure a hosted PostgreSQL `DATABASE_URL` (Neon or Supabase).
