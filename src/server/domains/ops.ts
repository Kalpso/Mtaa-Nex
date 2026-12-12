import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  inventoryCountSchema,
  receivePoGoodsSchema,
  stockMovementSchema,
  stockTransferSchema,
} from '../../shared/schemas.ts';
import { newId } from '../common/crypto.ts';
import { AppError } from '../common/errors.ts';
import { parsePagination, writeAuditLog } from '../common/audit.ts';
import {
  requireOrgMembership,
  requireOrgPermission,
  type AuthenticatedRequest,
} from '../common/auth-middleware.ts';
import { withTransaction } from '../db/database.ts';

function applyStockMovement(
  db: DatabaseSync,
  params: {
    organisationId: string;
    branchId: string;
    productId: string;
    movementType: 'receipt' | 'issue' | 'adjustment' | 'transfer_out' | 'transfer_in' | 'reservation' | 'release' | 'return';
    qtyDeltaMilli: number;
    unitCostMinor?: number;
    reorderThresholdMilli?: number;
    reason: string;
    referenceType?: string;
    referenceId?: string;
    actorUserId: string;
    currency: string;
    allowNegativeStock: boolean;
  }
) {
  const now = new Date().toISOString();
  const existing = db
    .prepare(
      'SELECT * FROM inventory_balances WHERE organisation_id = ? AND branch_id = ? AND product_id = ?'
    )
    .get(params.organisationId, params.branchId, params.productId) as
    | {
        id: string;
        on_hand_milli: number;
        reserved_milli: number;
        in_transit_milli: number;
        reorder_threshold_milli: number;
        weighted_avg_cost_minor: number;
      }
    | undefined;

  const prevOnHand = existing?.on_hand_milli ?? 0;
  const prevReserved = existing?.reserved_milli ?? 0;
  const prevAvgCost = existing?.weighted_avg_cost_minor ?? 0;

  let nextOnHand = prevOnHand;
  let nextReserved = prevReserved;
  let nextAvgCost = prevAvgCost;

  if (params.movementType === 'reservation') {
    nextReserved += params.qtyDeltaMilli;
  } else if (params.movementType === 'release') {
    nextReserved = Math.max(0, prevReserved - Math.abs(params.qtyDeltaMilli));
  } else {
    nextOnHand = prevOnHand + params.qtyDeltaMilli;
  }

  const nextAvailable = nextOnHand - nextReserved;
  if ((nextOnHand < 0 || nextAvailable < 0) && !(params.allowNegativeStock && params.movementType === 'adjustment')) {
    throw new AppError(
      'INSUFFICIENT_STOCK',
      400,
      `Negative stock blocked: resulting available stock (${nextAvailable / 1000}) cannot be negative without an authorised adjustment policy.`
    );
  }

  // Weighted average cost update on positive receipts with unit cost
  if (params.qtyDeltaMilli > 0 && params.unitCostMinor !== undefined && params.unitCostMinor > 0 && nextOnHand > 0) {
    const prevValue = BigInt(Math.max(0, prevOnHand)) * BigInt(prevAvgCost);
    const addedValue = BigInt(params.qtyDeltaMilli) * BigInt(params.unitCostMinor);
    nextAvgCost = Number((prevValue + addedValue) / BigInt(nextOnHand));
  }

  const threshold = params.reorderThresholdMilli ?? existing?.reorder_threshold_milli ?? 10000;

  if (existing) {
    db.prepare(
      `UPDATE inventory_balances
       SET on_hand_milli = ?, reserved_milli = ?, reorder_threshold_milli = ?, weighted_avg_cost_minor = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextOnHand, nextReserved, threshold, nextAvgCost, now, existing.id);
  } else {
    db.prepare(
      `INSERT INTO inventory_balances (id, organisation_id, branch_id, product_id, on_hand_milli, reserved_milli, in_transit_milli, reorder_threshold_milli, weighted_avg_cost_minor, currency, is_demo, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0, ?)`
    ).run(
      newId('bal'),
      params.organisationId,
      params.branchId,
      params.productId,
      nextOnHand,
      nextReserved,
      threshold,
      nextAvgCost,
      params.currency,
      now
    );
  }

  const movementId = newId('mov');
  db.prepare(
    `INSERT INTO stock_movements (
      id, organisation_id, branch_id, product_id, movement_type, qty_delta_milli,
      unit_cost_minor, currency, balance_after_on_hand_milli, balance_after_reserved_milli,
      reference_type, reference_id, reason, actor_user_id, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    movementId,
    params.organisationId,
    params.branchId,
    params.productId,
    params.movementType,
    params.qtyDeltaMilli,
    params.unitCostMinor ?? nextAvgCost,
    params.currency,
    nextOnHand,
    nextReserved,
    params.referenceType ?? '',
    params.referenceId ?? '',
    params.reason,
    params.actorUserId,
    now
  );

  return { movementId, onHandMilli: nextOnHand, reservedMilli: nextReserved, availableMilli: nextAvailable, weightedAvgCostMinor: nextAvgCost };
}

export function createOpsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/api/ops/balances',
    requireOrgMembership(db),
    requireOrgPermission('stock.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const branchId = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : '';

        let sql = `
          SELECT ib.*, (ib.on_hand_milli - ib.reserved_milli) AS available_milli,
                 CASE WHEN (ib.on_hand_milli - ib.reserved_milli) <= ib.reorder_threshold_milli THEN 1 ELSE 0 END AS is_low_stock,
                 b.name AS branch_name, b.code AS branch_code,
                 p.name AS product_name, p.sku, p.unit, p.category
          FROM inventory_balances ib
          JOIN branches b ON b.id = ib.branch_id
          JOIN products p ON p.id = ib.product_id
          WHERE ib.organisation_id = ?
        `;
        const params: Array<string | number> = [orgId];
        if (branchId) {
          sql += ' AND ib.branch_id = ?';
          params.push(branchId);
        }
        sql += ' ORDER BY is_low_stock DESC, p.name ASC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const rows = db.prepare(sql).all(...params);
        res.json({
          valuationMethod: 'Weighted Average Cost',
          balances: rows,
          limit,
          nextCursor: rows.length === limit ? offset + limit : null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/ops/movements',
    requireOrgMembership(db),
    requireOrgPermission('stock.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const rows = db
          .prepare(
            `SELECT sm.*, b.name AS branch_name, p.name AS product_name, p.sku, p.unit, u.full_name AS actor_name
             FROM stock_movements sm
             JOIN branches b ON b.id = sm.branch_id
             JOIN products p ON p.id = sm.product_id
             JOIN users u ON u.id = sm.actor_user_id
             WHERE sm.organisation_id = ?
             ORDER BY sm.created_at DESC LIMIT ? OFFSET ?`
          )
          .all(orgId, limit, offset);
        res.json({ movements: rows, limit, nextCursor: rows.length === limit ? offset + limit : null });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/ops/movements',
    requireOrgMembership(db),
    requireOrgPermission('stock.adjust'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace inventory is read-only.');
        }
        const input = stockMovementSchema.parse(req.body);

        const branch = db
          .prepare('SELECT id FROM branches WHERE id = ? AND organisation_id = ?')
          .get(input.branchId, orgId);
        if (!branch) {
          throw new AppError('FORBIDDEN', 403, 'Branch does not belong to active organisation.');
        }
        const product = db.prepare('SELECT id FROM products WHERE id = ? AND is_demo = 0').get(input.productId);
        if (!product) {
          throw new AppError('NOT_FOUND', 404, 'Product not found.');
        }

        const result = withTransaction(db, () => {
          const movement = applyStockMovement(db, {
            organisationId: orgId,
            branchId: input.branchId,
            productId: input.productId,
            movementType: input.movementType,
            qtyDeltaMilli: input.qtyDeltaMilli,
            unitCostMinor: input.unitCostMinor,
            reorderThresholdMilli: input.reorderThresholdMilli,
            reason: input.reason,
            referenceType: input.referenceType,
            referenceId: input.referenceId,
            actorUserId: req.user!.id,
            currency: req.activeOrg!.currency,
            allowNegativeStock: req.activeOrg!.allowNegativeStock,
          });

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: `stock.${input.movementType}`,
            targetType: 'stock_movement',
            targetId: movement.movementId,
            changeSummary: `deltaMilli=${input.qtyDeltaMilli}, onHandMilli=${movement.onHandMilli}`,
            reason: input.reason,
          });
          return movement;
        });

        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/ops/orders/:orderId/receive',
    requireOrgMembership(db),
    requireOrgPermission('stock.receive'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const orderId = String(req.params.orderId);
        const input = receivePoGoodsSchema.parse(req.body);

        const order = db
          .prepare('SELECT * FROM purchase_orders WHERE id = ? AND buyer_org_id = ? AND is_demo = 0')
          .get(orderId, orgId) as { id: string; po_number: string; status: string; currency: string } | undefined;
        if (!order) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Purchase order not found for your buyer organisation.');
        }
        if (!['Accepted', 'Processing', 'Partially Fulfilled', 'Dispatched', 'Delivered', 'Completed'].includes(order.status)) {
          throw new AppError('CONFLICT', 409, `Cannot receive goods for purchase order in "${order.status}" status.`);
        }

        const branch = db.prepare('SELECT id FROM branches WHERE id = ? AND organisation_id = ?').get(input.branchId, orgId);
        if (!branch) {
          throw new AppError('FORBIDDEN', 403, 'Branch does not belong to your organisation.');
        }

        const receipts = withTransaction(db, () => {
          const created: Array<{ poItemId: string; movementId: string }> = [];
          for (const recItem of input.items) {
            const poItem = db
              .prepare('SELECT * FROM purchase_order_items WHERE id = ? AND purchase_order_id = ?')
              .get(recItem.poItemId, order.id) as
              | {
                  id: string;
                  product_id: string | null;
                  qty_milli: number;
                  received_qty_milli: number;
                  unit_price_minor: number;
                }
              | undefined;
            if (!poItem) {
              throw new AppError('NOT_FOUND', 404, `Order item ${recItem.poItemId} not found.`);
            }
            if (poItem.received_qty_milli + recItem.receivedQtyMilli > poItem.qty_milli) {
              throw new AppError('VALIDATION_ERROR', 400, 'Received quantity cannot exceed ordered quantity.');
            }
            if (!poItem.product_id) {
              throw new AppError('VALIDATION_ERROR', 400, 'Line item is not linked to a product SKU.');
            }

            db.prepare('UPDATE purchase_order_items SET received_qty_milli = received_qty_milli + ? WHERE id = ?').run(
              recItem.receivedQtyMilli,
              poItem.id
            );

            const mov = applyStockMovement(db, {
              organisationId: orgId,
              branchId: input.branchId,
              productId: poItem.product_id,
              movementType: 'receipt',
              qtyDeltaMilli: recItem.receivedQtyMilli,
              unitCostMinor: poItem.unit_price_minor,
              reason: input.notes || `Goods received against ${order.po_number}`,
              referenceType: 'purchase_order',
              referenceId: order.id,
              actorUserId: req.user!.id,
              currency: order.currency,
              allowNegativeStock: false,
            });
            created.push({ poItemId: poItem.id, movementId: mov.movementId });
          }

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'stock.po_received',
            targetType: 'purchase_order',
            targetId: order.id,
            changeSummary: `Received ${created.length} line item(s) for ${order.po_number}`,
            reason: input.notes || 'Goods received note',
          });

          return created;
        });

        res.status(201).json({ receipts });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/ops/transfers',
    requireOrgMembership(db),
    requireOrgPermission('stock.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const rows = db
          .prepare(
            `SELECT st.*, fb.name AS from_branch_name, tb.name AS to_branch_name, p.name AS product_name, p.unit
             FROM stock_transfers st
             JOIN branches fb ON fb.id = st.from_branch_id
             JOIN branches tb ON tb.id = st.to_branch_id
             JOIN products p ON p.id = st.product_id
             WHERE st.organisation_id = ?
             ORDER BY st.created_at DESC LIMIT ? OFFSET ?`
          )
          .all(orgId, limit, offset);
        res.json({ transfers: rows, limit, nextCursor: rows.length === limit ? offset + limit : null });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/ops/transfers',
    requireOrgMembership(db),
    requireOrgPermission('stock.transfer'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = stockTransferSchema.parse(req.body);
        if (input.fromBranchId === input.toBranchId) {
          throw new AppError('VALIDATION_ERROR', 400, 'Source and destination branches must be different.');
        }

        const fromBranch = db.prepare('SELECT id FROM branches WHERE id = ? AND organisation_id = ?').get(input.fromBranchId, orgId);
        const toBranch = db.prepare('SELECT id FROM branches WHERE id = ? AND organisation_id = ?').get(input.toBranchId, orgId);
        if (!fromBranch || !toBranch) {
          throw new AppError('FORBIDDEN', 403, 'Both branches must belong to your active organisation.');
        }

        const transferId = newId('trf');
        const now = new Date().toISOString();

        withTransaction(db, () => {
          const out = applyStockMovement(db, {
            organisationId: orgId,
            branchId: input.fromBranchId,
            productId: input.productId,
            movementType: 'transfer_out',
            qtyDeltaMilli: -input.qtyMilli,
            reason: input.notes || 'Branch transfer dispatched',
            referenceType: 'stock_transfer',
            referenceId: transferId,
            actorUserId: req.user!.id,
            currency: req.activeOrg!.currency,
            allowNegativeStock: false,
          });

          // Track in-transit at destination branch
          const destBal = db
            .prepare('SELECT id FROM inventory_balances WHERE organisation_id = ? AND branch_id = ? AND product_id = ?')
            .get(orgId, input.toBranchId, input.productId) as { id: string } | undefined;

          if (destBal) {
            db.prepare('UPDATE inventory_balances SET in_transit_milli = in_transit_milli + ?, updated_at = ? WHERE id = ?').run(
              input.qtyMilli,
              now,
              destBal.id
            );
          } else {
            db.prepare(
              `INSERT INTO inventory_balances (id, organisation_id, branch_id, product_id, on_hand_milli, reserved_milli, in_transit_milli, reorder_threshold_milli, weighted_avg_cost_minor, currency, is_demo, updated_at)
               VALUES (?, ?, ?, ?, 0, 0, ?, 10000, ?, ?, 0, ?)`
            ).run(newId('bal'), orgId, input.toBranchId, input.productId, input.qtyMilli, out.weightedAvgCostMinor, req.activeOrg!.currency, now);
          }

          db.prepare(
            `INSERT INTO stock_transfers (id, organisation_id, from_branch_id, to_branch_id, product_id, qty_milli, status, notes, dispatched_by_user_id, dispatched_at, is_demo, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 'Dispatched', ?, ?, ?, 0, ?, ?)`
          ).run(transferId, orgId, input.fromBranchId, input.toBranchId, input.productId, input.qtyMilli, input.notes, req.user!.id, now, now, now);

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'stock.transfer_dispatched',
            targetType: 'stock_transfer',
            targetId: transferId,
            changeSummary: `Dispatched ${input.qtyMilli} milli-units`,
          });
        });

        res.status(201).json({ transfer: { id: transferId, status: 'Dispatched' } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/ops/transfers/:transferId/receive',
    requireOrgMembership(db),
    requireOrgPermission('stock.transfer'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const transferId = String(req.params.transferId);
        const transfer = db
          .prepare('SELECT * FROM stock_transfers WHERE id = ? AND organisation_id = ? AND is_demo = 0')
          .get(transferId, orgId) as
          | {
              id: string;
              to_branch_id: string;
              product_id: string;
              qty_milli: number;
              status: string;
            }
          | undefined;

        if (!transfer) {
          throw new AppError('NOT_FOUND', 404, 'Stock transfer not found.');
        }
        if (transfer.status !== 'Dispatched') {
          throw new AppError('CONFLICT', 409, 'Transfer is not in Dispatched status.');
        }

        const now = new Date().toISOString();
        withTransaction(db, () => {
          db.prepare(
            'UPDATE inventory_balances SET in_transit_milli = MAX(0, in_transit_milli - ?), updated_at = ? WHERE organisation_id = ? AND branch_id = ? AND product_id = ?'
          ).run(transfer.qty_milli, now, orgId, transfer.to_branch_id, transfer.product_id);

          applyStockMovement(db, {
            organisationId: orgId,
            branchId: transfer.to_branch_id,
            productId: transfer.product_id,
            movementType: 'transfer_in',
            qtyDeltaMilli: transfer.qty_milli,
            reason: `Received branch transfer ${transfer.id}`,
            referenceType: 'stock_transfer',
            referenceId: transfer.id,
            actorUserId: req.user!.id,
            currency: req.activeOrg!.currency,
            allowNegativeStock: false,
          });

          db.prepare(
            "UPDATE stock_transfers SET status = 'Received', received_by_user_id = ?, received_at = ?, updated_at = ? WHERE id = ?"
          ).run(req.user!.id, now, now, transfer.id);

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'stock.transfer_received',
            targetType: 'stock_transfer',
            targetId: transfer.id,
            changeSummary: `Received ${transfer.qty_milli} milli-units into branch ${transfer.to_branch_id}`,
          });
        });

        res.json({ ok: true, status: 'Received' });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/ops/counts',
    requireOrgMembership(db),
    requireOrgPermission('stock.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const rows = db
          .prepare(
            `SELECT ic.*, b.name AS branch_name, p.name AS product_name, p.unit
             FROM inventory_counts ic
             JOIN branches b ON b.id = ic.branch_id
             JOIN products p ON p.id = ic.product_id
             WHERE ic.organisation_id = ?
             ORDER BY ic.created_at DESC LIMIT 50`
          )
          .all(req.activeOrg!.organisationId);
        res.json({ counts: rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/ops/counts',
    requireOrgMembership(db),
    requireOrgPermission('stock.reconcile'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = inventoryCountSchema.parse(req.body);
        const bal = db
          .prepare('SELECT on_hand_milli FROM inventory_balances WHERE organisation_id = ? AND branch_id = ? AND product_id = ?')
          .get(orgId, input.branchId, input.productId) as { on_hand_milli: number } | undefined;

        const expectedMilli = bal?.on_hand_milli ?? 0;
        const varianceMilli = input.countedQtyMilli - expectedMilli;
        const countId = newId('cnt');
        const now = new Date().toISOString();

        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO inventory_counts (id, organisation_id, branch_id, product_id, expected_qty_milli, counted_qty_milli, variance_milli, reason, adjusted, actor_user_id, is_demo, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
          ).run(
            countId,
            orgId,
            input.branchId,
            input.productId,
            expectedMilli,
            input.countedQtyMilli,
            varianceMilli,
            input.reason,
            input.applyAdjustment && varianceMilli !== 0 ? 1 : 0,
            req.user!.id,
            now
          );

          if (input.applyAdjustment && varianceMilli !== 0) {
            applyStockMovement(db, {
              organisationId: orgId,
              branchId: input.branchId,
              productId: input.productId,
              movementType: 'adjustment',
              qtyDeltaMilli: varianceMilli,
              reason: `Inventory count reconciliation: ${input.reason}`,
              referenceType: 'inventory_count',
              referenceId: countId,
              actorUserId: req.user!.id,
              currency: req.activeOrg!.currency,
              allowNegativeStock: req.activeOrg!.allowNegativeStock,
            });
          }

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'stock.count_reconciled',
            targetType: 'inventory_count',
            targetId: countId,
            changeSummary: `expected=${expectedMilli}, counted=${input.countedQtyMilli}, variance=${varianceMilli}`,
            reason: input.reason,
          });
        });

        res.status(201).json({ count: { id: countId, expectedMilli, countedQtyMilli: input.countedQtyMilli, varianceMilli } });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
