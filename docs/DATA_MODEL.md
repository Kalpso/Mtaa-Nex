# MTAANEX Data Model

## Multi-Tenancy & Isolation Rules
1. Every business record carries `organisation_id` (or explicit `buyer_org_id` / `supplier_org_id` / `issuer_org_id` / `payer_org_id` counterparty columns).
2. Every business query filters strictly on verified membership from `organisation_memberships` for the requested `X-Organisation-Id` header.
3. **Demo Separation (`is_demo`)**:
   - Seeded demo records carry `is_demo = 1`.
   - Real organisations created by registered users carry `is_demo = 0`.
   - Demo workspaces are read-only for mutations and strictly excluded (`WHERE is_demo = 0`) from `/api/admin/overview`, `/api/admin/organisations`, and all production analytics.

## Core Entities by Domain

### Identity & Organisations
- `users`: Account credentials (`scrypt` hashed password), `platform_role` (`none`, `support`, `admin`), `is_suspended`, `is_demo`.
- `sessions`: SHA-256 hashed opaque Bearer tokens with `expires_at` and `revoked_at`.
- `organisations`: Company identity, `org_type`, `country_code` (`KE`/`UG`/`TZ`/`RW`), `currency` (`KES`/`UGX`/`TZS`/`RWF`), `registration_number`, `tax_pin`, `is_buyer`, `is_supplier`, `verification_status`, `verified_at`, `allow_negative_stock`.
- `organisation_memberships`: `(organisation_id, user_id)` role (`owner`, `manager`, `staff`) and `custom_permissions_json` (`{ grant, revoke }`).
- `invitations`: Single-use SHA-256 hashed invite tokens scoped to email, role, and expiry.
- `branches`: Multi-branch outlets (`HQ-01` created automatically with each organisation).
- `business_verifications` & `verification_documents`: Audit history of verification submissions, admin decisions with reasons, and private storage keys.

### Trade
- `suppliers`, `supplier_profiles`, `supplier_favourites`: Verified supplier directory metadata and buyer favourites.
- `products` & `product_prices`: Catalogue SKUs with integer `moq_milli`, `unit_price_minor`, `available_stock_milli`, and bulk price tiers.
- `rfqs`, `rfq_items`, `rfq_invites`, `supplier_quotations`: Request for quotations where buyers view all submitted quotes and invited suppliers view only their own quote.
- `purchase_orders`, `purchase_order_items`, `order_transitions`: 11-state PO lifecycle with immutable transition audit trail.

### Ops (Inventory)
- `inventory_balances`: Composite uniqueness `(organisation_id, branch_id, product_id)` storing `on_hand_milli`, `reserved_milli`, `in_transit_milli`, `reorder_threshold_milli`, and `weighted_avg_cost_minor`.
- `stock_movements`: Append-only ledger (`receipt`, `issue`, `adjustment`, `transfer_out`, `transfer_in`, `reservation`, `release`, `return`).
- `stock_transfers` & `inventory_counts`: Branch-to-branch transfers and reconciled physical stock counts.

### Flow (Logistics)
- `shipments`, `delivery_events`, `proof_of_delivery`, `disputes`: Dispatch coordination, timeline events, PoD recipient/signature records, and dispute escalation.

### Pay & Billing
- `invoices` & `invoice_items`: Minor-unit invoices (`subtotal_minor`, `tax_rate_bps`, `tax_minor`, `total_minor`).
- `payment_records`, `payment_events`, `reconciliation_records`, `refund_records`: Non-custodial payment tracking with append-only events (`Initiated`, `Pending`, `Confirmed`, `Failed`, `Reversed`, `Refunded`).
- `subscriptions` & `subscription_invoices`: Entitlement plan state (`Pending Billing Setup` until commercial billing is configured).

### Governance & Operations
- `audit_logs`, `notifications`, `idempotency_receipts`, `integration_connections`, `dead_letter_jobs`, `support_tickets`, `demo_leads`.
