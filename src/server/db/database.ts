import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function createDatabase(dbPath?: string): DatabaseSync {
  const target = dbPath ?? process.env.MTAANEX_DB_PATH ?? path.resolve(process.cwd(), 'data', 'mtaanex.db');
  if (target !== ':memory:') {
    const dir = path.dirname(target);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  const db = new DatabaseSync(target);
  db.exec('PRAGMA foreign_keys = ON;');
  if (target !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  initializeSchema(db);
  seedSystemDefaults(db);
  return db;
}

export function withTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if connection already closed
    }
    throw err;
  }
}

function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      platform_role TEXT NOT NULL DEFAULT 'none' CHECK (platform_role IN ('none', 'support', 'admin')),
      is_suspended INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS organisations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      org_type TEXT NOT NULL,
      business_category TEXT NOT NULL,
      country_code TEXT NOT NULL DEFAULT 'KE',
      currency TEXT NOT NULL DEFAULT 'KES',
      contact_email TEXT NOT NULL,
      contact_phone TEXT NOT NULL,
      registration_number TEXT NOT NULL,
      tax_pin TEXT NOT NULL DEFAULT '',
      region TEXT NOT NULL,
      is_buyer INTEGER NOT NULL DEFAULT 1,
      is_supplier INTEGER NOT NULL DEFAULT 0,
      verification_status TEXT NOT NULL DEFAULT 'Pending' CHECK (verification_status IN ('Pending', 'Approved', 'Rejected', 'Suspended', 'Resubmission Required')),
      verified_at TEXT,
      allow_negative_stock INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orgs_demo_verif ON organisations(is_demo, verification_status);

    CREATE TABLE IF NOT EXISTS organisation_memberships (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'staff')),
      custom_permissions_json TEXT NOT NULL DEFAULT '{"grant":[],"revoke":[]}',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(organisation_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_memberships_user ON organisation_memberships(user_id);

    CREATE TABLE IF NOT EXISTS invitations (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('manager', 'staff')),
      custom_permissions_json TEXT NOT NULL DEFAULT '{"grant":[],"revoke":[]}',
      token_hash TEXT NOT NULL UNIQUE,
      invited_by_user_id TEXT NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      region TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(organisation_id, code)
    );

    CREATE TABLE IF NOT EXISTS business_verifications (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Suspended', 'Resubmission Required')),
      reviewer_user_id TEXT REFERENCES users(id),
      reason TEXT NOT NULL DEFAULT '',
      submitted_by_user_id TEXT NOT NULL REFERENCES users(id),
      decided_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS verification_documents (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      verification_id TEXT REFERENCES business_verifications(id) ON DELETE CASCADE,
      document_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_key TEXT NOT NULL,
      uploaded_by_user_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL UNIQUE REFERENCES organisations(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supplier_profiles (
      id TEXT PRIMARY KEY,
      supplier_id TEXT NOT NULL UNIQUE REFERENCES suppliers(id) ON DELETE CASCADE,
      organisation_id TEXT NOT NULL UNIQUE REFERENCES organisations(id) ON DELETE CASCADE,
      headline TEXT NOT NULL DEFAULT '',
      min_order_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'KES',
      lead_time_days INTEGER NOT NULL DEFAULT 2,
      service_regions_json TEXT NOT NULL DEFAULT '[]',
      is_available INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supplier_favourites (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      supplier_org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(organisation_id, supplier_org_id)
    );

    CREATE TABLE IF NOT EXISTS product_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      sku TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      unit TEXT NOT NULL,
      moq_milli INTEGER NOT NULL,
      unit_price_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      available_stock_milli INTEGER NOT NULL DEFAULT 0,
      image_storage_key TEXT,
      is_published INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(organisation_id, sku)
    );
    CREATE INDEX IF NOT EXISTS idx_products_org_pub ON products(organisation_id, is_published);

    CREATE TABLE IF NOT EXISTS product_prices (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      min_qty_milli INTEGER NOT NULL,
      unit_price_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_balances (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      on_hand_milli INTEGER NOT NULL DEFAULT 0,
      reserved_milli INTEGER NOT NULL DEFAULT 0,
      in_transit_milli INTEGER NOT NULL DEFAULT 0,
      reorder_threshold_milli INTEGER NOT NULL DEFAULT 10000,
      weighted_avg_cost_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'KES',
      is_demo INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(organisation_id, branch_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      movement_type TEXT NOT NULL CHECK (movement_type IN ('receipt','issue','adjustment','transfer_out','transfer_in','reservation','release','return')),
      qty_delta_milli INTEGER NOT NULL,
      unit_cost_minor INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'KES',
      balance_after_on_hand_milli INTEGER NOT NULL,
      balance_after_reserved_milli INTEGER NOT NULL,
      reference_type TEXT NOT NULL DEFAULT '',
      reference_id TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL,
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_stock_movements_org ON stock_movements(organisation_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS stock_transfers (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      from_branch_id TEXT NOT NULL REFERENCES branches(id),
      to_branch_id TEXT NOT NULL REFERENCES branches(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      qty_milli INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Dispatched', 'Received', 'Cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      dispatched_by_user_id TEXT NOT NULL REFERENCES users(id),
      received_by_user_id TEXT REFERENCES users(id),
      dispatched_at TEXT NOT NULL,
      received_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS inventory_counts (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      product_id TEXT NOT NULL REFERENCES products(id),
      expected_qty_milli INTEGER NOT NULL,
      counted_qty_milli INTEGER NOT NULL,
      variance_milli INTEGER NOT NULL,
      reason TEXT NOT NULL,
      adjusted INTEGER NOT NULL DEFAULT 0,
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rfqs (
      id TEXT PRIMARY KEY,
      rfq_number TEXT NOT NULL,
      buyer_org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      branch_id TEXT NOT NULL REFERENCES branches(id),
      title TEXT NOT NULL,
      deadline TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('Draft', 'Open', 'Awarded', 'Closed', 'Cancelled')),
      created_by_user_id TEXT NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rfq_invites (
      id TEXT PRIMARY KEY,
      rfq_id TEXT NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
      supplier_org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(rfq_id, supplier_org_id)
    );

    CREATE TABLE IF NOT EXISTS rfq_items (
      id TEXT PRIMARY KEY,
      rfq_id TEXT NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id),
      item_name TEXT NOT NULL,
      unit TEXT NOT NULL,
      qty_milli INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS supplier_quotations (
      id TEXT PRIMARY KEY,
      rfq_id TEXT NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
      supplier_org_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('Submitted', 'Accepted', 'Declined')),
      valid_until TEXT NOT NULL,
      lead_time_days INTEGER NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      total_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      items_json TEXT NOT NULL,
      submitted_by_user_id TEXT NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      po_number TEXT NOT NULL,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      buyer_org_id TEXT NOT NULL REFERENCES organisations(id),
      supplier_org_id TEXT NOT NULL REFERENCES organisations(id),
      branch_id TEXT NOT NULL REFERENCES branches(id),
      rfq_id TEXT REFERENCES rfqs(id),
      quotation_id TEXT REFERENCES supplier_quotations(id),
      status TEXT NOT NULL,
      subtotal_minor INTEGER NOT NULL,
      tax_minor INTEGER NOT NULL,
      total_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_po_parties ON purchase_orders(buyer_org_id, supplier_org_id, status);

    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id TEXT PRIMARY KEY,
      purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      product_id TEXT REFERENCES products(id),
      item_name TEXT NOT NULL,
      unit TEXT NOT NULL,
      qty_milli INTEGER NOT NULL,
      received_qty_milli INTEGER NOT NULL DEFAULT 0,
      unit_price_minor INTEGER NOT NULL,
      line_total_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES'
    );

    CREATE TABLE IF NOT EXISTS order_transitions (
      id TEXT PRIMARY KEY,
      purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
      from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      actor_party TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shipments (
      id TEXT PRIMARY KEY,
      shipment_number TEXT NOT NULL,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id),
      buyer_org_id TEXT NOT NULL REFERENCES organisations(id),
      supplier_org_id TEXT NOT NULL REFERENCES organisations(id),
      carrier_name TEXT NOT NULL,
      driver_name TEXT NOT NULL DEFAULT '',
      driver_phone TEXT NOT NULL DEFAULT '',
      vehicle_plate TEXT NOT NULL DEFAULT '',
      pickup_location TEXT NOT NULL,
      delivery_address TEXT NOT NULL,
      estimated_window TEXT,
      estimated_window_source TEXT,
      status TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS delivery_events (
      id TEXT PRIMARY KEY,
      shipment_id TEXT NOT NULL REFERENCES shipments(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      location_note TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL,
      reason_code TEXT,
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS proof_of_delivery (
      id TEXT PRIMARY KEY,
      shipment_id TEXT NOT NULL UNIQUE REFERENCES shipments(id) ON DELETE CASCADE,
      recipient_name TEXT NOT NULL,
      signature_text TEXT NOT NULL DEFAULT '',
      photo_storage_key TEXT,
      captured_by_user_id TEXT NOT NULL REFERENCES users(id),
      captured_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_number TEXT NOT NULL,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      issuer_org_id TEXT NOT NULL REFERENCES organisations(id),
      payer_org_id TEXT NOT NULL REFERENCES organisations(id),
      purchase_order_id TEXT NOT NULL REFERENCES purchase_orders(id),
      status TEXT NOT NULL CHECK (status IN ('Draft','Issued','Partially Paid','Paid','Overdue','Void')),
      subtotal_minor INTEGER NOT NULL,
      tax_rate_bps INTEGER NOT NULL,
      tax_minor INTEGER NOT NULL,
      total_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      due_date TEXT NOT NULL,
      issued_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(issuer_org_id, invoice_number)
    );

    CREATE TABLE IF NOT EXISTS invoice_items (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      description TEXT NOT NULL,
      unit TEXT NOT NULL,
      qty_milli INTEGER NOT NULL,
      unit_price_minor INTEGER NOT NULL,
      line_total_minor INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_records (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      payer_org_id TEXT NOT NULL REFERENCES organisations(id),
      payee_org_id TEXT NOT NULL REFERENCES organisations(id),
      provider TEXT NOT NULL,
      method TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      status TEXT NOT NULL CHECK (status IN ('Initiated','Pending','Confirmed','Failed','Reversed','Refunded')),
      provider_checkout_id TEXT,
      provider_receipt TEXT,
      external_reference TEXT,
      is_sandbox INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      initiated_by_user_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_events (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL REFERENCES payment_records(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      provider_ref TEXT NOT NULL DEFAULT '',
      payload_summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reconciliation_records (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      payment_id TEXT NOT NULL REFERENCES payment_records(id),
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      status TEXT NOT NULL CHECK (status IN ('matched','partially_matched','unmatched','disputed')),
      matched_amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      reason TEXT NOT NULL,
      reconciled_by_user_id TEXT NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS refund_records (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      payment_id TEXT NOT NULL REFERENCES payment_records(id),
      invoice_id TEXT NOT NULL REFERENCES invoices(id),
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'KES',
      reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Completed', 'Reversed')),
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price_minor INTEGER,
      currency TEXT NOT NULL,
      limits_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscriptions (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL UNIQUE REFERENCES organisations(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL REFERENCES subscription_plans(code),
      status TEXT NOT NULL CHECK (status IN ('Active', 'Pending Billing Setup', 'Cancelled')),
      billing_mode TEXT NOT NULL DEFAULT 'no_billing_provider_configured',
      renewal_date TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_invoices (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL,
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      organisation_id TEXT REFERENCES organisations(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_path TEXT NOT NULL DEFAULT '/app',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      subject TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Open', 'In Review', 'Resolved', 'Closed')),
      resolution_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      counterparty_org_id TEXT REFERENCES organisations(id),
      entity_type TEXT NOT NULL CHECK (entity_type IN ('order','shipment','invoice')),
      entity_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Open', 'Under Review', 'Resolved')),
      resolution TEXT NOT NULL DEFAULT '',
      resolution_reason TEXT NOT NULL DEFAULT '',
      raised_by_user_id TEXT NOT NULL REFERENCES users(id),
      resolved_by_user_id TEXT REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS integration_connections (
      id TEXT PRIMARY KEY,
      provider_key TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      category TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('Demo','Sandbox','Pending Configuration','Live')),
      config_summary TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dead_letter_jobs (
      id TEXT PRIMARY KEY,
      integration_key TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload_summary TEXT NOT NULL,
      error_message TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL CHECK (status IN ('Failed','Retried','Resolved')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_clients (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_by_user_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      organisation_id TEXT,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      change_summary TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

    CREATE TABLE IF NOT EXISTS idempotency_receipts (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL,
      organisation_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      response_status INTEGER NOT NULL,
      response_body_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(scope, organisation_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS demo_leads (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      business_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      org_type TEXT NOT NULL,
      monthly_volume_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);
}

function seedSystemDefaults(db: DatabaseSync): void {
  const now = new Date().toISOString();

  const categories = [
    ['cat-fmcg', 'Dry Goods & Grains', 'dry-goods-grains'],
    ['cat-bev', 'Beverages & Water', 'beverages-water'],
    ['cat-oil', 'Cooking Oils & Fats', 'cooking-oils-fats'],
    ['cat-dairy', 'Dairy & Cold Chain', 'dairy-cold-chain'],
    ['cat-pkg', 'Packaging & Disposables', 'packaging-disposables'],
    ['cat-clean', 'Cleaning & Hygiene', 'cleaning-hygiene'],
    ['cat-hw', 'Hardware & Industrial', 'hardware-industrial'],
  ];
  const insertCat = db.prepare(
    'INSERT OR IGNORE INTO product_categories (id, name, slug, created_at) VALUES (?, ?, ?, ?)'
  );
  for (const [id, name, slug] of categories) {
    insertCat.run(id, name, slug, now);
  }

  const plans = [
    ['STARTER', 'Starter', 0, 'KES', JSON.stringify({ maxBranches: 1, maxTeamMembers: 3, maxMonthlyOrders: 50 })],
    ['GROWTH', 'Growth', 149900, 'KES', JSON.stringify({ maxBranches: 5, maxTeamMembers: 15, maxMonthlyOrders: 500 })],
    ['PROFESSIONAL', 'Professional', 499900, 'KES', JSON.stringify({ maxBranches: 25, maxTeamMembers: 60, maxMonthlyOrders: 5000 })],
    ['ENTERPRISE', 'Enterprise', null, 'KES', JSON.stringify({ maxBranches: 999, maxTeamMembers: 999, maxMonthlyOrders: 999999 })],
  ] as const;
  const insertPlan = db.prepare(
    'INSERT OR IGNORE INTO subscription_plans (code, name, price_minor, currency, limits_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const [code, name, priceMinor, currency, limitsJson] of plans) {
    insertPlan.run(code, name, priceMinor, currency, limitsJson, now);
  }

  const mpesaConfigured = Boolean(process.env.MPESA_CONSUMER_KEY && process.env.MPESA_CONSUMER_SECRET);
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  const integrations = [
    ['int-mpesa', 'mpesa', 'M-Pesa Daraja API', 'Payments', 'Sandbox', mpesaConfigured ? 'Daraja sandbox credentials loaded' : 'Sandbox simulation mode (credentials pending)'],
    ['int-regional-pay', 'regional_mobile_money', 'Regional Mobile Money (Airtel / MTN MoMo)', 'Payments', 'Pending Configuration', 'Adapter contract ready; provider credentials pending'],
    ['int-email', 'transactional_email', 'Transactional Email (SMTP)', 'Communications', smtpConfigured ? 'Live' : 'Pending Configuration', smtpConfigured ? 'SMTP configured' : 'Outbound invites logged locally until SMTP credentials configured'],
    ['int-maps', 'mapping_geocoding', 'Mapping & Geocoding', 'Location', 'Pending Configuration', 'Manual region/address entry active; geocoding API key pending'],
    ['int-logistics', 'logistics_carriers', 'External Logistics Carriers', 'Logistics', 'Pending Configuration', 'Manual dispatch & status events active; carrier webhooks pending'],
    ['int-accounting', 'accounting_erp', 'Enterprise Accounting / ERP Export', 'Finance', 'Pending Configuration', 'Adapter contract ready; ledger CSV export active'],
  ] as const;
  const insertInt = db.prepare(
    'INSERT OR IGNORE INTO integration_connections (id, provider_key, display_name, category, state, config_summary, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const [id, key, name, cat, state, summary] of integrations) {
    insertInt.run(id, key, name, cat, state, summary, now);
  }
}

export function seedDemoWorkspaceIfEmpty(db: DatabaseSync): void {
  const existing = db.prepare('SELECT id FROM organisations WHERE is_demo = 1 LIMIT 1').get();
  if (existing) return;

  const now = new Date().toISOString();
  const earlier = new Date(Date.now() - 1000 * 60 * 60 * 24 * 5).toISOString();

  withTransaction(db, () => {
    // Demo system user (no login password)
    db.prepare(`
      INSERT OR IGNORE INTO users (id, full_name, email, phone, password_hash, platform_role, is_demo, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'none', 1, ?, ?)
    `).run('demo-user-1', 'Demo Operations Lead [DEMO]', 'demo-ops@mtaanex.invalid', '+254700000001', 'DEMO_DISABLED_LOGIN', now, now);

    db.prepare(`
      INSERT OR IGNORE INTO users (id, full_name, email, phone, password_hash, platform_role, is_demo, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'none', 1, ?, ?)
    `).run('demo-user-2', 'Demo Wholesale Director [DEMO]', 'demo-supplier@mtaanex.invalid', '+254700000002', 'DEMO_DISABLED_LOGIN', now, now);

    // Demo Buyer Org
    db.prepare(`
      INSERT OR IGNORE INTO organisations (
        id, name, org_type, business_category, country_code, currency,
        contact_email, contact_phone, registration_number, tax_pin, region,
        is_buyer, is_supplier, verification_status, verified_at, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'KE', 'KES', ?, ?, ?, ?, ?, 1, 0, 'Approved', ?, 1, ?, ?)
    `).run(
      'demo-org-buyer',
      'Savanna Retail Mart [DEMO]',
      'Retailer/Buyer',
      'Retail & Supermarkets',
      'procurement@savanna-demo.invalid',
      '+254700112233',
      'PVT-DEMO-001',
      'P051DEMO01A',
      'Nairobi',
      earlier,
      earlier,
      now
    );

    // Demo Supplier Org
    db.prepare(`
      INSERT OR IGNORE INTO organisations (
        id, name, org_type, business_category, country_code, currency,
        contact_email, contact_phone, registration_number, tax_pin, region,
        is_buyer, is_supplier, verification_status, verified_at, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'KE', 'KES', ?, ?, ?, ?, ?, 0, 1, 'Approved', ?, 1, ?, ?)
    `).run(
      'demo-org-supplier',
      'Rift Valley Agro Wholesale [DEMO]',
      'Distributor',
      'Dry Goods & Grains',
      'orders@riftagro-demo.invalid',
      '+254700445566',
      'PVT-DEMO-002',
      'P051DEMO02B',
      'Nakuru',
      earlier,
      earlier,
      now
    );

    db.prepare(`
      INSERT OR IGNORE INTO organisation_memberships (id, organisation_id, user_id, role, created_at, updated_at)
      VALUES ('demo-mem-1', 'demo-org-buyer', 'demo-user-1', 'owner', ?, ?),
             ('demo-mem-2', 'demo-org-supplier', 'demo-user-2', 'owner', ?, ?)
    `).run(now, now, now, now);

    db.prepare(`
      INSERT OR IGNORE INTO branches (id, organisation_id, name, code, region, address, phone, is_default, is_demo, created_at, updated_at)
      VALUES ('demo-br-nbo', 'demo-org-buyer', 'Kilimani Main Store [DEMO]', 'KLM-01', 'Nairobi', 'Argwings Kodhek Rd, Nairobi', '+254700112233', 1, 1, ?, ?),
             ('demo-br-west', 'demo-org-buyer', 'Westlands Depot [DEMO]', 'WST-02', 'Nairobi', 'Mpaka Rd, Westlands', '+254700112234', 0, 1, ?, ?),
             ('demo-br-nk', 'demo-org-supplier', 'Nakuru Central Warehouse [DEMO]', 'NKR-01', 'Nakuru', 'Industrial Area, Nakuru', '+254700445566', 1, 1, ?, ?)
    `).run(now, now, now, now, now, now);

    db.prepare(`
      INSERT OR IGNORE INTO suppliers (id, organisation_id, status, created_at, updated_at)
      VALUES ('demo-sup-1', 'demo-org-supplier', 'active', ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT OR IGNORE INTO supplier_profiles (id, supplier_id, organisation_id, headline, min_order_minor, currency, lead_time_days, service_regions_json, is_available, created_at, updated_at)
      VALUES ('demo-sup-prof-1', 'demo-sup-1', 'demo-org-supplier', 'Sample wholesale distributor for grain, flour, and cooking oil (DEMO)', 1500000, 'KES', 2, '["Nairobi","Nakuru","Kiambu"]', 1, ?, ?)
    `).run(now, now);

    db.prepare(`
      INSERT OR IGNORE INTO subscriptions (id, organisation_id, plan_code, status, renewal_date, is_demo, created_at, updated_at)
      VALUES ('demo-sub-buyer', 'demo-org-buyer', 'GROWTH', 'Pending Billing Setup', ?, 1, ?, ?),
             ('demo-sub-sup', 'demo-org-supplier', 'PROFESSIONAL', 'Pending Billing Setup', ?, 1, ?, ?)
    `).run(now, now, now, now, now, now);

    const demoProducts = [
      ['demo-prod-1', 'demo-org-supplier', 'DEMO-MZ-90', 'Grade-1 Fortified Maize Meal (24x2kg Bale) [DEMO]', 'Dry Goods & Grains', 'Sample wholesale bale for demonstration', 'pack', 5000, 324000, 140000],
      ['demo-prod-2', 'demo-org-supplier', 'DEMO-OIL-20', 'Refined Vegetable Cooking Oil (20L Jerrycan) [DEMO]', 'Cooking Oils & Fats', 'Sample wholesale 20L drum for demonstration', 'unit', 10000, 465000, 85000],
      ['demo-prod-3', 'demo-org-supplier', 'DEMO-SUG-50', 'Brown Cane Sugar (50kg Sack) [DEMO]', 'Dry Goods & Grains', 'Sample wholesale 50kg bag for demonstration', 'bag', 4000, 745000, 62000],
    ] as const;
    for (const [id, orgId, sku, name, cat, desc, unit, moq, price, stock] of demoProducts) {
      db.prepare(`
        INSERT OR IGNORE INTO products (id, organisation_id, sku, name, category, description, unit, moq_milli, unit_price_minor, currency, available_stock_milli, is_published, is_demo, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'KES', ?, 1, 1, ?, ?)
      `).run(id, orgId, sku, name, cat, desc, unit, moq, price, stock, now, now);

      db.prepare(`
        INSERT OR IGNORE INTO inventory_balances (id, organisation_id, branch_id, product_id, on_hand_milli, reserved_milli, in_transit_milli, reorder_threshold_milli, weighted_avg_cost_minor, currency, is_demo, updated_at)
        VALUES (?, 'demo-org-buyer', 'demo-br-nbo', ?, 25000, 0, 0, 15000, ?, 'KES', 1, ?)
      `).run(`demo-bal-${id}`, id, price, now);

      db.prepare(`
        INSERT OR IGNORE INTO stock_movements (id, organisation_id, branch_id, product_id, movement_type, qty_delta_milli, unit_cost_minor, currency, balance_after_on_hand_milli, balance_after_reserved_milli, reference_type, reference_id, reason, actor_user_id, is_demo, created_at)
        VALUES (?, 'demo-org-buyer', 'demo-br-nbo', ?, 'receipt', 25000, ?, 'KES', 25000, 0, 'demo_seed', 'DEMO-INIT', 'Sample opening stock balance (DEMO)', 'demo-user-1', 1, ?)
      `).run(`demo-mov-${id}`, id, price, earlier);
    }

    // Demo PO, Shipment, Invoice, Payment
    db.prepare(`
      INSERT OR IGNORE INTO purchase_orders (id, po_number, organisation_id, buyer_org_id, supplier_org_id, branch_id, status, subtotal_minor, tax_minor, total_minor, currency, notes, created_by_user_id, is_demo, created_at, updated_at)
      VALUES ('demo-po-1', 'PO-DEMO-0001', 'demo-org-buyer', 'demo-org-buyer', 'demo-org-supplier', 'demo-br-nbo', 'Delivered', 3240000, 518400, 3758400, 'KES', 'Sample demonstration purchase order', 'demo-user-1', 1, ?, ?)
    `).run(earlier, now);

    db.prepare(`
      INSERT OR IGNORE INTO purchase_order_items (id, purchase_order_id, product_id, item_name, unit, qty_milli, received_qty_milli, unit_price_minor, line_total_minor, currency)
      VALUES ('demo-poi-1', 'demo-po-1', 'demo-prod-1', 'Grade-1 Fortified Maize Meal (24x2kg Bale) [DEMO]', 'pack', 10000, 10000, 324000, 3240000, 'KES')
    `).run();

    db.prepare(`
      INSERT OR IGNORE INTO shipments (id, shipment_number, organisation_id, purchase_order_id, buyer_org_id, supplier_org_id, carrier_name, driver_name, driver_phone, vehicle_plate, pickup_location, delivery_address, estimated_window, estimated_window_source, status, is_demo, created_at, updated_at)
      VALUES ('demo-shp-1', 'SHP-DEMO-0001', 'demo-org-buyer', 'demo-po-1', 'demo-org-buyer', 'demo-org-supplier', 'Kilindini Freight [DEMO]', 'J. Mwangi', '+254700998877', 'KDA 000D', 'Nakuru Central Warehouse', 'Kilimani Main Store, Nairobi', '09:00 - 13:00 EAT', 'Manual dispatcher entry [DEMO]', 'Delivered', 1, ?, ?)
    `).run(earlier, now);

    db.prepare(`
      INSERT OR IGNORE INTO delivery_events (id, shipment_id, status, location_note, notes, actor_user_id, created_at)
      VALUES ('demo-de-1', 'demo-shp-1', 'Picked Up', 'Nakuru Depot', 'Sample dispatch recorded manually [DEMO]', 'demo-user-2', ?),
             ('demo-de-2', 'demo-shp-1', 'Delivered', 'Kilimani Store', 'Sample delivery confirmed manually [DEMO]', 'demo-user-1', ?)
    `).run(earlier, now);

    db.prepare(`
      INSERT OR IGNORE INTO invoices (id, invoice_number, organisation_id, issuer_org_id, payer_org_id, purchase_order_id, status, subtotal_minor, tax_rate_bps, tax_minor, total_minor, currency, due_date, issued_at, is_demo, created_at, updated_at)
      VALUES ('demo-inv-1', 'INV-DEMO-0001', 'demo-org-supplier', 'demo-org-supplier', 'demo-org-buyer', 'demo-po-1', 'Paid', 3240000, 1600, 518400, 3758400, 'KES', ?, ?, 1, ?, ?)
    `).run(now, earlier, earlier, now);

    db.prepare(`
      INSERT OR IGNORE INTO payment_records (id, organisation_id, invoice_id, payer_org_id, payee_org_id, provider, method, amount_minor, currency, status, provider_receipt, is_sandbox, is_demo, initiated_by_user_id, created_at, updated_at)
      VALUES ('demo-pay-1', 'demo-org-buyer', 'demo-inv-1', 'demo-org-buyer', 'demo-org-supplier', 'mpesa_sandbox', 'mpesa_sandbox', 3758400, 'KES', 'Confirmed', 'DEMO-MPESA-001', 1, 1, 'demo-user-1', ?, ?)
    `).run(earlier, now);
  });
}
