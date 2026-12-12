# MTAANEX Architecture

## Modular Monolith Structure
MTAANEX runs as a single Node.js/Express process serving both `/api/*` endpoints and the Vite SPA (`dev` middleware or `dist/` static bundle in production).

Request flow enforces strict server authority:
`HTTP Request -> Session Middleware -> Rate Limiter -> Org Membership & RBAC Check -> Zod Input Validation -> Idempotency Wrapper -> ACID Transaction -> SQLite / Integration Adapter -> Audit Log`

### Source Layout
- `src/shared/`: Pure, isomorphic business logic (`money.ts`, `units.ts`, `state-machine.ts`, `permissions.ts`, `subscriptions.ts`, `schemas.ts`, `i18n.ts`).
- `src/server/db/database.ts`: SQLite schema (30+ tables), foreign keys, WAL mode, transaction helper, idempotent demo seeding (`is_demo = 1`).
- `src/server/common/`: Password hashing (`scrypt`), session auth middleware, sliding-window rate limiting, idempotency receipts, private file storage helpers, structured error redaction.
- `src/server/domains/`: Domain HTTP routers (`identity`, `organisations`, `trade`, `ops`, `flow`, `pay`, `insight`, `subscriptions`, `admin`, `public`).
- `src/server/integrations/`: External boundary adapters (`payments/adapter.ts`, `email/adapter.ts`, `logistics/adapter.ts`, `storage/private-storage.ts`).
- `src/features/` & `src/design/`: Public landing page, auth flows, dark-first + light-theme workspace shell (`AppShell`), and domain views (`Overview`, `Trade`, `Ops`, `Flow`, `Pay`, `Insight`, `Settings`, `Admin`).

## Runtime Environment Capability Map

| Requested Capability | Implementation in This Runtime | Status / Adaptation & Remaining Gap |
|---|---|---|
| Persistent Relational Database & ACID Transactions | Node 22 built-in `node:sqlite` (`DatabaseSync`) with `BEGIN IMMEDIATE` transactions and `PRAGMA foreign_keys = ON` persisted to `data/mtaanex.db` (and `:memory:` for Vitest) | Working locally on single instance; for horizontal multi-instance production deployment, migrate SQLite adapter to PostgreSQL. |
| Private Document Storage | Local path-confined private disk directory `data/uploads/<orgId>/` served exclusively via authenticated `/api/verification/documents/:docId/download` | Working; for multi-node/ephemeral container hosting, swap `private-storage.ts` to S3/GCS signed URLs. |
| M-Pesa Daraja Payments | `MpesaSandboxAdapter` generating pending checkout IDs + verified callback handler (`/api/integrations/mpesa/callback/:token`) with amount/currency validation and idempotency | **Sandbox mode** until `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, and `MPESA_CALLBACK_SECRET` are provisioned. |
| Transactional Email (Invitations / Alerts) | `LocalLoggingEmailAdapter` recording structured delivery metadata and returning single-use invite token cleanly for local onboarding | **Pending Configuration** until `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` are configured. |
| Maps & Live GPS Fleet Tracking | `ManualLogisticsAdapter` recording manual pickup, delivery, carrier, driver, and PoD events | **Pending Configuration** — no synthetic GPS coordinates or live ETAs are fabricated. |
| SaaS Subscription Billing | Plan entitlements (`STARTER`, `GROWTH`, `PROFESSIONAL`, `ENTERPRISE`) enforced server-side on branch/member limits; `subscription_invoices` record `No Charge (Billing Pending)` | Billing provider not yet connected (`billingConfigured: false`). |
| AI Demand Forecasting | `insight.ts` inspects `monthlyTrend.length` against `minimumHistoryMonthsRequired = 6` | Returns `Not available` honestly until 6+ continuous months of real history exist. |
