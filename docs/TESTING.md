# MTAANEX Testing Guide

## Test Suites
Automated tests use **Vitest** (`npm test`) and run against pure shared modules plus an in-memory SQLite instance (`createDatabase(':memory:')`) wired to the real Express API (`createApiApp(db)`) over HTTP.

### 1. Unit Tests (`tests/unit.test.ts`)
- **Money Arithmetic**: `majorToMinor`, `addMoney`, `subtractMoney`, currency mismatch rejection, `multiplyMoneyByMilli` half-up rounding, `percentageMoney`, penny-exact `allocateMoney`, `KES` formatting.
- **Units of Measure**: `toMilli`, `fromMilli`, 3-decimal validation, `formatQty`.
- **Order State Machine**: All valid buyer/supplier/logistics/admin transitions, illegal state-jump rejection, and mandatory reason checks (`Rejected`, `Accepted -> Cancelled`, `Disputed`).
- **RBAC**: Organisation role matrix (`owner`, `manager`, `staff`), owner-granted custom permission overrides for `staff`, and strict separation of `platform_role` (`none`, `support`, `admin`).

### 2. Integration, Tenant-Isolation & Acceptance Tests (`tests/integration-and-acceptance.test.ts`)
Exercises real HTTP endpoints and persisted SQLite state for:
- **Acceptance Criteria 1–15** end-to-end (public demo lead, registration, login, org creation in KES, verification upload/approval/re-verification, subscription plan branch limit gating, single-use invite, staff custom permission override, supplier SKU, RFQ -> quotation -> award -> PO, PO transitions, GRN stock receipt, negative-stock guard, branch transfer, physical inventory count adjustment, shipment lifecycle + PoD + failure reason guard, invoice generation, M-Pesa sandbox callback verification + duplicate idempotency + amount/token rejection, reconciliation, partial refund, real-record Insights without premature forecasting, and platform admin analytics).
- **Table-Driven Cross-Tenant Isolation Suite**: Verifies HTTP `403` across all organisation-scoped endpoints (profile, branches, invitations, balances, orders, invoices, notifications, RFQ award, PO transition, shipment events, disputes, payment initiation) when an outsider organisation probes another tenant's IDs.
- **Demo vs Live Isolation**: Asserts seeded `is_demo = 1` organisations, orders, and payments never enter platform admin counts.

## Commands
```bash
npm test       # Runs unit + integration + AC 1-15 tests
npm run lint   # Runs TypeScript strict check (tsc --noEmit)
npm run build  # Builds production Vite bundle into dist/
```
