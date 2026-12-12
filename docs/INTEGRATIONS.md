# MTAANEX External Integrations

MTAANEX isolates all external providers behind typed adapter interfaces in `src/server/integrations/` and exposes live status truthfully via `/api/public/integrations-status` and `/api/integrations/status`.

## 1. Payments — M-Pesa Daraja (`src/server/integrations/payments/adapter.ts`)
- **Current State**: `Sandbox`
- **How it works today**: `MpesaSandboxAdapter` creates `Pending` STK checkout records (`ws_CO_SBX_...`). Verification occurs only through `/api/integrations/mpesa/callback/:token` (or the explicitly labelled Sandbox verification button calling the exact same verified callback pipeline), checking secret token, amount, currency, and idempotency.
- **Manual Payment Channels**: `ManualReferenceAdapter` supports `bank_reference` and `cash_reference` receipts (`Pending` until reconciled with an audit reason).
- **Non-Custodial Boundary**: MTAANEX does not hold client funds, maintain custodial wallet balances, or collect M-Pesa PINs.
- **To Go Live**: Configure `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_CALLBACK_SECRET`, and `MPESA_ENV=production` and swap in Daraja OAuth + live STK Push client in `adapter.ts`.

## 2. Transactional Email (`src/server/integrations/email/adapter.ts`)
- **Current State**: `Pending Configuration`
- **How it works today**: `LocalLoggingEmailAdapter` logs outbound invite details safely without fake delivery claims and provides the single-use invite token for manual onboarding completion when SMTP is not set.
- **To Go Live**: Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` and implement Nodemailer/SES/Postmark transport behind `EmailAdapter`.

## 3. Logistics & Maps (`src/server/integrations/logistics/adapter.ts`)
- **Current State**: `Pending Configuration`
- **How it works today**: `ManualLogisticsAdapter` records manual carrier, driver, vehicle plate, dispatch window (`estimatedWindowSource` recorded), delivery events, failure reason codes, and Proof of Delivery.
- **Truthfulness Guardrail**: Zero synthetic GPS coordinates, simulated moving pins, or unverified ETA promises are generated.

## 4. Private Document Storage (`src/server/integrations/storage/private-storage.ts`)
- **Current State**: `Live (Local Private Disk)`
- **How it works today**: Stores CR12, KRA PIN, Business Permit, and Director ID uploads under `data/uploads/<orgId>/` (allowlist: PDF, PNG, JPEG, WEBP, max 2 MB) with path-traversal protection and authenticated download checks.
