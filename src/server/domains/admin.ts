import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { resolveDisputeSchema, verificationDecisionSchema } from '../../shared/schemas.ts';
import { newId } from '../common/crypto.ts';
import { AppError } from '../common/errors.ts';
import { createNotification, parsePagination, writeAuditLog } from '../common/audit.ts';
import { requirePlatformPermission, type AuthenticatedRequest } from '../common/auth-middleware.ts';
import { withTransaction } from '../db/database.ts';

export function createAdminRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/api/admin/overview',
    requirePlatformPermission('platform.analytics.read'),
    (_req: AuthenticatedRequest, res, next) => {
      try {
        // Strictly exclude demo data (is_demo = 0) from all platform analytics
        const orgCounts = db
          .prepare(
            `SELECT COUNT(*) AS total_orgs,
                    SUM(CASE WHEN verification_status = 'Pending' THEN 1 ELSE 0 END) AS pending_verifications,
                    SUM(CASE WHEN verification_status = 'Approved' THEN 1 ELSE 0 END) AS approved_orgs
             FROM organisations WHERE is_demo = 0`
          )
          .get() as Record<string, number>;

        const userCount = (
          db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_demo = 0').get() as { c: number }
        ).c;

        const orderStats = db
          .prepare(
            `SELECT COUNT(*) AS total_orders,
                    COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled', 'Rejected', 'Draft') THEN total_minor ELSE 0 END), 0) AS gmv_minor
             FROM purchase_orders WHERE is_demo = 0`
          )
          .get() as Record<string, number>;

        const confirmedPayments = db
          .prepare(
            `SELECT COUNT(*) AS count, COALESCE(SUM(amount_minor), 0) AS total_minor
             FROM payment_records WHERE is_demo = 0 AND status = 'Confirmed'`
          )
          .get() as Record<string, number>;

        const openDisputes = (
          db.prepare("SELECT COUNT(*) AS c FROM disputes WHERE is_demo = 0 AND status != 'Resolved'").get() as { c: number }
        ).c;

        const openTickets = (
          db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE status IN ('Open', 'In Review')").get() as { c: number }
        ).c;

        res.json({
          excludesDemoData: true,
          platformStats: {
            totalRealOrganisations: orgCounts.total_orgs ?? 0,
            pendingVerifications: orgCounts.pending_verifications ?? 0,
            approvedOrganisations: orgCounts.approved_orgs ?? 0,
            totalRealUsers: userCount,
            totalRealOrders: orderStats.total_orders ?? 0,
            realTradeVolumeMinor: orderStats.gmv_minor ?? 0,
            confirmedPaymentsCount: confirmedPayments.count ?? 0,
            confirmedPaymentsMinor: confirmedPayments.total_minor ?? 0,
            openDisputes,
            openTickets,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/admin/organisations',
    requirePlatformPermission('platform.orgs.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const rows = db
          .prepare(
            `SELECT o.*, s.plan_code, s.status AS subscription_status,
                    (SELECT COUNT(*) FROM verification_documents d WHERE d.organisation_id = o.id) AS doc_count
             FROM organisations o
             LEFT JOIN subscriptions s ON s.organisation_id = o.id
             WHERE o.is_demo = 0
             ORDER BY (o.verification_status = 'Pending') DESC, o.created_at DESC
             LIMIT ? OFFSET ?`
          )
          .all(limit, offset) as Array<Record<string, unknown>>;

        const getDocs = db.prepare(
          'SELECT id, document_type, file_name, mime_type, size_bytes, created_at FROM verification_documents WHERE organisation_id = ?'
        );

        res.json({
          organisations: rows.map((o) => ({
            ...o,
            documents: getDocs.all(String(o.id)),
          })),
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/admin/verifications/:orgId/decide',
    requirePlatformPermission('platform.verifications.decide'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = String(req.params.orgId);
        const input = verificationDecisionSchema.parse(req.body);
        const org = db.prepare('SELECT id, name, is_demo FROM organisations WHERE id = ?').get(orgId) as
          | { id: string; name: string; is_demo: number }
          | undefined;

        if (!org || org.is_demo === 1) {
          throw new AppError('NOT_FOUND', 404, 'Real organisation not found.');
        }

        const now = new Date().toISOString();
        const verifiedAt = input.status === 'Approved' ? now : null;

        withTransaction(db, () => {
          db.prepare('UPDATE organisations SET verification_status = ?, verified_at = ?, updated_at = ? WHERE id = ?').run(
            input.status,
            verifiedAt,
            now,
            org.id
          );

          db.prepare(
            `INSERT INTO business_verifications (id, organisation_id, status, reviewer_user_id, reason, submitted_by_user_id, decided_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(newId('ver'), org.id, input.status, req.user!.id, input.reason, req.user!.id, now, now, now);

          createNotification(db, {
            organisationId: org.id,
            title: `Verification status: ${input.status}`,
            body: input.reason,
            linkPath: '/app/settings',
          });

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: org.id,
            action: 'verification.decided',
            targetType: 'organisation',
            targetId: org.id,
            changeSummary: `Set verification status of "${org.name}" to ${input.status}`,
            reason: input.reason,
          });
        });

        res.json({ ok: true, status: input.status, verifiedAt });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/admin/users',
    requirePlatformPermission('platform.orgs.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const users = db
          .prepare(
            'SELECT id, full_name, email, phone, platform_role, is_suspended, created_at FROM users WHERE is_demo = 0 ORDER BY created_at DESC LIMIT ? OFFSET ?'
          )
          .all(limit, offset);
        res.json({ users });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/admin/users/:userId/suspend',
    requirePlatformPermission('platform.orgs.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const userId = String(req.params.userId);
        const body = z
          .object({
            suspended: z.boolean(),
            reason: z.string().trim().min(5).max(400),
          })
          .parse(req.body);

        if (userId === req.user!.id) {
          throw new AppError('CONFLICT', 409, 'You cannot suspend your own administrator account.');
        }

        const now = new Date().toISOString();
        withTransaction(db, () => {
          db.prepare('UPDATE users SET is_suspended = ?, updated_at = ? WHERE id = ? AND is_demo = 0').run(
            body.suspended ? 1 : 0,
            now,
            userId
          );
          if (body.suspended) {
            db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, userId);
          }
          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: null,
            action: body.suspended ? 'user.suspended' : 'user.unsuspended',
            targetType: 'user',
            targetId: userId,
            changeSummary: `Set is_suspended=${body.suspended}`,
            reason: body.reason,
          });
        });

        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/admin/disputes',
    requirePlatformPermission('platform.disputes.resolve'),
    (_req: AuthenticatedRequest, res, next) => {
      try {
        const rows = db
          .prepare(
            `SELECT d.*, o.name AS organisation_name
             FROM disputes d JOIN organisations o ON o.id = d.organisation_id
             WHERE d.is_demo = 0 ORDER BY d.created_at DESC LIMIT 100`
          )
          .all();
        res.json({ disputes: rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/admin/disputes/:disputeId/resolve',
    requirePlatformPermission('platform.disputes.resolve'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const disputeId = String(req.params.disputeId);
        const input = resolveDisputeSchema.parse(req.body);
        const now = new Date().toISOString();

        db.prepare(
          "UPDATE disputes SET status = 'Resolved', resolution = ?, resolution_reason = ?, resolved_by_user_id = ?, updated_at = ? WHERE id = ? AND is_demo = 0"
        ).run(input.resolution, input.reason, req.user!.id, now, disputeId);

        writeAuditLog(db, {
          actorUserId: req.user!.id,
          organisationId: null,
          action: 'dispute.resolved',
          targetType: 'dispute',
          targetId: disputeId,
          changeSummary: `Resolved dispute as ${input.resolution}`,
          reason: input.reason,
        });

        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/admin/tickets',
    requirePlatformPermission('platform.tickets.manage'),
    (_req: AuthenticatedRequest, res, next) => {
      try {
        const rows = db
          .prepare(
            `SELECT t.*, o.name AS organisation_name, u.email AS reporter_email
             FROM support_tickets t
             JOIN organisations o ON o.id = t.organisation_id
             JOIN users u ON u.id = t.user_id
             ORDER BY t.created_at DESC LIMIT 100`
          )
          .all();
        res.json({ tickets: rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/admin/audit-logs',
    requirePlatformPermission('platform.audit.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const rows = db
          .prepare(
            `SELECT a.*, u.email AS actor_email, o.name AS organisation_name
             FROM audit_logs a
             LEFT JOIN users u ON u.id = a.actor_user_id
             LEFT JOIN organisations o ON o.id = a.organisation_id
             ORDER BY a.created_at DESC LIMIT ? OFFSET ?`
          )
          .all(limit, offset);
        res.json({ auditLogs: rows, limit, nextCursor: rows.length === limit ? offset + limit : null });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/admin/integrations',
    requirePlatformPermission('platform.integrations.manage'),
    (_req: AuthenticatedRequest, res, next) => {
      try {
        const integrations = db.prepare('SELECT * FROM integration_connections ORDER BY category ASC').all();
        const deadLetters = db.prepare('SELECT * FROM dead_letter_jobs ORDER BY created_at DESC LIMIT 50').all();
        res.json({ integrations, deadLetters });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/admin/leads',
    requirePlatformPermission('platform.analytics.read'),
    (_req: AuthenticatedRequest, res, next) => {
      try {
        const leads = db.prepare('SELECT * FROM demo_leads ORDER BY created_at DESC LIMIT 100').all();
        res.json({ leads });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
