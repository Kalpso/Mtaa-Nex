import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { subscriptionChangeSchema, supportTicketSchema } from '../../shared/schemas.ts';
import { SUBSCRIPTION_PLANS, type PlanCode } from '../../shared/subscriptions.ts';
import { newId } from '../common/crypto.ts';
import { AppError } from '../common/errors.ts';
import { executeIdempotent } from '../common/idempotency.ts';
import { writeAuditLog } from '../common/audit.ts';
import {
  requireAuth,
  requireOrgMembership,
  requireOrgPermission,
  type AuthenticatedRequest,
} from '../common/auth-middleware.ts';
import { withTransaction } from '../db/database.ts';

export function createSubscriptionsRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/api/subscriptions/current',
    requireOrgMembership(db),
    requireOrgPermission('billing.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const sub = db.prepare('SELECT * FROM subscriptions WHERE organisation_id = ?').get(orgId) as
          | { plan_code: PlanCode; status: string; billing_mode: string; renewal_date: string }
          | undefined;

        const planCode = sub?.plan_code ?? 'STARTER';
        const branchCount = (db.prepare('SELECT COUNT(*) AS c FROM branches WHERE organisation_id = ?').get(orgId) as { c: number }).c;
        const memberCount = (db.prepare("SELECT COUNT(*) AS c FROM organisation_memberships WHERE organisation_id = ? AND status = 'active'").get(orgId) as { c: number }).c;
        const monthPrefix = new Date().toISOString().slice(0, 7);
        const monthlyOrders = (
          db
            .prepare("SELECT COUNT(*) AS c FROM purchase_orders WHERE buyer_org_id = ? AND created_at LIKE ?")
            .get(orgId, `${monthPrefix}%`) as { c: number }
        ).c;

        const invoices = db
          .prepare('SELECT * FROM subscription_invoices WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 20')
          .all(orgId);

        res.json({
          billingConfigured: false,
          billingNotice: 'Billing provider and commercial terms are not yet configured. No real charges are processed.',
          currentSubscription: {
            planCode,
            plan: SUBSCRIPTION_PLANS[planCode],
            status: sub?.status ?? 'Pending Billing Setup',
            renewalDate: sub?.renewal_date ?? new Date().toISOString(),
          },
          usage: {
            branches: branchCount,
            teamMembers: memberCount,
            monthlyOrders,
          },
          plans: Object.values(SUBSCRIPTION_PLANS),
          invoices,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/subscriptions/change',
    requireOrgMembership(db),
    requireOrgPermission('billing.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace subscriptions cannot be modified.');
        }
        const input = subscriptionChangeSchema.parse(req.body);
        const idemKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;

        const exec = executeIdempotent(
          db,
          { scope: 'subscription.change', organisationId: orgId, idempotencyKey: idemKey, payload: input, statusCode: 200 },
          () => {
            const plan = SUBSCRIPTION_PLANS[input.planCode];
            const now = new Date().toISOString();
            const renewal = new Date(Date.now() + 30 * 86400 * 1000).toISOString();

            withTransaction(db, () => {
              db.prepare(
                `UPDATE subscriptions SET plan_code = ?, status = 'Pending Billing Setup', renewal_date = ?, updated_at = ?
                 WHERE organisation_id = ?`
              ).run(plan.code, renewal, now, orgId);

              db.prepare(
                `INSERT INTO subscription_invoices (id, organisation_id, plan_code, amount_minor, currency, status, note, created_at)
                 VALUES (?, ?, ?, 0, ?, 'No Charge (Billing Pending)', ?, ?)`
              ).run(
                newId('subinv'),
                orgId,
                plan.code,
                plan.currency,
                `Plan entitlement switched to ${plan.name}. List price ${plan.priceMinor ?? 0} minor units not charged until billing provider configured.`,
                now
              );

              writeAuditLog(db, {
                actorUserId: req.user!.id,
                organisationId: orgId,
                action: 'subscription.changed',
                targetType: 'subscription',
                targetId: orgId,
                changeSummary: `Switched subscription entitlement to ${plan.code} (no billing charge)`,
                reason: input.reason,
              });
            });

            return { ok: true, planCode: plan.code, status: 'Pending Billing Setup', chargedMinor: 0 };
          }
        );

        res.status(exec.statusCode).json(exec.result);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = typeof req.headers['x-organisation-id'] === 'string' ? req.headers['x-organisation-id'].trim() : '';
      let verifiedOrgId = '';
      if (orgId) {
        const memberOrDemo = db
          .prepare(
            `SELECT o.id
             FROM organisations o
             LEFT JOIN organisation_memberships m
               ON m.organisation_id = o.id AND m.user_id = ? AND m.status = 'active'
             WHERE o.id = ? AND (o.is_demo = 1 OR m.id IS NOT NULL)`
          )
          .get(req.user!.id, orgId) as { id: string } | undefined;
        if (!memberOrDemo) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Not authorised to view notifications for this organisation.');
        }
        verifiedOrgId = memberOrDemo.id;
      }

      const rows = db
        .prepare(
          `SELECT * FROM notifications
           WHERE user_id = ? OR (? != '' AND organisation_id = ?)
           ORDER BY created_at DESC LIMIT 30`
        )
        .all(req.user!.id, verifiedOrgId, verifiedOrgId);
      res.json({ notifications: rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const notifId = String(req.params.id);
      const notif = db
        .prepare(
          `SELECT n.id
           FROM notifications n
           LEFT JOIN organisation_memberships m
             ON m.organisation_id = n.organisation_id AND m.user_id = ? AND m.status = 'active'
           WHERE n.id = ? AND (n.user_id = ? OR m.id IS NOT NULL)`
        )
        .get(req.user!.id, notifId, req.user!.id) as { id: string } | undefined;

      if (!notif) {
        throw new AppError('NOT_FOUND', 404, 'Notification not found.');
      }

      db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(notifId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/support/tickets', requireOrgMembership(db), (req: AuthenticatedRequest, res, next) => {
    try {
      const rows = db
        .prepare('SELECT * FROM support_tickets WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 50')
        .all(req.activeOrg!.organisationId);
      res.json({ tickets: rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/support/tickets', requireOrgMembership(db), (req: AuthenticatedRequest, res, next) => {
    try {
      const input = supportTicketSchema.parse(req.body);
      const id = newId('tkt');
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO support_tickets (id, organisation_id, user_id, subject, category, description, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'Open', ?, ?)`
      ).run(id, req.activeOrg!.organisationId, req.user!.id, input.subject, input.category, input.description, now, now);

      res.status(201).json({ ticket: { id, status: 'Open', subject: input.subject } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
