import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  createProductSchema,
  createPurchaseOrderSchema,
  createRfqSchema,
  orderTransitionSchema,
  submitQuotationSchema,
} from '../../shared/schemas.ts';
import { percentageMoney } from '../../shared/money.ts';
import { validateOrderTransition, type OrderActorParty, type OrderStatus } from '../../shared/state-machine.ts';
import { newId } from '../common/crypto.ts';
import { AppError } from '../common/errors.ts';
import { createNotification, parsePagination, writeAuditLog } from '../common/audit.ts';
import { executeIdempotent } from '../common/idempotency.ts';
import { createRateLimiter } from '../common/rate-limit.ts';
import {
  requireOrgMembership,
  requireOrgPermission,
  type AuthenticatedRequest,
} from '../common/auth-middleware.ts';
import { withTransaction } from '../db/database.ts';
import { MARKETS } from '../../shared/money.ts';

function computeLineTotalMinor(unitPriceMinor: number, qtyMilli: number): number {
  const num = BigInt(unitPriceMinor) * BigInt(qtyMilli);
  return Number((num + 500n) / 1000n);
}

export function createTradeRouter(db: DatabaseSync): Router {
  const router = Router();
  const writeLimiter = createRateLimiter({ bucket: 'trade-write', windowMs: 60_000, maxRequests: 60 });

  router.get(
    '/api/trade/suppliers',
    requireOrgMembership(db),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const isDemo = req.activeOrg!.isDemo ? 1 : 0;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const q = typeof req.query.q === 'string' ? `%${req.query.q.trim()}%` : '%';
        const region = typeof req.query.region === 'string' ? req.query.region.trim() : '';
        const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
        const verifiedOnly = req.query.verifiedOnly === 'true';
        const availableOnly = req.query.availableOnly === 'true';

        let sql = `
          SELECT o.id AS organisation_id, o.name, o.org_type, o.business_category, o.region, o.country_code,
                 o.currency, o.verification_status, o.verified_at, o.is_demo,
                 sp.headline, sp.min_order_minor, sp.lead_time_days, sp.service_regions_json, sp.is_available,
                 CASE WHEN fav.id IS NOT NULL THEN 1 ELSE 0 END AS is_favourite,
                 (SELECT COUNT(*) FROM products p WHERE p.organisation_id = o.id AND p.is_published = 1) AS product_count
          FROM organisations o
          JOIN supplier_profiles sp ON sp.organisation_id = o.id
          LEFT JOIN supplier_favourites fav ON fav.supplier_org_id = o.id AND fav.organisation_id = ?
          WHERE o.is_supplier = 1 AND o.is_demo = ? AND (o.name LIKE ? OR o.business_category LIKE ? OR sp.headline LIKE ?)
        `;
        const params: Array<string | number> = [orgId, isDemo, q, q, q];

        if (region) {
          sql += ' AND o.region = ?';
          params.push(region);
        }
        if (category) {
          sql += ' AND o.business_category = ?';
          params.push(category);
        }
        if (verifiedOnly) {
          sql += " AND o.verification_status = 'Approved'";
        }
        if (availableOnly) {
          sql += ' AND sp.is_available = 1';
        }
        sql += ' ORDER BY (o.verification_status = \'Approved\') DESC, o.name ASC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const rows = db.prepare(sql).all(...params);
        res.json({ suppliers: rows, limit, nextCursor: rows.length === limit ? offset + limit : null });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/trade/suppliers/:supplierOrgId/favourite',
    requireOrgMembership(db),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const supplierOrgId = String(req.params.supplierOrgId);
        const existing = db
          .prepare('SELECT id FROM supplier_favourites WHERE organisation_id = ? AND supplier_org_id = ?')
          .get(orgId, supplierOrgId) as { id: string } | undefined;

        if (existing) {
          db.prepare('DELETE FROM supplier_favourites WHERE id = ?').run(existing.id);
          res.json({ favourite: false });
        } else {
          db.prepare(
            'INSERT INTO supplier_favourites (id, organisation_id, supplier_org_id, created_at) VALUES (?, ?, ?, ?)'
          ).run(newId('fav'), orgId, supplierOrgId, new Date().toISOString());
          res.json({ favourite: true });
        }
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/trade/products',
    requireOrgMembership(db),
    requireOrgPermission('products.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const isDemo = req.activeOrg!.isDemo ? 1 : 0;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const scope = req.query.scope === 'mine' ? 'mine' : 'marketplace';
        const supplierOrgId = typeof req.query.supplierOrgId === 'string' ? req.query.supplierOrgId.trim() : '';
        const q = typeof req.query.q === 'string' ? `%${req.query.q.trim()}%` : '%';
        const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

        let sql = `
          SELECT p.*, o.name AS supplier_name, o.verification_status AS supplier_verification_status, o.region AS supplier_region
          FROM products p
          JOIN organisations o ON o.id = p.organisation_id
          WHERE p.is_demo = ? AND (p.name LIKE ? OR p.sku LIKE ? OR p.category LIKE ?)
        `;
        const params: Array<string | number> = [isDemo, q, q, q];

        if (scope === 'mine') {
          sql += ' AND p.organisation_id = ?';
          params.push(orgId);
        } else {
          sql += ' AND p.is_published = 1';
          if (supplierOrgId) {
            sql += ' AND p.organisation_id = ?';
            params.push(supplierOrgId);
          }
        }
        if (category) {
          sql += ' AND p.category = ?';
          params.push(category);
        }

        sql += ' ORDER BY p.created_at DESC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const products = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
        const getTiers = db.prepare(
          'SELECT min_qty_milli, unit_price_minor, currency FROM product_prices WHERE product_id = ? ORDER BY min_qty_milli ASC'
        );
        const enriched = products.map((p) => ({
          ...p,
          bulkTiers: getTiers.all(String(p.id)),
        }));

        res.json({ products: enriched, limit, nextCursor: products.length === limit ? offset + limit : null });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/trade/products',
    writeLimiter,
    requireOrgMembership(db),
    requireOrgPermission('products.write'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo catalogue is read-only.');
        }
        if (!req.activeOrg!.isSupplier) {
          throw new AppError('FORBIDDEN', 403, 'Enable Supplier capability in your MTAANEX ID profile to publish products.');
        }

        const input = createProductSchema.parse(req.body);
        const now = new Date().toISOString();
        const productId = newId('prd');

        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO products (
              id, organisation_id, sku, name, category, description, unit,
              moq_milli, unit_price_minor, currency, available_stock_milli, is_published, is_demo, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          ).run(
            productId,
            orgId,
            input.sku,
            input.name,
            input.category,
            input.description,
            input.unit,
            input.moqMilli,
            input.unitPriceMinor,
            input.currency,
            input.availableStockMilli,
            input.isPublished ? 1 : 0,
            now,
            now
          );

          const insertTier = db.prepare(
            `INSERT INTO product_prices (id, product_id, organisation_id, min_qty_milli, unit_price_minor, currency, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          );
          for (const tier of input.bulkTiers) {
            insertTier.run(newId('prc'), productId, orgId, tier.minQtyMilli, tier.unitPriceMinor, input.currency, now);
          }

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'product.created',
            targetType: 'product',
            targetId: productId,
            changeSummary: `Created product ${input.sku} (${input.name})`,
          });
        });

        res.status(201).json({ product: { id: productId, ...input, organisationId: orgId } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/trade/rfqs',
    requireOrgMembership(db),
    requireOrgPermission('rfqs.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);

        const rfqs = db
          .prepare(
            `SELECT DISTINCT r.*, o.name AS buyer_name
             FROM rfqs r
             JOIN organisations o ON o.id = r.buyer_org_id
             LEFT JOIN rfq_invites ri ON ri.rfq_id = r.id
             WHERE r.buyer_org_id = ? OR (ri.supplier_org_id = ? AND r.status != 'Draft')
             ORDER BY r.created_at DESC LIMIT ? OFFSET ?`
          )
          .all(orgId, orgId, limit, offset) as Array<Record<string, unknown>>;

        const getItems = db.prepare('SELECT * FROM rfq_items WHERE rfq_id = ?');
        const getInvites = db.prepare(
          `SELECT ri.supplier_org_id, o.name AS supplier_name
           FROM rfq_invites ri JOIN organisations o ON o.id = ri.supplier_org_id
           WHERE ri.rfq_id = ?`
        );
        const getQuotes = db.prepare(
          `SELECT q.*, o.name AS supplier_name
           FROM supplier_quotations q
           JOIN organisations o ON o.id = q.supplier_org_id
           WHERE q.rfq_id = ? AND (? = ? OR q.supplier_org_id = ?)`
        );

        const enriched = rfqs.map((r) => {
          const rfqId = String(r.id);
          const buyerOrgId = String(r.buyer_org_id);
          return {
            ...r,
            items: getItems.all(rfqId),
            invitedSuppliers: getInvites.all(rfqId),
            // Strict cross-tenant rule: buyer sees all quotes for their RFQ; invited supplier sees ONLY their own quote
            quotations: getQuotes.all(rfqId, orgId, buyerOrgId, orgId),
          };
        });

        res.json({ rfqs: enriched, limit, nextCursor: rfqs.length === limit ? offset + limit : null });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/trade/rfqs',
    writeLimiter,
    requireOrgMembership(db),
    requireOrgPermission('rfqs.write'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = createRfqSchema.parse(req.body);
        const branch = db
          .prepare('SELECT id FROM branches WHERE id = ? AND organisation_id = ?')
          .get(input.branchId, orgId);
        if (!branch) {
          throw new AppError('FORBIDDEN', 403, 'Branch does not belong to your active organisation.');
        }

        const now = new Date().toISOString();
        const rfqId = newId('rfq');
        const count = (db.prepare('SELECT COUNT(*) AS c FROM rfqs WHERE buyer_org_id = ?').get(orgId) as { c: number }).c;
        const rfqNumber = `RFQ-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
        const status = input.saveAsDraft ? 'Draft' : 'Open';

        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO rfqs (id, rfq_number, buyer_org_id, branch_id, title, deadline, notes, status, created_by_user_id, is_demo, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          ).run(rfqId, rfqNumber, orgId, input.branchId, input.title, input.deadline, input.notes, status, req.user!.id, now, now);

          const insertItem = db.prepare(
            'INSERT INTO rfq_items (id, rfq_id, product_id, item_name, unit, qty_milli) VALUES (?, ?, ?, ?, ?, ?)'
          );
          for (const item of input.items) {
            insertItem.run(newId('rfqi'), rfqId, item.productId ?? null, item.itemName, item.unit, item.qtyMilli);
          }

          const insertInvite = db.prepare(
            'INSERT OR IGNORE INTO rfq_invites (id, rfq_id, supplier_org_id, created_at) VALUES (?, ?, ?, ?)'
          );
          for (const supOrgId of input.invitedSupplierOrgIds) {
            const supOrg = db
              .prepare('SELECT id FROM organisations WHERE id = ? AND is_supplier = 1 AND is_demo = 0')
              .get(supOrgId);
            if (!supOrg) {
              throw new AppError('VALIDATION_ERROR', 400, `Invited supplier ${supOrgId} is invalid.`);
            }
            insertInvite.run(newId('rfqinv'), rfqId, supOrgId, now);
            if (status === 'Open') {
              createNotification(db, {
                organisationId: supOrgId,
                title: `New RFQ ${rfqNumber}`,
                body: `${req.activeOrg!.organisationName} requested a quotation for "${input.title}".`,
                linkPath: '/app/trade',
              });
            }
          }

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'rfq.created',
            targetType: 'rfq',
            targetId: rfqId,
            changeSummary: `Created ${rfqNumber} (${status}) inviting ${input.invitedSupplierOrgIds.length} supplier(s)`,
          });
        });

        res.status(201).json({ rfq: { id: rfqId, rfqNumber, status } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/trade/quotations',
    writeLimiter,
    requireOrgMembership(db),
    requireOrgPermission('quotations.write'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = submitQuotationSchema.parse(req.body);

        const rfq = db.prepare('SELECT * FROM rfqs WHERE id = ?').get(input.rfqId) as
          | { id: string; rfq_number: string; buyer_org_id: string; status: string }
          | undefined;
        if (!rfq || rfq.status !== 'Open') {
          throw new AppError('NOT_FOUND', 404, 'Open RFQ not found.');
        }

        const invited = db
          .prepare('SELECT id FROM rfq_invites WHERE rfq_id = ? AND supplier_org_id = ?')
          .get(rfq.id, orgId);
        if (!invited) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Your organisation was not invited to quote on this RFQ.');
        }

        const rfqItems = db.prepare('SELECT * FROM rfq_items WHERE rfq_id = ?').all(rfq.id) as Array<{
          id: string;
          product_id: string | null;
          item_name: string;
          unit: string;
          qty_milli: number;
        }>;
        const itemMap = new Map(rfqItems.map((i) => [i.id, i]));

        let totalMinor = 0;
        const pricedItems = input.items.map((qi) => {
          const rfqItem = itemMap.get(qi.rfqItemId);
          if (!rfqItem) {
            throw new AppError('VALIDATION_ERROR', 400, `RFQ item ${qi.rfqItemId} not found.`);
          }
          const lineTotalMinor = computeLineTotalMinor(qi.unitPriceMinor, rfqItem.qty_milli);
          totalMinor += lineTotalMinor;
          return {
            rfqItemId: rfqItem.id,
            productId: rfqItem.product_id,
            itemName: rfqItem.item_name,
            unit: rfqItem.unit,
            qtyMilli: rfqItem.qty_milli,
            unitPriceMinor: qi.unitPriceMinor,
            availableQtyMilli: qi.availableQtyMilli,
            lineTotalMinor,
          };
        });

        const quoteId = newId('qt');
        const now = new Date().toISOString();

        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO supplier_quotations (id, rfq_id, supplier_org_id, status, valid_until, lead_time_days, notes, total_minor, currency, items_json, submitted_by_user_id, is_demo, created_at, updated_at)
             VALUES (?, ?, ?, 'Submitted', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          ).run(
            quoteId,
            rfq.id,
            orgId,
            input.validUntil,
            input.leadTimeDays,
            input.notes,
            totalMinor,
            req.activeOrg!.currency,
            JSON.stringify(pricedItems),
            req.user!.id,
            now,
            now
          );

          createNotification(db, {
            organisationId: rfq.buyer_org_id,
            title: `Quotation received for ${rfq.rfq_number}`,
            body: `${req.activeOrg!.organisationName} submitted a quotation.`,
            linkPath: '/app/trade',
          });

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'quotation.submitted',
            targetType: 'supplier_quotation',
            targetId: quoteId,
            changeSummary: `Submitted quotation on ${rfq.rfq_number} total=${totalMinor}`,
          });
        });

        res.status(201).json({ quotation: { id: quoteId, rfqId: rfq.id, totalMinor, currency: req.activeOrg!.currency } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/trade/rfqs/:rfqId/award/:quotationId',
    writeLimiter,
    requireOrgMembership(db),
    requireOrgPermission('orders.create'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const rfqId = String(req.params.rfqId);
        const quotationId = String(req.params.quotationId);

        const rfq = db
          .prepare('SELECT * FROM rfqs WHERE id = ? AND buyer_org_id = ?')
          .get(rfqId, orgId) as { id: string; rfq_number: string; branch_id: string; status: string } | undefined;
        if (!rfq) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'RFQ not found or not owned by your organisation.');
        }
        if (rfq.status !== 'Open') {
          throw new AppError('CONFLICT', 409, 'Only Open RFQs can be awarded.');
        }

        const quote = db
          .prepare('SELECT * FROM supplier_quotations WHERE id = ? AND rfq_id = ?')
          .get(quotationId, rfqId) as
          | {
              id: string;
              supplier_org_id: string;
              total_minor: number;
              currency: string;
              items_json: string;
            }
          | undefined;
        if (!quote) {
          throw new AppError('NOT_FOUND', 404, 'Quotation not found for this RFQ.');
        }

        const quoteItems = JSON.parse(quote.items_json) as Array<{
          productId: string | null;
          itemName: string;
          unit: string;
          qtyMilli: number;
          unitPriceMinor: number;
          lineTotalMinor: number;
        }>;

        const market = MARKETS[req.activeOrg!.countryCode] ?? MARKETS.KE;
        const taxMinor = percentageMoney({ amountMinor: quote.total_minor, currency: quote.currency }, market.defaultTaxRateBps).amountMinor;
        const totalMinor = quote.total_minor + taxMinor;
        const poId = newId('po');
        const poCount = (db.prepare('SELECT COUNT(*) AS c FROM purchase_orders WHERE buyer_org_id = ?').get(orgId) as { c: number }).c;
        const poNumber = `PO-${new Date().getFullYear()}-${String(poCount + 1).padStart(4, '0')}`;
        const now = new Date().toISOString();

        withTransaction(db, () => {
          db.prepare("UPDATE rfqs SET status = 'Awarded', updated_at = ? WHERE id = ?").run(now, rfq.id);
          db.prepare("UPDATE supplier_quotations SET status = 'Accepted', updated_at = ? WHERE id = ?").run(now, quote.id);
          db.prepare("UPDATE supplier_quotations SET status = 'Declined', updated_at = ? WHERE rfq_id = ? AND id != ?").run(
            now,
            rfq.id,
            quote.id
          );

          db.prepare(
            `INSERT INTO purchase_orders (
              id, po_number, organisation_id, buyer_org_id, supplier_org_id, branch_id,
              rfq_id, quotation_id, status, subtotal_minor, tax_minor, total_minor, currency, notes, created_by_user_id, is_demo, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Submitted', ?, ?, ?, ?, ?, ?, 0, ?, ?)`
          ).run(
            poId,
            poNumber,
            orgId,
            orgId,
            quote.supplier_org_id,
            rfq.branch_id,
            rfq.id,
            quote.id,
            quote.total_minor,
            taxMinor,
            totalMinor,
            quote.currency,
            `Generated from ${rfq.rfq_number}`,
            req.user!.id,
            now,
            now
          );

          const insertPoi = db.prepare(
            `INSERT INTO purchase_order_items (id, purchase_order_id, product_id, item_name, unit, qty_milli, received_qty_milli, unit_price_minor, line_total_minor, currency)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
          );
          for (const item of quoteItems) {
            insertPoi.run(
              newId('poi'),
              poId,
              item.productId ?? null,
              item.itemName,
              item.unit,
              item.qtyMilli,
              item.unitPriceMinor,
              item.lineTotalMinor,
              quote.currency
            );
          }

          db.prepare(
            `INSERT INTO order_transitions (id, purchase_order_id, from_status, to_status, actor_user_id, actor_party, reason, created_at)
             VALUES (?, ?, 'Draft', 'Submitted', ?, 'buyer', ?, ?)`
          ).run(newId('otr'), poId, req.user!.id, `Awarded from ${rfq.rfq_number}`, now);

          createNotification(db, {
            organisationId: quote.supplier_org_id,
            title: `Purchase Order ${poNumber} received`,
            body: `${req.activeOrg!.organisationName} awarded ${rfq.rfq_number} and submitted ${poNumber}.`,
            linkPath: '/app/trade',
          });

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'order.created_from_rfq',
            targetType: 'purchase_order',
            targetId: poId,
            changeSummary: `Created & submitted ${poNumber} from ${rfq.rfq_number} total=${totalMinor}`,
          });
        });

        res.status(201).json({ purchaseOrder: { id: poId, poNumber, status: 'Submitted', totalMinor, currency: quote.currency } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/trade/orders',
    requireOrgMembership(db),
    requireOrgPermission('orders.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : '';

        let sql = `
          SELECT po.*, b.name AS buyer_name, s.name AS supplier_name, br.name AS branch_name
          FROM purchase_orders po
          JOIN organisations b ON b.id = po.buyer_org_id
          JOIN organisations s ON s.id = po.supplier_org_id
          JOIN branches br ON br.id = po.branch_id
          WHERE (po.buyer_org_id = ? OR po.supplier_org_id = ?)
        `;
        const params: Array<string | number> = [orgId, orgId];
        if (statusFilter) {
          sql += ' AND po.status = ?';
          params.push(statusFilter);
        }
        sql += ' ORDER BY po.created_at DESC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const orders = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
        const getItems = db.prepare('SELECT * FROM purchase_order_items WHERE purchase_order_id = ?');
        const getTransitions = db.prepare(
          'SELECT * FROM order_transitions WHERE purchase_order_id = ? ORDER BY created_at ASC'
        );

        res.json({
          orders: orders.map((o) => ({
            ...o,
            partyRole: o.buyer_org_id === orgId ? 'buyer' : 'supplier',
            items: getItems.all(String(o.id)),
            transitions: getTransitions.all(String(o.id)),
          })),
          limit,
          nextCursor: orders.length === limit ? offset + limit : null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/trade/orders',
    writeLimiter,
    requireOrgMembership(db),
    requireOrgPermission('orders.create'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = createPurchaseOrderSchema.parse(req.body);
        if (input.submitImmediately && !req.activeOrg!.permissions.has('orders.submit')) {
          throw new AppError('FORBIDDEN', 403, 'Missing permission orders.submit to submit purchase order.');
        }

        const idemKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;
        const exec = executeIdempotent(
          db,
          { scope: 'order.create', organisationId: orgId, idempotencyKey: idemKey, payload: input, statusCode: 201 },
          () => {
            const supplier = db
              .prepare('SELECT id, currency FROM organisations WHERE id = ? AND is_supplier = 1 AND is_demo = 0')
              .get(input.supplierOrgId) as { id: string; currency: string } | undefined;
            if (!supplier) {
              throw new AppError('VALIDATION_ERROR', 400, 'Selected supplier organisation not found.');
            }
            const branch = db
              .prepare('SELECT id FROM branches WHERE id = ? AND organisation_id = ?')
              .get(input.branchId, orgId);
            if (!branch) {
              throw new AppError('FORBIDDEN', 403, 'Branch does not belong to your organisation.');
            }

            const market = MARKETS[req.activeOrg!.countryCode] ?? MARKETS.KE;
            let subtotalMinor = 0;
            const preparedItems = input.items.map((item) => {
              const lineTotalMinor = computeLineTotalMinor(item.unitPriceMinor, item.qtyMilli);
              subtotalMinor += lineTotalMinor;
              return { ...item, lineTotalMinor };
            });

            const taxMinor = percentageMoney(
              { amountMinor: subtotalMinor, currency: req.activeOrg!.currency },
              market.defaultTaxRateBps
            ).amountMinor;
            const totalMinor = subtotalMinor + taxMinor;
            const poId = newId('po');
            const poCount = (db.prepare('SELECT COUNT(*) AS c FROM purchase_orders WHERE buyer_org_id = ?').get(orgId) as { c: number }).c;
            const poNumber = `PO-${new Date().getFullYear()}-${String(poCount + 1).padStart(4, '0')}`;
            const status: OrderStatus = input.submitImmediately ? 'Submitted' : 'Draft';
            const now = new Date().toISOString();

            withTransaction(db, () => {
              db.prepare(
                `INSERT INTO purchase_orders (
                  id, po_number, organisation_id, buyer_org_id, supplier_org_id, branch_id,
                  quotation_id, status, subtotal_minor, tax_minor, total_minor, currency, notes, created_by_user_id, is_demo, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
              ).run(
                poId,
                poNumber,
                orgId,
                orgId,
                input.supplierOrgId,
                input.branchId,
                input.quotationId ?? null,
                status,
                subtotalMinor,
                taxMinor,
                totalMinor,
                req.activeOrg!.currency,
                input.notes,
                req.user!.id,
                now,
                now
              );

              const insertPoi = db.prepare(
                `INSERT INTO purchase_order_items (id, purchase_order_id, product_id, item_name, unit, qty_milli, received_qty_milli, unit_price_minor, line_total_minor, currency)
                 VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
              );
              for (const item of preparedItems) {
                insertPoi.run(
                  newId('poi'),
                  poId,
                  item.productId ?? null,
                  item.itemName,
                  item.unit,
                  item.qtyMilli,
                  item.unitPriceMinor,
                  item.lineTotalMinor,
                  req.activeOrg!.currency
                );
              }

              if (status === 'Submitted') {
                db.prepare(
                  `INSERT INTO order_transitions (id, purchase_order_id, from_status, to_status, actor_user_id, actor_party, reason, created_at)
                   VALUES (?, ?, 'Draft', 'Submitted', ?, 'buyer', 'Submitted at creation', ?)`
                ).run(newId('otr'), poId, req.user!.id, now);

                createNotification(db, {
                  organisationId: input.supplierOrgId,
                  title: `Purchase Order ${poNumber}`,
                  body: `${req.activeOrg!.organisationName} submitted purchase order ${poNumber}.`,
                  linkPath: '/app/trade',
                });
              }

              writeAuditLog(db, {
                actorUserId: req.user!.id,
                organisationId: orgId,
                action: 'order.created',
                targetType: 'purchase_order',
                targetId: poId,
                changeSummary: `Created ${poNumber} (${status}) total=${totalMinor}`,
              });
            });

            return {
              purchaseOrder: {
                id: poId,
                poNumber,
                status,
                subtotalMinor,
                taxMinor,
                totalMinor,
                currency: req.activeOrg!.currency,
              },
            };
          }
        );

        res.status(exec.statusCode).json(exec.result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/trade/orders/:orderId/transition',
    writeLimiter,
    requireOrgMembership(db),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const orderId = String(req.params.orderId);
        const input = orderTransitionSchema.parse(req.body);

        const order = db.prepare('SELECT * FROM purchase_orders WHERE id = ?').get(orderId) as
          | {
              id: string;
              po_number: string;
              buyer_org_id: string;
              supplier_org_id: string;
              status: OrderStatus;
              is_demo: number;
            }
          | undefined;

        if (!order || order.is_demo === 1) {
          throw new AppError('NOT_FOUND', 404, 'Purchase order not found.');
        }

        let party: OrderActorParty;
        if (order.buyer_org_id === orgId) {
          party = 'buyer';
        } else if (order.supplier_org_id === orgId) {
          party = 'supplier';
        } else if (req.user!.platformRole === 'admin') {
          party = 'admin';
        } else {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Not a party to this purchase order.');
        }

        // Permission check per transition intent
        if (input.toStatus === 'Submitted' && !req.activeOrg!.permissions.has('orders.submit')) {
          throw new AppError('FORBIDDEN', 403, 'Missing permission: orders.submit');
        }
        if ((input.toStatus === 'Accepted' || input.toStatus === 'Rejected') && !req.activeOrg!.permissions.has('orders.accept')) {
          throw new AppError('FORBIDDEN', 403, 'Missing permission: orders.accept');
        }
        if ((input.toStatus === 'Processing' || input.toStatus === 'Dispatched' || input.toStatus === 'Partially Fulfilled') && !req.activeOrg!.permissions.has('orders.fulfill')) {
          throw new AppError('FORBIDDEN', 403, 'Missing permission: orders.fulfill');
        }
        if (input.toStatus === 'Cancelled' && !req.activeOrg!.permissions.has('orders.cancel')) {
          throw new AppError('FORBIDDEN', 403, 'Missing permission: orders.cancel');
        }
        if (input.toStatus === 'Disputed' && !req.activeOrg!.permissions.has('orders.dispute')) {
          throw new AppError('FORBIDDEN', 403, 'Missing permission: orders.dispute');
        }

        const validation = validateOrderTransition(order.status, input.toStatus, party, input.reason);
        if (!validation.allowed) {
          throw new AppError('INVALID_TRANSITION', 400, validation.error ?? 'Invalid transition.');
        }

        const now = new Date().toISOString();
        withTransaction(db, () => {
          db.prepare('UPDATE purchase_orders SET status = ?, updated_at = ? WHERE id = ?').run(
            input.toStatus,
            now,
            order.id
          );

          db.prepare(
            `INSERT INTO order_transitions (id, purchase_order_id, from_status, to_status, actor_user_id, actor_party, reason, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(newId('otr'), order.id, order.status, input.toStatus, req.user!.id, party, input.reason ?? '', now);

          // If supplier accepts, decrement published catalogue available stock if tracked
          if (input.toStatus === 'Accepted') {
            const items = db
              .prepare('SELECT product_id, qty_milli FROM purchase_order_items WHERE purchase_order_id = ?')
              .all(order.id) as Array<{ product_id: string | null; qty_milli: number }>;
            for (const item of items) {
              if (item.product_id) {
                db.prepare(
                  'UPDATE products SET available_stock_milli = MAX(0, available_stock_milli - ?), updated_at = ? WHERE id = ? AND organisation_id = ?'
                ).run(item.qty_milli, now, item.product_id, order.supplier_org_id);
              }
            }
          }

          const notifyOrgId = party === 'buyer' ? order.supplier_org_id : order.buyer_org_id;
          createNotification(db, {
            organisationId: notifyOrgId,
            title: `${order.po_number} is now ${input.toStatus}`,
            body: input.reason ? `Reason: ${input.reason}` : `Updated by ${req.activeOrg!.organisationName}.`,
            linkPath: '/app/trade',
          });

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'order.transitioned',
            targetType: 'purchase_order',
            targetId: order.id,
            changeSummary: `${order.po_number}: ${order.status} -> ${input.toStatus} (${party})`,
            reason: input.reason ?? '',
          });
        });

        res.json({ ok: true, status: input.toStatus });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
