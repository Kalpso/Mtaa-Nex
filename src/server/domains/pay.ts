import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  generateInvoiceSchema,
  initiatePaymentSchema,
  reconcilePaymentSchema,
  refundPaymentSchema,
} from '../../shared/schemas.ts';
import { percentageMoney } from '../../shared/money.ts';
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
import { getPaymentAdapter, mpesaSandboxAdapter } from '../integrations/payments/adapter.ts';

function recomputeInvoiceStatus(db: DatabaseSync, invoiceId: string): {
  confirmedPaidMinor: number;
  refundedMinor: number;
  netPaidMinor: number;
  balanceMinor: number;
  status: string;
} {
  const inv = db.prepare('SELECT total_minor, status, due_date FROM invoices WHERE id = ?').get(invoiceId) as {
    total_minor: number;
    status: string;
    due_date: string;
  };
  const paidRow = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM payment_records WHERE invoice_id = ? AND status = 'Confirmed'")
    .get(invoiceId) as { s: number };
  const refRow = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) AS s FROM refund_records WHERE invoice_id = ? AND status = 'Completed'")
    .get(invoiceId) as { s: number };

  const confirmedPaidMinor = paidRow.s;
  const refundedMinor = refRow.s;
  const netPaidMinor = Math.max(0, confirmedPaidMinor - refundedMinor);
  const balanceMinor = Math.max(0, inv.total_minor - netPaidMinor);

  let nextStatus = inv.status;
  if (inv.status !== 'Void' && inv.status !== 'Draft') {
    if (balanceMinor === 0 && inv.total_minor > 0) {
      nextStatus = 'Paid';
    } else if (netPaidMinor > 0) {
      nextStatus = 'Partially Paid';
    } else if (new Date(inv.due_date).getTime() < Date.now()) {
      nextStatus = 'Overdue';
    } else {
      nextStatus = 'Issued';
    }
    if (nextStatus !== inv.status) {
      db.prepare('UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?').run(
        nextStatus,
        new Date().toISOString(),
        invoiceId
      );
    }
  }

  return { confirmedPaidMinor, refundedMinor, netPaidMinor, balanceMinor, status: nextStatus };
}

