# MTAANEX Security Architecture

## Authentication & Session Security
- Passwords hashed with Node `crypto.scryptSync` using per-user 16-byte random salt and verified with `crypto.timingSafeEqual`.
- Session tokens are 32-byte cryptographically random `base64url` opaque strings; only their SHA-256 digest is persisted in `sessions.token_hash`.
- Browser client stores Bearer tokens strictly in React/JS memory (`src/app/api-client.ts`) and never persists session tokens to `localStorage`.
- Suspending a user immediately revokes all active sessions in an atomic transaction.

## Tenant Isolation & Access Control
- `requireOrgMembership` checks `organisation_memberships` for `X-Organisation-Id` on every workspace request.
- Counterparty queries (RFQs, POs, Shipments, Invoices, Payments, Disputes) verify both tenant membership and party ownership (`buyer_org_id`, `supplier_org_id`, `issuer_org_id`, `payer_org_id`).
- Private verification documents are stored outside public static directories (`data/uploads/<orgId>/`) with filename sanitization and path-containment assertions, downloadable only via authenticated membership or platform reviewer check.

## Financial & Mutation Integrity
- All monetary fields use integer minor units (`KES` cents) and quantities use integer milli-units (`1.000 = 1000`).
- Critical write endpoints (`orders`, `invoices`, `payments/initiate`, `refunds`, `subscriptions/change`) support `Idempotency-Key` backed by `idempotency_receipts`, rejecting payload mismatches with `409 IDEMPOTENCY_CONFLICT`.
- M-Pesa callbacks verify the callback token via `timingSafeEqual` and validate `amount_minor` and `currency` against the persisted payment record before mutating invoice status.
- Service worker (`public/sw.js`) explicitly bypasses caching for all `/api/*` requests and non-`GET` methods.

## Input Validation & Headers
- Shared Zod schemas validate all payloads client-side and server-side with strict limits and bounded pagination (`limit <= 100`).
- Server enforces `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, sliding-window rate limiting on auth, invitations, uploads, trade writes, payment callbacks, and public demo leads.
- Structured logging redacts keys matching `password`, `token`, `secret`, `authorization`, `passkey`, and `pin`.
