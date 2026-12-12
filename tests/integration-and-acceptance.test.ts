import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { createDatabase, seedDemoWorkspaceIfEmpty } from '../src/server/db/database.ts';
import { createApiApp } from '../src/server/app.ts';
import { mpesaSandboxAdapter } from '../src/server/integrations/payments/adapter.ts';

let db: DatabaseSync;
let server: Server;
let baseUrl = '';

async function api<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: string;
    token?: string;
    orgId?: string;
    idempotencyKey?: string;
    body?: unknown;
  } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }
  if (options.orgId) {
    headers['X-Organisation-Id'] = options.orgId;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

beforeAll(async () => {
  db = createDatabase(':memory:');
  seedDemoWorkspaceIfEmpty(db);
  const app = createApiApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  db.close();
});

describe('MTAANEX Full-Stack Integration & Acceptance Criteria (AC 1–15)', () => {
  let buyerToken = '';
  let buyerOrgId = '';
  let buyerHqBranchId = '';
  let buyerBranch2Id = '';

  let supplierToken = '';
  let supplierOrgId = '';
  let productId = '';

  let staffToken = '';
  let staffMemberId = '';

  let adminToken = '';

  let rfqId = '';
  let quotationId = '';
  let poId = '';
  let poItemId = '';
  let transferId = '';
  let shipmentId = '';
  let invoiceId = '';
  let paymentId = '';
  let checkoutId = '';
  let docId = '';

  it('AC1 & AC2: Public demo lead submission, registration, login, and MTAANEX ID org creation (KES default)', async () => {
    const health = await api<{ status: string }>('/api/health');
    expect(health.status).toBe(200);
    expect(health.data.status).toBe('ok');

    const lead = await api<{ ok: boolean; leadId: string }>('/api/public/demo-leads', {
      method: 'POST',
      body: {
        fullName: 'Amina Hassan',
        businessName: 'Mombasa Coastal Stores',
        email: 'amina@coastalstores.co.ke',
        phone: '+254712340001',
        orgType: 'Retailer/Buyer',
        monthlyVolumeNote: 'KSh 800k/mo FMCG restock',
      },
    });
    expect(lead.status).toBe(201);
    expect(lead.data.ok).toBe(true);

    // AC2: Register Buyer owner (also claim first-run platform admin separately)
    const regBuyer = await api<{ token: string; user: { id: string } }>('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Grace Wanjiku',
        email: 'grace@kilimani.co.ke',
        phone: '+254711100200',
        password: 'StrongPassword123',
      },
    });
    expect(regBuyer.status).toBe(201);
    buyerToken = regBuyer.data.token;

    // Register Platform Admin user
    const regAdmin = await api<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Platform Operator',
        email: 'ops@mtaanex.africa',
        phone: '+254700000001',
        password: 'AdminPassword123',
      },
    });
    expect(regAdmin.status).toBe(201);
    adminToken = regAdmin.data.token;

    const claim = await api<{ ok: boolean; platformRole: string }>('/api/auth/claim-platform-admin', {
      method: 'POST',
      token: adminToken,
    });
    expect(claim.status).toBe(200);
    expect(claim.data.platformRole).toBe('admin');

    // Second claim attempt must fail with 409 CONFLICT
    const claimAgain = await api('/api/auth/claim-platform-admin', { method: 'POST', token: buyerToken });
    expect(claimAgain.status).toBe(409);

    // Create Buyer Organisation (Retailer)
    const orgRes = await api<{ organisation: { id: string; currency: string; defaultBranchId: string; verificationStatus: string } }>(
      '/api/organisations',
      {
        method: 'POST',
        token: buyerToken,
        body: {
          name: 'Kilimani Mini-Mart Ltd',
          orgType: 'Retailer/Buyer',
          businessCategory: 'FMCG Retail',
          countryCode: 'KE',
          currency: 'KES',
          contactEmail: 'orders@kilimani.co.ke',
          contactPhone: '+254711100200',
          registrationNumber: 'PVT-KE-2025-1102',
          taxPin: 'P051999111A',
          region: 'Nairobi',
          isBuyer: true,
          isSupplier: false,
        },
      }
    );
    expect(orgRes.status).toBe(201);
    expect(orgRes.data.organisation.currency).toBe('KES');
    expect(orgRes.data.organisation.verificationStatus).toBe('Pending');
    buyerOrgId = orgRes.data.organisation.id;
    buyerHqBranchId = orgRes.data.organisation.defaultBranchId;

    // Register Supplier Organisation (Wholesaler)
    const regSup = await api<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Kamau Njoroge',
        email: 'kamau@riftmillers.co.ke',
        phone: '+254722888999',
        password: 'SupplierPassword123',
      },
    });
    expect(regSup.status).toBe(201);
    supplierToken = regSup.data.token;

    const supOrg = await api<{ organisation: { id: string } }>('/api/organisations', {
      method: 'POST',
      token: supplierToken,
      body: {
        name: 'Rift Grain Millers Co.',
        orgType: 'Supplier',
        businessCategory: 'Dry Goods & Grains',
        countryCode: 'KE',
        currency: 'KES',
        contactEmail: 'sales@riftmillers.co.ke',
        contactPhone: '+254722888999',
        registrationNumber: 'PVT-KE-2024-8821',
        taxPin: 'P051888222B',
        region: 'Nakuru',
        isBuyer: false,
        isSupplier: true,
      },
    });
    expect(supOrg.status).toBe(201);
    supplierOrgId = supOrg.data.organisation.id;

    // Login check works cleanly
    const loginRes = await api<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: { email: 'grace@kilimani.co.ke', password: 'StrongPassword123' },
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.data.token.length).toBeGreaterThan(20);
  });

  it('AC3: Business verification upload, private storage download control, admin approval, and re-verification on profile edit', async () => {
    const samplePdfBase64 = Buffer.from('%PDF-1.4\nCR12 Certificate Kilimani Mini-Mart').toString('base64');
    const upload = await api<{ document: { id: string } }>('/api/organisations/verification/documents', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: {
        documentType: 'CR12 / Incorporation Certificate',
        fileName: 'cr12-kilimani.pdf',
        mimeType: 'application/pdf',
        base64Content: samplePdfBase64,
      },
    });
    expect(upload.status).toBe(201);
    docId = upload.data.document.id;

    // Supplier org must be blocked from downloading Buyer's private verification doc (403)
    const crossDownload = await fetch(`${baseUrl}/api/verification/documents/${docId}/download`, {
      headers: { Authorization: `Bearer ${supplierToken}` },
    });
    expect(crossDownload.status).toBe(403);

    // Admin can download and approve
    const adminDownload = await fetch(`${baseUrl}/api/verification/documents/${docId}/download`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminDownload.status).toBe(200);

    const approve = await api<{ ok: boolean; status: string }>(`/api/admin/verifications/${buyerOrgId}/decide`, {
      method: 'POST',
      token: adminToken,
      body: { status: 'Approved', reason: 'CR12 matches registration PVT-KE-2025-1102' },
    });
    expect(approve.status).toBe(200);
    expect(approve.data.status).toBe('Approved');

    // Editing registration_number resets verification_status back to Pending (and verified_at to null)
    const editReg = await api<{ ok: boolean; reverificationTriggered: boolean; verificationStatus: string }>(
      '/api/organisations/current',
      {
        method: 'PATCH',
        token: buyerToken,
        orgId: buyerOrgId,
        body: { registrationNumber: 'PVT-KE-2025-1102-REV' },
      }
    );
    expect(editReg.status).toBe(200);
    expect(editReg.data.reverificationTriggered).toBe(true);
    expect(editReg.data.verificationStatus).toBe('Pending');

    // Non-sensitive profile update preserves verified_at cleanly without SQLite parameter errors
    await api(`/api/admin/verifications/${supplierOrgId}/decide`, {
      method: 'POST',
      token: adminToken,
      body: { status: 'Approved', reason: 'Verified wholesaler documents' },
    });
    const nonSensitiveEdit = await api<{ ok: boolean; reverificationTriggered: boolean }>('/api/organisations/current', {
      method: 'PATCH',
      token: supplierToken,
      orgId: supplierOrgId,
      body: { region: 'Nairobi' },
    });
    expect(nonSensitiveEdit.status).toBe(200);
    expect(nonSensitiveEdit.data.reverificationTriggered).toBe(false);
  });

  it('AC4 & AC14: Single-use invitations, RBAC role & custom Staff permission overrides, and subscription plan gating', async () => {
    // Starter plan only allows 1 branch -> second branch blocked until upgrade
    const blockedBranch = await api<{ error: { code: string } }>('/api/organisations/branches', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: { name: 'Westlands Depot', code: 'WST-02', region: 'Nairobi', address: 'Westlands Rd' },
    });
    expect(blockedBranch.status).toBe(403);
    expect(blockedBranch.data.error.code).toBe('PLAN_LIMIT_EXCEEDED');

    // AC14: Switch plan to GROWTH (zero charge until billing configured)
    const subChange = await api<{ ok: boolean; planCode: string; chargedMinor: number }>('/api/subscriptions/change', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      idempotencyKey: 'sub-growth-1',
      body: { planCode: 'GROWTH', reason: 'Expanding to second branch' },
    });
    expect(subChange.status).toBe(200);
    expect(subChange.data.planCode).toBe('GROWTH');
    expect(subChange.data.chargedMinor).toBe(0);

    // Now creating second branch succeeds
    const branch2 = await api<{ branch: { id: string } }>('/api/organisations/branches', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: { name: 'Westlands Depot', code: 'WST-02', region: 'Nairobi', address: 'Westlands Rd' },
    });
    expect(branch2.status).toBe(201);
    buyerBranch2Id = branch2.data.branch.id;

    // Invite Staff user
    const invite = await api<{ invitation: { inviteToken: string } }>('/api/organisations/invitations', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: { email: 'staff@kilimani.co.ke', role: 'staff', expiresInHours: 24 },
    });
    expect(invite.status).toBe(201);
    const inviteToken = invite.data.invitation.inviteToken;
    expect(inviteToken.length).toBeGreaterThan(10);

    // Register staff user and accept invite
    const regStaff = await api<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Peter Otieno',
        email: 'staff@kilimani.co.ke',
        phone: '+254733111222',
        password: 'StaffPassword123',
      },
    });
    expect(regStaff.status).toBe(201);
    staffToken = regStaff.data.token;

    const accept = await api<{ ok: boolean; role: string }>(`/api/invitations/${inviteToken}/accept`, {
      method: 'POST',
      token: staffToken,
    });
    expect(accept.status).toBe(200);
    expect(accept.data.role).toBe('staff');

    // Reusing the same invite token must fail (single-use)
    const reuse = await api(`/api/invitations/${inviteToken}/accept`, { method: 'POST', token: staffToken });
    expect(reuse.status).toBe(409);

    // Staff cannot submit PO initially
    const staffPoBlocked = await api('/api/trade/orders', {
      method: 'POST',
      token: staffToken,
      orgId: buyerOrgId,
      body: {
        supplierOrgId,
        branchId: buyerHqBranchId,
        submitImmediately: true,
        items: [{ itemName: 'Test Item', unit: 'bag', qtyMilli: 1000, unitPriceMinor: 10000 }],
      },
    });
    expect(staffPoBlocked.status).toBe(403);

    // Owner updates Staff permissions to grant orders.submit
    const currentOrg = await api<{ members: Array<{ id: string; email: string }> }>('/api/organisations/current', {
      token: buyerToken,
      orgId: buyerOrgId,
    });
    staffMemberId = currentOrg.data.members.find((m) => m.email === 'staff@kilimani.co.ke')!.id;

    const grantRes = await api(`/api/organisations/members/${staffMemberId}/permissions`, {
      method: 'PATCH',
      token: buyerToken,
      orgId: buyerOrgId,
      body: { grant: ['orders.submit'], revoke: [] },
    });
    expect(grantRes.status).toBe(200);

    // Verify staff still cannot access payments.refund (403)
    const staffRefundBlocked = await api('/api/pay/refunds', {
      method: 'POST',
      token: staffToken,
      orgId: buyerOrgId,
      body: { paymentId: 'nonexistent', amountMinor: 1000, reason: 'Unauthorized attempt' },
    });
    expect(staffRefundBlocked.status).toBe(403);
  });

  it('AC5 & AC6: Supplier catalogue, RFQ, supplier isolation on quotations, award -> PO, and order state machine', async () => {
    // AC5: Supplier publishes SKU
    const prod = await api<{ product: { id: string } }>('/api/trade/products', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      body: {
        sku: 'RGM-MZ-24',
        name: 'Sifted Maize Meal 24x2kg Bale',
        category: 'Dry Goods & Grains',
        description: 'Fortified grade 1 white maize meal.',
        unit: 'bag',
        moqMilli: 10000,
        unitPriceMinor: 320000, // KSh 3,200.00
        currency: 'KES',
        availableStockMilli: 200000,
        bulkTiers: [{ minQtyMilli: 50000, unitPriceMinor: 305000 }],
        isPublished: true,
      },
    });
    expect(prod.status).toBe(201);
    productId = prod.data.product.id;

    // Buyer creates RFQ inviting Supplier
    const rfqRes = await api<{ rfq: { id: string } }>('/api/trade/rfqs', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: {
        title: 'Nairobi Branch Grain Restock',
        deadline: new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 10),
        branchId: buyerHqBranchId,
        invitedSupplierOrgIds: [supplierOrgId],
        notes: 'Deliver to Kilimani HQ',
        saveAsDraft: false,
        items: [{ productId, itemName: 'Sifted Maize Meal 24x2kg Bale', unit: 'bag', qtyMilli: 20000 }],
      },
    });
    expect(rfqRes.status).toBe(201);
    rfqId = rfqRes.data.rfq.id;

    // Supplier reads RFQ item ID and submits quotation
    const supRfqs = await api<{ rfqs: Array<{ id: string; items: Array<{ id: string }> }> }>('/api/trade/rfqs', {
      token: supplierToken,
      orgId: supplierOrgId,
    });
    const targetRfq = supRfqs.data.rfqs.find((r) => r.id === rfqId)!;
    expect(targetRfq).toBeTruthy();

    const quoteRes = await api<{ quotation: { id: string; totalMinor: number } }>('/api/trade/quotations', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      body: {
        rfqId,
        validUntil: new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10),
        leadTimeDays: 2,
        notes: 'Ex-mill price including loading',
        items: [{ rfqItemId: targetRfq.items[0].id, unitPriceMinor: 310000, availableQtyMilli: 20000 }],
      },
    });
    expect(quoteRes.status).toBe(201);
    expect(quoteRes.data.quotation.totalMinor).toBe(6200000); // 20 * 3100.00 KES = 62,000.00 KES
    quotationId = quoteRes.data.quotation.id;

    // Buyer awards quotation -> PO created in Submitted status
    const awardRes = await api<{ purchaseOrder: { id: string; status: string; totalMinor: number } }>(
      `/api/trade/rfqs/${rfqId}/award/${quotationId}`,
      {
        method: 'POST',
        token: buyerToken,
        orgId: buyerOrgId,
      }
    );
    expect(awardRes.status).toBe(201);
    expect(awardRes.data.purchaseOrder.status).toBe('Submitted');
    poId = awardRes.data.purchaseOrder.id;

    // AC6: Invalid transition (Buyer tries to mark Submitted -> Completed directly) rejected 400
    const badTransition = await api(`/api/trade/orders/${poId}/transition`, {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: { toStatus: 'Completed' },
    });
    expect(badTransition.status).toBe(400);

    // Supplier accepts, moves to Processing, Dispatched
    expect(
      (await api(`/api/trade/orders/${poId}/transition`, { method: 'POST', token: supplierToken, orgId: supplierOrgId, body: { toStatus: 'Accepted' } })).status
    ).toBe(200);
    expect(
      (await api(`/api/trade/orders/${poId}/transition`, { method: 'POST', token: supplierToken, orgId: supplierOrgId, body: { toStatus: 'Processing' } })).status
    ).toBe(200);
    expect(
      (await api(`/api/trade/orders/${poId}/transition`, { method: 'POST', token: supplierToken, orgId: supplierOrgId, body: { toStatus: 'Dispatched' } })).status
    ).toBe(200);
  });

  it('AC7 & AC8: Receive PO goods into inventory, negative stock guard, branch transfer, and inventory count reconciliation', async () => {
    const ordersRes = await api<{ orders: Array<{ id: string; items: Array<{ id: string }> }> }>('/api/trade/orders', {
      token: buyerToken,
      orgId: buyerOrgId,
    });
    poItemId = ordersRes.data.orders.find((o) => o.id === poId)!.items[0].id;

    // Receive 20 bags against PO into HQ branch
    const receive = await api<{ receipts: Array<{ movementId: string }> }>(`/api/ops/orders/${poId}/receive`, {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: {
        branchId: buyerHqBranchId,
        notes: 'GRN-001 verified intact',
        items: [{ poItemId, receivedQtyMilli: 20000 }],
      },
    });
    expect(receive.status).toBe(201);
    expect(receive.data.receipts.length).toBe(1);

    // Negative stock guard: trying to issue 25 bags when on-hand is 20 fails 400
    const negGuard = await api('/api/ops/movements', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: {
        branchId: buyerHqBranchId,
        productId,
        movementType: 'issue',
        qtyDeltaMilli: -25000,
        reason: 'Attempt over-issue',
      },
    });
    expect(negGuard.status).toBe(400);

    // AC8: Branch transfer 5 bags from HQ -> Westlands Depot
    const trfRes = await api<{ transfer: { id: string; status: string } }>('/api/ops/transfers', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: {
        fromBranchId: buyerHqBranchId,
        toBranchId: buyerBranch2Id,
        productId,
        qtyMilli: 5000,
        notes: 'Morning branch replenishment',
      },
    });
    expect(trfRes.status).toBe(201);
    transferId = trfRes.data.transfer.id;

    const trfRecv = await api<{ ok: boolean; status: string }>(`/api/ops/transfers/${transferId}/receive`, {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
    });
    expect(trfRecv.status).toBe(200);
    expect(trfRecv.data.status).toBe('Received');

    // Inventory count at Westlands Depot: expected 5 bags, counted 4.5 bags -> -0.5 variance adjusted
    const countRes = await api<{ count: { varianceMilli: number } }>('/api/ops/counts', {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: {
        branchId: buyerBranch2Id,
        productId,
        countedQtyMilli: 4500,
        reason: '1 damaged 2kg packet found during stock-take',
        applyAdjustment: true,
      },
    });
    expect(countRes.status).toBe(201);
    expect(countRes.data.count.varianceMilli).toBe(-500);
  });

  it('AC9: Delivery shipment lifecycle, Proof of Delivery, and failure reason validation', async () => {
    const shpRes = await api<{ shipment: { id: string; shipmentNumber: string } }>('/api/flow/shipments', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      body: {
        purchaseOrderId: poId,
        carrierName: 'Rift Millers Fleet',
        driverName: 'Joseph Kariuki',
        driverPhone: '+254722123456',
        vehiclePlate: 'KDA 412J',
        pickupLocation: 'Nakuru Mill',
        deliveryAddress: 'Kilimani HQ, Nairobi',
        estimatedWindow: 'Same day 16:00 EAT',
      },
    });
    expect(shpRes.status).toBe(201);
    shipmentId = shpRes.data.shipment.id;

    // Marking Failed without reasonCode must fail 400
    const badFail = await api(`/api/flow/shipments/${shipmentId}/events`, {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      body: { status: 'Failed', locationNote: 'Nakuru Highway', notes: 'Delayed' },
    });
    expect(badFail.status).toBe(400);

    // Record In Transit -> Delivered with PoD
    expect(
      (
        await api(`/api/flow/shipments/${shipmentId}/events`, {
          method: 'POST',
          token: supplierToken,
          orgId: supplierOrgId,
          body: { status: 'In Transit', locationNote: 'Naivasha Weighbridge', notes: 'On schedule' },
        })
      ).status
    ).toBe(201);

    const delivered = await api(`/api/flow/shipments/${shipmentId}/events`, {
      method: 'POST',
      token: buyerToken,
      orgId: buyerOrgId,
      body: {
        status: 'Delivered',
        locationNote: 'Kilimani Receiving Bay',
        notes: 'All 20 bags intact',
        recipientName: 'Peter Otieno',
        signatureText: 'P.Otieno',
      },
    });
    expect(delivered.status).toBe(201);

    // Buyer marks PO Delivered -> Completed
    expect(
      (await api(`/api/trade/orders/${poId}/transition`, { method: 'POST', token: buyerToken, orgId: buyerOrgId, body: { toStatus: 'Delivered' } })).status
    ).toBe(200);
    expect(
      (await api(`/api/trade/orders/${poId}/transition`, { method: 'POST', token: buyerToken, orgId: buyerOrgId, body: { toStatus: 'Completed' } })).status
    ).toBe(200);
  });

  it('AC10, AC11, AC12: Invoice generation, idempotency conflict, M-Pesa Sandbox callback verification, reconciliation & refund', async () => {
    const invRes = await api<{ invoice: { id: string; totalMinor: number } }>('/api/pay/invoices', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      idempotencyKey: `inv-${poId}`,
      body: { purchaseOrderId: poId, dueDays: 14, taxRateBps: 1600, issueImmediately: true },
    });
    expect(invRes.status).toBe(201);
    invoiceId = invRes.data.invoice.id;
    const totalMinor = invRes.data.invoice.totalMinor;

    // Idempotency replay returns cached 201 same invoice
    const invReplay = await api<{ invoice: { id: string } }>('/api/pay/invoices', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      idempotencyKey: `inv-${poId}`,
      body: { purchaseOrderId: poId, dueDays: 14, taxRateBps: 1600, issueImmediately: true },
    });
    expect(invReplay.status).toBe(201);
    expect(invReplay.data.invoice.id).toBe(invoiceId);

    // Idempotency conflict with different payload returns 409
    const invConflict = await api<{ error: { code: string } }>('/api/pay/invoices', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      idempotencyKey: `inv-${poId}`,
      body: { purchaseOrderId: poId, dueDays: 30, taxRateBps: 1600, issueImmediately: true },
    });
    expect(invConflict.status).toBe(409);
    expect(invConflict.data.error.code).toBe('IDEMPOTENCY_CONFLICT');

    // AC11: Buyer initiates M-Pesa Sandbox payment
    const payInit = await api<{ payment: { id: string; status: string; checkoutRequestId: string; isSandbox: boolean } }>(
      '/api/pay/payments/initiate',
      {
        method: 'POST',
        token: buyerToken,
        orgId: buyerOrgId,
        idempotencyKey: 'pay-full-1',
        body: {
          invoiceId,
          method: 'mpesa_sandbox',
          amountMinor: totalMinor,
          phoneNumber: '+254711100200',
        },
      }
    );
    expect(payInit.status).toBe(201);
    expect(payInit.data.payment.status).toBe('Pending');
    expect(payInit.data.payment.isSandbox).toBe(true);
    paymentId = payInit.data.payment.id;
    checkoutId = payInit.data.payment.checkoutRequestId;

    // Invalid callback secret token rejected 403
    const badCallback = await api('/api/integrations/mpesa/callback/wrong-secret-token', {
      method: 'POST',
      body: {
        checkoutRequestId: checkoutId,
        resultCode: 0,
        amountMinor: totalMinor,
        currency: 'KES',
        receiptNumber: 'FAKE123',
      },
    });
    expect(badCallback.status).toBe(403);

    // Amount mismatch callback rejected 400
    const badAmount = await api(`/api/integrations/mpesa/callback/${mpesaSandboxAdapter.getCallbackSecret()}`, {
      method: 'POST',
      body: {
        checkoutRequestId: checkoutId,
        resultCode: 0,
        amountMinor: 100,
        currency: 'KES',
        receiptNumber: 'BADAMT1',
      },
    });
    expect(badAmount.status).toBe(400);

    // Valid callback marks payment Confirmed and invoice Paid
    const goodCallback = await api<{ ok: boolean; status: string }>(
      `/api/integrations/mpesa/callback/${mpesaSandboxAdapter.getCallbackSecret()}`,
      {
        method: 'POST',
        body: {
          checkoutRequestId: checkoutId,
          resultCode: 0,
          amountMinor: totalMinor,
          currency: 'KES',
          receiptNumber: 'SBX99887766',
        },
      }
    );
    expect(goodCallback.status).toBe(200);
    expect(goodCallback.data.status).toBe('Confirmed');

    // Duplicate callback is idempotent
    const dupCallback = await api<{ ok: boolean; status: string }>(
      `/api/integrations/mpesa/callback/${mpesaSandboxAdapter.getCallbackSecret()}`,
      {
        method: 'POST',
        body: {
          checkoutRequestId: checkoutId,
          resultCode: 0,
          amountMinor: totalMinor,
          currency: 'KES',
          receiptNumber: 'SBX99887766',
        },
      }
    );
    expect(dupCallback.status).toBe(200);
    expect(dupCallback.data.status).toBe('Confirmed');

    // AC12: Reconcile payment & verify invoice is Paid
    const recRes = await api<{ reconciliation: { id: string; status: string } }>('/api/pay/reconcile', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      body: {
        paymentId,
        invoiceId,
        status: 'matched',
        reason: 'Matched to Daraja sandbox receipt SBX99887766',
      },
    });
    expect(recRes.status).toBe(201);

    const invList = await api<{ invoices: Array<{ id: string; status: string; balanceMinor: number }> }>('/api/pay/invoices', {
      token: buyerToken,
      orgId: buyerOrgId,
    });
    const paidInv = invList.data.invoices.find((i) => i.id === invoiceId)!;
    expect(paidInv.status).toBe('Paid');
    expect(paidInv.balanceMinor).toBe(0);

    // Partial refund reduces net paid and transitions invoice to Partially Paid
    const refundRes = await api<{ refund: { id: string; amountMinor: number } }>('/api/pay/refunds', {
      method: 'POST',
      token: supplierToken,
      orgId: supplierOrgId,
      idempotencyKey: `ref-${paymentId}-1`,
      body: { paymentId, amountMinor: 50000, reason: 'Credit note for 1 damaged packet' },
    });
    expect(refundRes.status).toBe(201);

    const invAfterRefund = await api<{ invoices: Array<{ id: string; status: string; balanceMinor: number }> }>('/api/pay/invoices', {
      token: buyerToken,
      orgId: buyerOrgId,
    });
    const partPaidInv = invAfterRefund.data.invoices.find((i) => i.id === invoiceId)!;
    expect(partPaidInv.status).toBe('Partially Paid');
    expect(partPaidInv.balanceMinor).toBe(50000);
  });

  it('AC13: Insight metrics reflect real persisted records and exclude forecasting when <6 months', async () => {
    const insight = await api<{
      dataPeriod: { isDemo: boolean };
      metrics: { totalOrders: number; procurementVolumeMinor: number; reconciliationRatePct: number };
      forecasting: { status: string };
    }>('/api/insight/dashboard?days=90', {
      token: buyerToken,
      orgId: buyerOrgId,
    });
    expect(insight.status).toBe(200);
    expect(insight.data.dataPeriod.isDemo).toBe(false);
    expect(insight.data.metrics.totalOrders).toBe(1);
    expect(insight.data.metrics.procurementVolumeMinor).toBeGreaterThan(0);
    expect(insight.data.forecasting.status).toBe('Not available');
  });

  it('AC15 & Table-Driven Tenant Isolation: Cross-org access denied everywhere & Demo data excluded from platform admin stats', async () => {
    // Register unrelated Organisation C (Attacker / Outsider)
    const regC = await api<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Outsider User',
        email: 'outsider@otherorg.co.ke',
        phone: '+254799000111',
        password: 'OutsiderPassword123',
      },
    });
    const outsiderToken = regC.data.token;
    const orgC = await api<{ organisation: { id: string } }>('/api/organisations', {
      method: 'POST',
      token: outsiderToken,
      body: {
        name: 'Other Org Ltd',
        orgType: 'Retailer/Buyer',
        businessCategory: 'Retail',
        countryCode: 'KE',
        currency: 'KES',
        contactEmail: 'info@otherorg.co.ke',
        contactPhone: '+254799000111',
        registrationNumber: 'PVT-KE-OTHER-1',
        region: 'Eldoret',
        isBuyer: true,
        isSupplier: false,
      },
    });
    const orgCId = orgC.data.organisation.id;

    // Table-driven cross-tenant attacks (Outsider targeting Buyer/Supplier resources must get 403)
    const crossTenantCases: Array<{ name: string; path: string; method: string; orgHeader: string; body?: unknown }> = [
      { name: 'Read Org A current', path: '/api/organisations/current', method: 'GET', orgHeader: buyerOrgId },
      { name: 'Read Org A branches', path: '/api/organisations/branches', method: 'GET', orgHeader: buyerOrgId },
      { name: 'Read Org A invitations', path: '/api/organisations/invitations', method: 'GET', orgHeader: buyerOrgId },
      { name: 'Read Org A stock balances', path: '/api/ops/balances', method: 'GET', orgHeader: buyerOrgId },
      { name: 'Read Org A orders', path: '/api/trade/orders', method: 'GET', orgHeader: buyerOrgId },
      { name: 'Read Org A invoices', path: '/api/pay/invoices', method: 'GET', orgHeader: buyerOrgId },
      { name: 'Read Org A notifications', path: '/api/notifications', method: 'GET', orgHeader: buyerOrgId },
      {
        name: 'Award Org A RFQ using Org C context',
        path: `/api/trade/rfqs/${rfqId}/award/${quotationId}`,
        method: 'POST',
        orgHeader: orgCId,
      },
      {
        name: 'Transition Org A PO using Org C context',
        path: `/api/trade/orders/${poId}/transition`,
        method: 'POST',
        orgHeader: orgCId,
        body: { toStatus: 'Cancelled', reason: 'Malicious cancel' },
      },
      {
        name: 'Record event on Org A shipment using Org C context',
        path: `/api/flow/shipments/${shipmentId}/events`,
        method: 'POST',
        orgHeader: orgCId,
        body: { status: 'Failed', reasonCode: 'Tamper', locationNote: 'X', notes: 'Tamper' },
      },
      {
        name: 'Open dispute against Org A PO using Org C context',
        path: '/api/flow/disputes',
        method: 'POST',
        orgHeader: orgCId,
        body: { entityType: 'order', entityId: poId, reason: 'Cross-tenant probe dispute' },
      },
      {
        name: 'Initiate payment on Org A invoice using Org C context',
        path: '/api/pay/payments/initiate',
        method: 'POST',
        orgHeader: orgCId,
        body: { invoiceId, method: 'cash_reference', amountMinor: 1000, externalReference: 'BAD' },
      },
    ];

    for (const tc of crossTenantCases) {
      const res = await api(tc.path, {
        method: tc.method,
        token: outsiderToken,
        orgId: tc.orgHeader,
        body: tc.body,
      });
      expect(res.status, `Expected 403 for ${tc.name}`).toBe(403);
    }

    // AC15: Non-admin user denied platform admin routes (403)
    const adminBlocked = await api('/api/admin/overview', { token: buyerToken });
    expect(adminBlocked.status).toBe(403);

    // Platform Admin overview strictly counts ONLY real (is_demo = 0) records:
    // 3 real orgs (Buyer, Supplier, Outsider), 4 real users (Buyer, Admin, Supplier, Staff, Outsider -> 5), 1 real PO, 1 confirmed payment
    const overview = await api<{
      excludesDemoData: boolean;
      platformStats: {
        totalRealOrganisations: number;
        totalRealUsers: number;
        totalRealOrders: number;
        confirmedPaymentsCount: number;
      };
    }>('/api/admin/overview', { token: adminToken });
    expect(overview.status).toBe(200);
    expect(overview.data.excludesDemoData).toBe(true);
    expect(overview.data.platformStats.totalRealOrganisations).toBe(3); // excludes 2 seeded demo orgs!
    expect(overview.data.platformStats.totalRealOrders).toBe(1); // excludes seeded demo PO!
    expect(overview.data.platformStats.confirmedPaymentsCount).toBe(1); // excludes seeded demo payment!
  });
});