export function createPayRouter(db: DatabaseSync): Router {
  const router = Router();
  const payLimiter = createRateLimiter({ bucket: 'payments', windowMs: 60_000, maxRequests: 40 });

  router.get(
    '/api/pay/invoices',
    requireOrgMembership(db),
    requireOrgPermission('invoices.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const invoices = db
          .prepare(
            `SELECT inv.*, po.po_number, issuer.name AS issuer_name, payer.name AS payer_name
             FROM invoices inv
             JOIN purchase_orders po ON po.id = inv.purchase_order_id
             JOIN organisations issuer ON issuer.id = inv.issuer_org_id
             JOIN organisations payer ON payer.id = inv.payer_org_id
             WHERE inv.issuer_org_id = ? OR inv.payer_org_id = ?
             ORDER BY inv.created_at DESC LIMIT ? OFFSET ?`
          )
          .all(orgId, orgId, limit, offset) as Array<Record<string, unknown>>;

        const getItems = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?');
        const enriched = invoices.map((inv) => {
          const calc = recomputeInvoiceStatus(db, String(inv.id));
          return {
            ...inv,
            status: calc.status,
            confirmedPaidMinor: calc.confirmedPaidMinor,
            refundedMinor: calc.refundedMinor,
            netPaidMinor: calc.netPaidMinor,
            balanceMinor: calc.balanceMinor,
            items: getItems.all(String(inv.id)),
          };
        });

        res.json({ invoices: enriched, limit, nextCursor: invoices.length === limit ? offset + limit : null });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/pay/invoices',
    payLimiter,
    requireOrgMembership(db),
    requireOrgPermission('invoices.issue'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = generateInvoiceSchema.parse(req.body);
        const idemKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;

        const exec = executeIdempotent(
          db,
          { scope: 'invoice.generate', organisationId: orgId, idempotencyKey: idemKey, payload: input, statusCode: 201 },
          () => {
            const po = db
              .prepare('SELECT * FROM purchase_orders WHERE id = ? AND (supplier_org_id = ? OR buyer_org_id = ?) AND is_demo = 0')
              .get(input.purchaseOrderId, orgId, orgId) as
              | {
                  id: string;
                  po_number: string;
                  buyer_org_id: string;
                  supplier_org_id: string;
                  subtotal_minor: number;
                  currency: string;
                }
              | undefined;
            if (!po) {
              throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Purchase order not found or access denied.');
            }

            const poItems = db
              .prepare('SELECT * FROM purchase_order_items WHERE purchase_order_id = ?')
              .all(po.id) as Array<{
              item_name: string;
              unit: string;
              qty_milli: number;
              unit_price_minor: number;
              line_total_minor: number;
            }>;

            const taxMinor = percentageMoney({ amountMinor: po.subtotal_minor, currency: po.currency }, input.taxRateBps).amountMinor;
            const totalMinor = po.subtotal_minor + taxMinor;
            const count = (db.prepare('SELECT COUNT(*) AS c FROM invoices WHERE issuer_org_id = ?').get(po.supplier_org_id) as { c: number }).c;
            const invoiceNumber = `INV-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
            const invoiceId = newId('inv');
            const now = new Date().toISOString();
            const dueDate = new Date(Date.now() + input.dueDays * 86400 * 1000).toISOString();
            const status = input.issueImmediately ? 'Issued' : 'Draft';

            withTransaction(db, () => {
              db.prepare(
                `INSERT INTO invoices (
                  id, invoice_number, organisation_id, issuer_org_id, payer_org_id, purchase_order_id,
                  status, subtotal_minor, tax_rate_bps, tax_minor, total_minor, currency, due_date, issued_at, is_demo, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
              ).run(
                invoiceId,
                invoiceNumber,
                po.supplier_org_id,
                po.supplier_org_id,
                po.buyer_org_id,
                po.id,
                status,
                po.subtotal_minor,
                input.taxRateBps,
                taxMinor,
                totalMinor,
                po.currency,
                dueDate,
                input.issueImmediately ? now : null,
                now,
                now
              );

              const insertItem = db.prepare(
                `INSERT INTO invoice_items (id, invoice_id, description, unit, qty_milli, unit_price_minor, line_total_minor)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`
              );
              for (const item of poItems) {
                insertItem.run(newId('invi'), invoiceId, item.item_name, item.unit, item.qty_milli, item.unit_price_minor, item.line_total_minor);
              }

              createNotification(db, {
                organisationId: po.buyer_org_id,
                title: `Invoice ${invoiceNumber} (${status})`,
                body: `Issued for ${po.po_number}.`,
                linkPath: '/app/pay',
              });

              writeAuditLog(db, {
                actorUserId: req.user!.id,
                organisationId: orgId,
                action: 'invoice.generated',
                targetType: 'invoice',
                targetId: invoiceId,
                changeSummary: `Generated ${invoiceNumber} for ${po.po_number} total=${totalMinor}`,
              });
            });

            return { invoice: { id: invoiceId, invoiceNumber, status, subtotalMinor: po.subtotal_minor, taxMinor, totalMinor, currency: po.currency } };
          }
        );

        res.status(exec.statusCode).json(exec.result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/pay/payments',
    requireOrgMembership(db),
    requireOrgPermission('invoices.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const payments = db
          .prepare(
            `SELECT pr.*, inv.invoice_number
             FROM payment_records pr
             JOIN invoices inv ON inv.id = pr.invoice_id
             WHERE pr.payer_org_id = ? OR pr.payee_org_id = ?
             ORDER BY pr.created_at DESC LIMIT ? OFFSET ?`
          )
          .all(orgId, orgId, limit, offset) as Array<Record<string, unknown>>;

        const getEvents = db.prepare('SELECT * FROM payment_events WHERE payment_id = ? ORDER BY created_at ASC');
        const getRecs = db.prepare('SELECT * FROM reconciliation_records WHERE payment_id = ? ORDER BY created_at DESC');

        res.json({
          payments: payments.map((p) => ({
            ...p,
            events: getEvents.all(String(p.id)),
            reconciliations: getRecs.all(String(p.id)),
          })),
          limit,
          nextCursor: payments.length === limit ? offset + limit : null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/pay/payments/initiate',
    payLimiter,
    requireOrgMembership(db),
    requireOrgPermission('payments.initiate'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo payments are read-only examples.');
        }
        const input = initiatePaymentSchema.parse(req.body);
        const idemKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;

        const inv = db
          .prepare('SELECT * FROM invoices WHERE id = ? AND (payer_org_id = ? OR issuer_org_id = ?) AND is_demo = 0')
          .get(input.invoiceId, orgId, orgId) as
          | {
              id: string;
              invoice_number: string;
              payer_org_id: string;
              issuer_org_id: string;
              currency: string;
              status: string;
            }
          | undefined;
        if (!inv) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Invoice not found or access denied.');
        }
        if (inv.status === 'Void' || inv.status === 'Paid') {
          throw new AppError('CONFLICT', 409, `Invoice is already ${inv.status}.`);
        }

        const adapter = getPaymentAdapter(input.method);
        const paymentId = newId('pay');
        const adapterResult = await adapter.initiate({
          paymentId,
          amountMinor: input.amountMinor,
          currency: inv.currency,
          phoneNumber: input.phoneNumber,
          accountReference: inv.invoice_number,
          externalReference: input.externalReference,
        });

        const exec = executeIdempotent(
          db,
          { scope: 'payment.initiate', organisationId: orgId, idempotencyKey: idemKey, payload: input, statusCode: 201 },
          () => {
            const now = new Date().toISOString();
            withTransaction(db, () => {
              db.prepare(
                `INSERT INTO payment_records (
                  id, organisation_id, invoice_id, payer_org_id, payee_org_id, provider, method,
                  amount_minor, currency, status, provider_checkout_id, provider_receipt, external_reference,
                  is_sandbox, is_demo, initiated_by_user_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
              ).run(
                paymentId,
                orgId,
                inv.id,
                inv.payer_org_id,
                inv.issuer_org_id,
                adapterResult.provider,
                input.method,
                input.amountMinor,
                inv.currency,
                adapterResult.status,
                adapterResult.checkoutRequestId,
                adapterResult.providerReceipt ?? null,
                input.externalReference ?? null,
                adapterResult.isSandbox ? 1 : 0,
                req.user!.id,
                now,
                now
              );

              db.prepare(
                `INSERT INTO payment_events (id, payment_id, event_type, status, provider_ref, payload_summary, created_at)
                 VALUES (?, ?, 'payment.initiated', ?, ?, ?, ?)`
              ).run(newId('pev'), paymentId, adapterResult.status, adapterResult.checkoutRequestId, adapterResult.message, now);

              writeAuditLog(db, {
                actorUserId: req.user!.id,
                organisationId: orgId,
                action: 'payment.initiated',
                targetType: 'payment_record',
                targetId: paymentId,
                changeSummary: `Initiated ${input.method} for ${inv.invoice_number} amount=${input.amountMinor}`,
              });
            });

            return {
              payment: {
                id: paymentId,
                invoiceId: inv.id,
                status: adapterResult.status,
                provider: adapterResult.provider,
                checkoutRequestId: adapterResult.checkoutRequestId,
                isSandbox: adapterResult.isSandbox,
                message: adapterResult.message,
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

  async function processVerifiedCallback(tokenParam: string, body: unknown) {
    const verified = mpesaSandboxAdapter.verifyCallback(tokenParam, body);
    if (!verified) {
      throw new AppError('FORBIDDEN', 403, 'Callback verification failed.');
    }

    const payment = db
      .prepare('SELECT * FROM payment_records WHERE provider_checkout_id = ?')
      .get(verified.checkoutRequestId) as
      | {
          id: string;
          organisation_id: string;
          invoice_id: string;
          amount_minor: number;
          currency: string;
          status: string;
          is_demo: number;
        }
      | undefined;

    if (!payment || payment.is_demo === 1) {
      throw new AppError('NOT_FOUND', 404, 'Matching pending payment record not found.');
    }
    if (payment.amount_minor !== verified.amountMinor || payment.currency !== verified.currency) {
      throw new AppError('VALIDATION_ERROR', 400, 'Callback amount or currency does not match payment record.');
    }

    return executeIdempotent(
      db,
      {
        scope: 'payment.callback',
        organisationId: payment.organisation_id,
        idempotencyKey: `cb:${verified.checkoutRequestId}:${verified.resultCode}`,
        payload: verified,
        statusCode: 200,
      },
      () => {
        if (payment.status === 'Confirmed') {
          return { ok: true, status: 'Confirmed', alreadyConfirmed: true };
        }
        const now = new Date().toISOString();
        const mappedStatus = mpesaSandboxAdapter.mapProviderStatus(verified.resultCode);
        const receipt = verified.receiptNumber ?? `SBX${verified.checkoutRequestId.slice(-8)}`;

        withTransaction(db, () => {
          db.prepare('UPDATE payment_records SET status = ?, provider_receipt = ?, updated_at = ? WHERE id = ?').run(
            mappedStatus,
            receipt,
            now,
            payment.id
          );
          db.prepare(
            `INSERT INTO payment_events (id, payment_id, event_type, status, provider_ref, payload_summary, created_at)
             VALUES (?, ?, 'payment.callback_verified', ?, ?, ?, ?)`
          ).run(newId('pev'), payment.id, mappedStatus, receipt, verified.rawSummary, now);

          if (mappedStatus === 'Confirmed') {
            recomputeInvoiceStatus(db, payment.invoice_id);
          }
        });

        return { ok: true, status: mappedStatus, receiptNumber: receipt };
      }
    );
  }

  router.post('/api/integrations/mpesa/callback/:token', payLimiter, async (req, res, next) => {
    try {
      const exec = await processVerifiedCallback(String(req.params.token), req.body);
      res.status(exec.statusCode).json(exec.result);
    } catch (err) {
      next(err);
    }
  });

  // Sandbox verification helper exercising exact callback verification + status query pipeline
  router.post(
    '/api/pay/payments/:paymentId/sandbox-confirm',
    payLimiter,
    requireOrgMembership(db),
    requireOrgPermission('payments.reconcile'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const paymentId = String(req.params.paymentId);
        const payment = db
          .prepare('SELECT * FROM payment_records WHERE id = ? AND (payer_org_id = ? OR payee_org_id = ?) AND is_demo = 0')
          .get(paymentId, orgId, orgId) as
          | {
              id: string;
              invoice_id: string;
              amount_minor: number;
              currency: string;
              provider_checkout_id: string;
              is_sandbox: number;
              status: string;
            }
          | undefined;

        if (!payment) {
          throw new AppError('NOT_FOUND', 404, 'Payment record not found.');
        }
        if (payment.is_sandbox !== 1) {
          throw new AppError('FORBIDDEN', 403, 'Sandbox confirmation is only permitted for sandbox payments.');
        }

        const queried = await mpesaSandboxAdapter.queryStatus(payment.provider_checkout_id);
        const exec = await processVerifiedCallback(mpesaSandboxAdapter.getCallbackSecret(), {
          checkoutRequestId: payment.provider_checkout_id,
          resultCode: 0,
          amountMinor: payment.amount_minor,
          currency: payment.currency,
          receiptNumber: queried.receiptNumber,
        });

        res.status(exec.statusCode).json(exec.result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/pay/reconcile',
    payLimiter,
    requireOrgMembership(db),
    requireOrgPermission('payments.reconcile'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo records cannot enter real reconciliation.');
        }
        const input = reconcilePaymentSchema.parse(req.body);
        const payment = db
          .prepare('SELECT * FROM payment_records WHERE id = ? AND (payer_org_id = ? OR payee_org_id = ?)')
          .get(input.paymentId, orgId, orgId) as
          | { id: string; amount_minor: number; currency: string; status: string; is_demo: number }
          | undefined;
        const invoice = db
          .prepare('SELECT * FROM invoices WHERE id = ? AND (issuer_org_id = ? OR payer_org_id = ?)')
          .get(input.invoiceId, orgId, orgId) as { id: string; is_demo: number } | undefined;

        if (!payment || !invoice || payment.is_demo === 1 || invoice.is_demo === 1) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Payment or invoice not found, or demo/live separation violated.');
        }

        const recId = newId('rec');
        const now = new Date().toISOString();

        withTransaction(db, () => {
          // If manual reference payment was Pending and is manually matched, mark Confirmed append-only event
          if (payment.status === 'Pending' && input.status === 'matched') {
            db.prepare("UPDATE payment_records SET status = 'Confirmed', updated_at = ? WHERE id = ?").run(now, payment.id);
            db.prepare(
              `INSERT INTO payment_events (id, payment_id, event_type, status, provider_ref, payload_summary, created_at)
               VALUES (?, ?, 'payment.manually_confirmed', 'Confirmed', ?, ?, ?)`
            ).run(newId('pev'), payment.id, payment.id, `Manual reconciliation: ${input.reason}`, now);
            recomputeInvoiceStatus(db, invoice.id);
          }

          db.prepare(
            `INSERT INTO reconciliation_records (id, organisation_id, payment_id, invoice_id, status, matched_amount_minor, currency, reason, reconciled_by_user_id, is_demo, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
          ).run(recId, orgId, payment.id, invoice.id, input.status, payment.amount_minor, payment.currency, input.reason, req.user!.id, now);

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'payment.reconciled',
            targetType: 'reconciliation_record',
            targetId: recId,
            changeSummary: `Reconciled payment ${payment.id} -> invoice ${invoice.id} (${input.status})`,
            reason: input.reason,
          });
        });

        res.status(201).json({ reconciliation: { id: recId, status: input.status } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/pay/refunds',
    payLimiter,
    requireOrgMembership(db),
    requireOrgPermission('payments.refund'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const input = refundPaymentSchema.parse(req.body);
        const idemKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;

        const exec = executeIdempotent(
          db,
          { scope: 'payment.refund', organisationId: orgId, idempotencyKey: idemKey, payload: input, statusCode: 201 },
          () => {
            const payment = db
              .prepare('SELECT * FROM payment_records WHERE id = ? AND (payee_org_id = ? OR payer_org_id = ?) AND is_demo = 0')
              .get(input.paymentId, orgId, orgId) as
              | { id: string; invoice_id: string; amount_minor: number; currency: string; status: string }
              | undefined;
            if (!payment || payment.status !== 'Confirmed') {
              throw new AppError('CONFLICT', 409, 'Only confirmed real payments can be refunded.');
            }
            if (input.amountMinor > payment.amount_minor) {
              throw new AppError('VALIDATION_ERROR', 400, 'Refund cannot exceed confirmed payment amount.');
            }

            const refundId = newId('ref');
            const now = new Date().toISOString();
            withTransaction(db, () => {
              db.prepare(
                `INSERT INTO refund_records (id, organisation_id, payment_id, invoice_id, amount_minor, currency, reason, status, actor_user_id, is_demo, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'Completed', ?, 0, ?)`
              ).run(refundId, orgId, payment.id, payment.invoice_id, input.amountMinor, payment.currency, input.reason, req.user!.id, now);

              db.prepare(
                `INSERT INTO payment_events (id, payment_id, event_type, status, provider_ref, payload_summary, created_at)
                 VALUES (?, ?, 'payment.refunded', 'Refunded', ?, ?, ?)`
              ).run(newId('pev'), payment.id, refundId, input.reason, now);

              recomputeInvoiceStatus(db, payment.invoice_id);

              writeAuditLog(db, {
                actorUserId: req.user!.id,
                organisationId: orgId,
                action: 'payment.refunded',
                targetType: 'refund_record',
                targetId: refundId,
                changeSummary: `Refunded ${input.amountMinor} ${payment.currency} against payment ${payment.id}`,
                reason: input.reason,
              });
            });

            return { refund: { id: refundId, amountMinor: input.amountMinor, currency: payment.currency } };
          }
        );

        res.status(exec.statusCode).json(exec.result);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
