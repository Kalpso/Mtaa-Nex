# MTAANEX

**The infrastructure layer for African commerce. Connect. Operate. Trade. Move. Grow.**

MTAANEX is a full-stack B2B commerce, operations, logistics coordination, invoicing/reconciliation, and analytics platform designed Kenya-first (`KES`, `Africa/Nairobi`, `+254`) and structured for East African regional expansion (`KE`, `UG`, `TZ`, `RW`).

## Architecture & Tech Stack
- **Frontend**: React 19, Vite 8, TypeScript (strict mode), Tailwind CSS v4, Lucide icons, PWA (`manifest.webmanifest`, service worker caching static assets only).
- **Backend**: Express modular monolith (`server.ts`, `src/server/app.ts`) with domain routers (`identity`, `organisations`, `trade`, `ops`, `flow`, `pay`, `insight`, `subscriptions`, `admin`, `public`).
- **Persistence**: Built-in Node 22 SQLite (`node:sqlite` `DatabaseSync`) with WAL mode, foreign-key enforcement, ACID transactions (`BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`), and idempotency receipts.
- **Validation**: Shared Zod schemas (`src/shared/schemas.ts`), integer minor-unit money (`src/shared/money.ts`), integer milli-unit quantities (`src/shared/units.ts`), and deterministic order state machine (`src/shared/state-machine.ts`).

## Getting Started

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment** (copy `.env.example` to `.env` if supplying optional secrets):
   - Leave `MPESA_*` empty to keep M-Pesa in `Sandbox` adapter mode.
   - Leave `SMTP_*` empty to use the local logging email adapter (`inviteToken` returned directly for single-use onboarding).
   - Set `ADMIN_BOOTSTRAP_PASSCODE` optionally to restrict claiming platform administrator role.
3. **Run development server** (port `3000`):
   ```bash
   npm run dev
   ```
4. **Run automated tests**:
   ```bash
   npm test
   ```
5. **Typecheck & production build**:
   ```bash
   npm run lint
   npm run build
   npm start
   ```

## Product Layers
1. **MTAANEX ID**: Business identity, multi-branch setup, team invitations, custom RBAC overrides, and document verification (`Pending`, `Approved`, `Rejected`, `Suspended`, `Resubmission Required`).
2. **MTAANEX Trade**: Verified supplier directory, SKU catalogue with MOQ and bulk tiers, RFQs, confidential per-supplier quotations, and an 11-state purchase order lifecycle.
3. **MTAANEX Ops**: Weighted-average cost branch inventory balances, PO goods receipt, negative-stock guard, inter-branch transfers (`in_transit_milli`), and cycle counts.
4. **MTAANEX Flow**: Manually coordinated delivery dispatches, Proof of Delivery capture, failure reason codes, and order/shipment/invoice disputes.
5. **MTAANEX Pay**: Non-custodial minor-unit invoicing, M-Pesa Daraja Sandbox adapter + callback verification, manual payment references, reconciliation, and refunds.
6. **MTAANEX Insight**: Real-record procurement, inventory, delivery, and payment analytics (strictly separating `is_demo` workspace examples and omitting demand forecasting until 6+ months of history exist).
