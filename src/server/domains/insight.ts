import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  requireOrgMembership,
  requireOrgPermission,
  type AuthenticatedRequest,
} from '../common/auth-middleware.ts';

export function createInsightRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/api/insight/dashboard',
    requireOrgMembership(db),
    requireOrgPermission('org.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const isDemo = req.activeOrg!.isDemo ? 1 : 0;
        const days = Math.min(365, Math.max(7, Number(req.query.days ?? 90) || 90));
        const sinceIso = new Date(Date.now() - days * 86400 * 1000).toISOString();

        // Procurement volume & order completion rate (real records matching org's isDemo flag)
        const orderStats = db
          .prepare(
            `SELECT COUNT(*) AS total_orders,
                    COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled', 'Rejected', 'Draft') THEN total_minor ELSE 0 END), 0) AS procurement_volume_minor,
                    SUM(CASE WHEN status IN ('Delivered', 'Completed') THEN 1 ELSE 0 END) AS completed_orders
             FROM purchase_orders
             WHERE (buyer_org_id = ? OR supplier_org_id = ?) AND is_demo = ? AND created_at >= ?`
          )
          .get(orgId, orgId, isDemo, sinceIso) as {
          total_orders: number;
          procurement_volume_minor: number;
          completed_orders: number | null;
        };

        // Inventory valuation & stock-outs
        const stockStats = db
          .prepare(
            `SELECT COUNT(*) AS sku_count,
                    SUM(CASE WHEN (on_hand_milli - reserved_milli) <= reorder_threshold_milli THEN 1 ELSE 0 END) AS low_stock_count,
                    SUM(CASE WHEN (on_hand_milli - reserved_milli) <= 0 THEN 1 ELSE 0 END) AS stock_out_count,
                    COALESCE(SUM(CAST((on_hand_milli * 1.0 / 1000.0) * weighted_avg_cost_minor AS INTEGER)), 0) AS stock_value_minor
             FROM inventory_balances
             WHERE organisation_id = ? AND is_demo = ?`
          )
          .get(orgId, isDemo) as {
          sku_count: number;
          low_stock_count: number | null;
          stock_out_count: number | null;
          stock_value_minor: number;
        };

        // Inventory turnover proxy: total issues in period / average stock on hand
        const issuedStats = db
          .prepare(
            `SELECT COALESCE(SUM(ABS(qty_delta_milli)), 0) AS issued_milli
             FROM stock_movements
             WHERE organisation_id = ? AND is_demo = ? AND movement_type IN ('issue', 'transfer_out') AND created_at >= ?`
          )
          .get(orgId, isDemo, sinceIso) as { issued_milli: number };
        const onHandTotal = db
          .prepare('SELECT COALESCE(SUM(on_hand_milli), 0) AS total_milli FROM inventory_balances WHERE organisation_id = ? AND is_demo = ?')
          .get(orgId, isDemo) as { total_milli: number };

        // Delivery performance
        const deliveryStats = db
          .prepare(
            `SELECT COUNT(*) AS total_shipments,
                    SUM(CASE WHEN status = 'Delivered' THEN 1 ELSE 0 END) AS delivered_shipments,
                    SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) AS failed_shipments
             FROM shipments
             WHERE (buyer_org_id = ? OR supplier_org_id = ?) AND is_demo = ? AND created_at >= ?`
          )
          .get(orgId, orgId, isDemo, sinceIso) as {
          total_shipments: number;
          delivered_shipments: number | null;
          failed_shipments: number | null;
        };

        // Invoices & Reconciliation rate
        const invoiceStats = db
          .prepare(
            `SELECT COUNT(*) AS total_invoices,
                    SUM(CASE WHEN status IN ('Issued', 'Partially Paid', 'Overdue') THEN 1 ELSE 0 END) AS open_invoices,
                    COALESCE(SUM(CASE WHEN status IN ('Issued', 'Partially Paid', 'Overdue') THEN total_minor ELSE 0 END), 0) AS outstanding_gross_minor
             FROM invoices
             WHERE (issuer_org_id = ? OR payer_org_id = ?) AND is_demo = ? AND created_at >= ?`
          )
          .get(orgId, orgId, isDemo, sinceIso) as {
          total_invoices: number;
          open_invoices: number | null;
          outstanding_gross_minor: number;
        };

        const paymentStats = db
          .prepare(
            `SELECT COUNT(*) AS total_payments,
                    SUM(CASE WHEN status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed_payments
             FROM payment_records
             WHERE (payer_org_id = ? OR payee_org_id = ?) AND is_demo = ? AND created_at >= ?`
          )
          .get(orgId, orgId, isDemo, sinceIso) as {
          total_payments: number;
          confirmed_payments: number | null;
        };

        const reconciledCount = (
          db
            .prepare(
              `SELECT COUNT(DISTINCT payment_id) AS c
               FROM reconciliation_records
               WHERE organisation_id = ? AND is_demo = ? AND status = 'matched' AND created_at >= ?`
            )
            .get(orgId, isDemo, sinceIso) as { c: number }
        ).c;

        // Monthly purchasing trend (grouped by YYYY-MM from real records)
        const monthlyTrend = db
          .prepare(
            `SELECT substr(created_at, 1, 7) AS month,
                    COUNT(*) AS order_count,
                    COALESCE(SUM(total_minor), 0) AS volume_minor
             FROM purchase_orders
             WHERE (buyer_org_id = ? OR supplier_org_id = ?) AND is_demo = ? AND status NOT IN ('Cancelled', 'Rejected', 'Draft')
             GROUP BY substr(created_at, 1, 7)
             ORDER BY month ASC
             LIMIT 12`
          )
          .all(orgId, orgId, isDemo);

        // Branch performance
        const branchSummary = db
          .prepare(
            `SELECT b.id, b.name, b.code, b.region,
                    COUNT(DISTINCT ib.product_id) AS tracked_skus,
                    COALESCE(SUM(ib.on_hand_milli), 0) AS total_on_hand_milli,
                    COALESCE(SUM(CAST((ib.on_hand_milli * 1.0 / 1000.0) * ib.weighted_avg_cost_minor AS INTEGER)), 0) AS valuation_minor
             FROM branches b
             LEFT JOIN inventory_balances ib ON ib.branch_id = b.id
             WHERE b.organisation_id = ?
             GROUP BY b.id`
          )
          .all(orgId);

        // Supplier performance
        const supplierPerf = db
          .prepare(
            `SELECT s.id AS supplier_org_id, s.name AS supplier_name,
                    COUNT(*) AS order_count,
                    SUM(CASE WHEN po.status IN ('Delivered', 'Completed') THEN 1 ELSE 0 END) AS fulfilled_count,
                    COALESCE(SUM(po.total_minor), 0) AS spend_minor
             FROM purchase_orders po
             JOIN organisations s ON s.id = po.supplier_org_id
             WHERE po.buyer_org_id = ? AND po.is_demo = ? AND po.created_at >= ?
             GROUP BY s.id
             ORDER BY spend_minor DESC
             LIMIT 10`
          )
          .all(orgId, isDemo, sinceIso);

        const completionRatePct =
          orderStats.total_orders > 0
            ? Math.round(((orderStats.completed_orders ?? 0) / orderStats.total_orders) * 1000) / 10
            : null;
        const deliveryRatePct =
          deliveryStats.total_shipments > 0
            ? Math.round(((deliveryStats.delivered_shipments ?? 0) / deliveryStats.total_shipments) * 1000) / 10
            : null;
        const reconciliationRatePct =
          (paymentStats.confirmed_payments ?? 0) > 0
            ? Math.round((reconciledCount / (paymentStats.confirmed_payments ?? 1)) * 1000) / 10
            : null;
        const inventoryTurnover =
          onHandTotal.total_milli > 0
            ? Math.round((issuedStats.issued_milli / onHandTotal.total_milli) * 100) / 100
            : null;

        res.json({
          dataPeriod: {
            days,
            sinceIso,
            untilIso: new Date().toISOString(),
            isDemo: isDemo === 1,
          },
          currency: req.activeOrg!.currency,
          definitions: {
            procurementVolume: 'Sum of purchase_orders.total_minor excluding Draft, Rejected, and Cancelled orders within period.',
            orderCompletionRate: 'Percentage of purchase orders reaching Delivered or Completed status within period.',
            inventoryTurnover: 'Ratio of issued/transferred-out milli-units to current on-hand milli-units.',
            stockOutFrequency: 'Count of branch SKU balances where available (on_hand - reserved) <= 0.',
            deliveryPerformance: 'Percentage of shipments reaching Delivered status without failure.',
            reconciliationRate: 'Percentage of Confirmed payments with a matched reconciliation record.',
          },
          metrics: {
            totalOrders: orderStats.total_orders,
            completedOrders: orderStats.completed_orders ?? 0,
            procurementVolumeMinor: orderStats.procurement_volume_minor,
            orderCompletionRatePct: completionRatePct,
            trackedSkus: stockStats.sku_count,
            lowStockCount: stockStats.low_stock_count ?? 0,
            stockOutCount: stockStats.stock_out_count ?? 0,
            stockValuationMinor: stockStats.stock_value_minor,
            inventoryTurnover,
            totalShipments: deliveryStats.total_shipments,
            deliveredShipments: deliveryStats.delivered_shipments ?? 0,
            failedShipments: deliveryStats.failed_shipments ?? 0,
            deliveryPerformancePct: deliveryRatePct,
            openInvoices: invoiceStats.open_invoices ?? 0,
            outstandingGrossMinor: invoiceStats.outstanding_gross_minor,
            reconciliationRatePct,
          },
          monthlyTrend,
          branchSummary,
          supplierPerformance: supplierPerf,
          forecasting: {
            status: 'Not available',
            minimumHistoryMonthsRequired: 6,
            observedMonths: monthlyTrend.length,
            assumptions: 'Demand forecasting requires at least 6 continuous months of verified order and stock movement history.',
            confidenceLimits: 'Not applicable — no forecast model active.',
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
