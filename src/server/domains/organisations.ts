import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  createBranchSchema,
  createInviteSchema,
  createOrgSchema,
  updateMemberPermissionsSchema,
  updateOrgSchema,
} from '../../shared/schemas.ts';
import { SUBSCRIPTION_PLANS, type PlanCode } from '../../shared/subscriptions.ts';
import { generateOpaqueToken, newId, sha256Hex } from '../common/crypto.ts';
import { AppError } from '../common/errors.ts';
import { createNotification, writeAuditLog } from '../common/audit.ts';
import { createRateLimiter } from '../common/rate-limit.ts';
import {
  requireAuth,
  requireOrgMembership,
  requireOrgPermission,
  type AuthenticatedRequest,
} from '../common/auth-middleware.ts';
import { withTransaction } from '../db/database.ts';
import { emailAdapter } from '../integrations/email/adapter.ts';
import { readPrivateDocument, savePrivateDocument } from '../integrations/storage/private-storage.ts';

export function createOrganisationsRouter(db: DatabaseSync): Router {
  const router = Router();
  const inviteLimiter = createRateLimiter({ bucket: 'invitations', windowMs: 60_000, maxRequests: 20 });
  const uploadLimiter = createRateLimiter({ bucket: 'file-upload', windowMs: 60_000, maxRequests: 20 });

  router.post('/api/organisations', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const input = createOrgSchema.parse(req.body);
      const userId = req.user!.id;
      const now = new Date().toISOString();
      const orgId = newId('org');
      const branchId = newId('br');
      const renewalDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

      withTransaction(db, () => {
        db.prepare(
          `INSERT INTO organisations (
            id, name, org_type, business_category, country_code, currency,
            contact_email, contact_phone, registration_number, tax_pin, region,
            is_buyer, is_supplier, verification_status, is_demo, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', 0, ?, ?)`
        ).run(
          orgId,
          input.name,
          input.orgType,
          input.businessCategory,
          input.countryCode,
          input.currency,
          input.contactEmail,
          input.contactPhone,
          input.registrationNumber,
          input.taxPin ?? '',
          input.region,
          input.isBuyer ? 1 : 0,
          input.isSupplier ? 1 : 0,
          now,
          now
        );

        db.prepare(
          `INSERT INTO organisation_memberships (id, organisation_id, user_id, role, created_at, updated_at)
           VALUES (?, ?, ?, 'owner', ?, ?)`
        ).run(newId('mem'), orgId, userId, now, now);

        db.prepare(
          `INSERT INTO branches (id, organisation_id, name, code, region, address, phone, is_default, is_demo, created_at, updated_at)
           VALUES (?, ?, ?, 'HQ-01', ?, ?, ?, 1, 0, ?, ?)`
        ).run(branchId, orgId, `${input.region} Main Branch`, input.region, `${input.region}, ${input.countryCode}`, input.contactPhone, now, now);

        db.prepare(
          `INSERT INTO subscriptions (id, organisation_id, plan_code, status, renewal_date, is_demo, created_at, updated_at)
           VALUES (?, ?, 'STARTER', 'Pending Billing Setup', ?, 0, ?, ?)`
        ).run(newId('sub'), orgId, renewalDate, now, now);

        db.prepare(
          `INSERT INTO business_verifications (id, organisation_id, status, submitted_by_user_id, created_at, updated_at)
           VALUES (?, ?, 'Pending', ?, ?, ?)`
        ).run(newId('ver'), orgId, userId, now, now);

        if (input.isSupplier) {
          const supId = newId('sup');
          db.prepare(
            `INSERT INTO suppliers (id, organisation_id, status, created_at, updated_at)
             VALUES (?, ?, 'active', ?, ?)`
          ).run(supId, orgId, now, now);
          db.prepare(
            `INSERT INTO supplier_profiles (id, supplier_id, organisation_id, headline, min_order_minor, currency, lead_time_days, service_regions_json, is_available, created_at, updated_at)
             VALUES (?, ?, ?, ?, 0, ?, 2, ?, 1, ?, ?)`
          ).run(newId('sp'), supId, orgId, `${input.businessCategory} supplier in ${input.region}`, input.currency, JSON.stringify([input.region]), now, now);
        }

        writeAuditLog(db, {
          actorUserId: userId,
          organisationId: orgId,
          action: 'organisation.created',
          targetType: 'organisation',
          targetId: orgId,
          changeSummary: `Created ${input.orgType} "${input.name}" (${input.countryCode}/${input.currency})`,
        });
      });

      res.status(201).json({
        organisation: {
          id: orgId,
          name: input.name,
          orgType: input.orgType,
          currency: input.currency,
          countryCode: input.countryCode,
          verificationStatus: 'Pending',
          defaultBranchId: branchId,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/api/organisations/current',
    requireOrgMembership(db),
    requireOrgPermission('org.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const org = db.prepare('SELECT * FROM organisations WHERE id = ?').get(orgId) as Record<string, unknown>;
        const branches = db
          .prepare('SELECT * FROM branches WHERE organisation_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 100')
          .all(orgId);
        const members = db
          .prepare(
            `SELECT m.id, m.user_id, m.role, m.custom_permissions_json, m.status, m.created_at,
                    u.full_name, u.email, u.phone
             FROM organisation_memberships m
             JOIN users u ON u.id = m.user_id
             WHERE m.organisation_id = ?
             ORDER BY m.created_at ASC LIMIT 100`
          )
          .all(orgId);
        const subscription = db
          .prepare('SELECT * FROM subscriptions WHERE organisation_id = ?')
          .get(orgId);
        const verification = db
          .prepare(
            `SELECT v.*, u.full_name AS reviewer_name
             FROM business_verifications v
             LEFT JOIN users u ON u.id = v.reviewer_user_id
             WHERE v.organisation_id = ?
             ORDER BY v.created_at DESC LIMIT 1`
          )
          .get(orgId);
        const documents = db
          .prepare(
            'SELECT id, document_type, file_name, mime_type, size_bytes, created_at FROM verification_documents WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 50'
          )
          .all(orgId);

        res.json({
          organisation: org,
          activeContext: {
            ...req.activeOrg,
            permissions: Array.from(req.activeOrg!.permissions),
          },
          branches,
          members,
          subscription,
          verification,
          documents,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/api/organisations/current',
    requireOrgMembership(db),
    requireOrgPermission('org.write'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo organisations cannot be modified.');
        }
        const input = updateOrgSchema.parse(req.body);
        const current = db.prepare('SELECT * FROM organisations WHERE id = ?').get(orgId) as {
          name: string;
          business_category: string;
          contact_email: string;
          contact_phone: string;
          registration_number: string;
          tax_pin: string;
          region: string;
          is_buyer: number;
          is_supplier: number;
          verification_status: string;
          verified_at: string | null;
          allow_negative_stock: number;
          currency: string;
        };

        const triggersReverification =
          current.verification_status === 'Approved' &&
          ((input.name && input.name !== current.name) ||
            (input.registrationNumber && input.registrationNumber !== current.registration_number) ||
            (input.taxPin !== undefined && input.taxPin !== current.tax_pin));

        const nextStatus = triggersReverification ? 'Pending' : current.verification_status;
        const nextVerifiedAt = triggersReverification ? null : current.verified_at;
        const now = new Date().toISOString();

        withTransaction(db, () => {
          db.prepare(
            `UPDATE organisations SET
              name = ?, business_category = ?, contact_email = ?, contact_phone = ?,
              registration_number = ?, tax_pin = ?, region = ?,
              is_buyer = ?, is_supplier = ?, allow_negative_stock = ?,
              verification_status = ?, verified_at = ?, updated_at = ?
             WHERE id = ?`
          ).run(
            input.name ?? current.name,
            input.businessCategory ?? current.business_category,
            input.contactEmail ?? current.contact_email,
            input.contactPhone ?? current.contact_phone,
            input.registrationNumber ?? current.registration_number,
            input.taxPin ?? current.tax_pin,
            input.region ?? current.region,
            input.isBuyer !== undefined ? (input.isBuyer ? 1 : 0) : current.is_buyer,
            input.isSupplier !== undefined ? (input.isSupplier ? 1 : 0) : current.is_supplier,
            input.allowNegativeStock !== undefined ? (input.allowNegativeStock ? 1 : 0) : current.allow_negative_stock,
            nextStatus,
            nextVerifiedAt,
            now,
            orgId
          );

          if (input.isSupplier) {
            const supExists = db.prepare('SELECT id FROM suppliers WHERE organisation_id = ?').get(orgId);
            if (!supExists) {
              const supId = newId('sup');
              db.prepare(
                'INSERT INTO suppliers (id, organisation_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
              ).run(supId, orgId, 'active', now, now);
              db.prepare(
                `INSERT INTO supplier_profiles (id, supplier_id, organisation_id, headline, min_order_minor, currency, lead_time_days, service_regions_json, is_available, created_at, updated_at)
                 VALUES (?, ?, ?, ?, 0, ?, 2, ?, 1, ?, ?)`
              ).run(
                newId('sp'),
                supId,
                orgId,
                `${input.businessCategory ?? current.business_category} supplier`,
                current.currency,
                JSON.stringify([input.region ?? current.region]),
                now,
                now
              );
            }
          }

          if (triggersReverification) {
            db.prepare(
              `INSERT INTO business_verifications (id, organisation_id, status, reason, submitted_by_user_id, created_at, updated_at)
               VALUES (?, ?, 'Pending', 'Verified registration field modified; re-verification required', ?, ?, ?)`
            ).run(newId('ver'), orgId, req.user!.id, now, now);
          }

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'organisation.updated',
            targetType: 'organisation',
            targetId: orgId,
            changeSummary: triggersReverification
              ? 'Updated profile and triggered re-verification'
              : 'Updated organisation profile',
          });
        });

        res.json({ ok: true, reverificationTriggered: triggersReverification, verificationStatus: nextStatus });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/organisations/branches',
    requireOrgMembership(db),
    requireOrgPermission('branches.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const rows = db
          .prepare('SELECT * FROM branches WHERE organisation_id = ? ORDER BY is_default DESC, created_at ASC LIMIT 100')
          .all(req.activeOrg!.organisationId);
        res.json({ branches: rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/organisations/branches',
    requireOrgMembership(db),
    requireOrgPermission('branches.write'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo organisations are read-only for structure changes.');
        }
        const input = createBranchSchema.parse(req.body);
        const sub = db
          .prepare('SELECT plan_code FROM subscriptions WHERE organisation_id = ?')
          .get(orgId) as { plan_code: PlanCode } | undefined;
        const plan = SUBSCRIPTION_PLANS[sub?.plan_code ?? 'STARTER'];
        const countRow = db
          .prepare('SELECT COUNT(*) AS cnt FROM branches WHERE organisation_id = ?')
          .get(orgId) as { cnt: number };

        if (countRow.cnt >= plan.limits.maxBranches) {
          throw new AppError(
            'PLAN_LIMIT_EXCEEDED',
            403,
            `Current ${plan.name} plan allows up to ${plan.limits.maxBranches} branch(es). Upgrade plan to add more.`
          );
        }

        const id = newId('br');
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO branches (id, organisation_id, name, code, region, address, phone, is_default, is_demo, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
        ).run(id, orgId, input.name, input.code, input.region, input.address, input.phone ?? '', now, now);

        writeAuditLog(db, {
          actorUserId: req.user!.id,
          organisationId: orgId,
          action: 'branch.created',
          targetType: 'branch',
          targetId: id,
          changeSummary: `Created branch ${input.code} (${input.name})`,
        });

        res.status(201).json({ branch: { id, ...input, organisation_id: orgId } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/api/organisations/invitations',
    requireOrgMembership(db),
    requireOrgPermission('team.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const rows = db
          .prepare(
            `SELECT id, email, role, custom_permissions_json, expires_at, used_at, created_at
             FROM invitations WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 50`
          )
          .all(req.activeOrg!.organisationId);
        res.json({ invitations: rows });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/organisations/invitations',
    inviteLimiter,
    requireOrgMembership(db),
    requireOrgPermission('team.invite'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Cannot invite team members to a demo organisation.');
        }
        const input = createInviteSchema.parse(req.body);
        const sub = db
          .prepare('SELECT plan_code FROM subscriptions WHERE organisation_id = ?')
          .get(orgId) as { plan_code: PlanCode } | undefined;
        const plan = SUBSCRIPTION_PLANS[sub?.plan_code ?? 'STARTER'];
        const memberCount = db
          .prepare('SELECT COUNT(*) AS cnt FROM organisation_memberships WHERE organisation_id = ?')
          .get(orgId) as { cnt: number };
        if (memberCount.cnt >= plan.limits.maxTeamMembers) {
          throw new AppError(
            'PLAN_LIMIT_EXCEEDED',
            403,
            `Current ${plan.name} plan allows up to ${plan.limits.maxTeamMembers} team members.`
          );
        }

        const rawToken = generateOpaqueToken();
        const tokenHash = sha256Hex(rawToken);
        const id = newId('inv');
        const now = new Date().toISOString();
        const expiresAt = new Date(Date.now() + input.expiresInHours * 3600 * 1000).toISOString();
        const permsJson = JSON.stringify({
          grant: input.customPermissions?.grant ?? [],
          revoke: input.customPermissions?.revoke ?? [],
        });

        db.prepare(
          `INSERT INTO invitations (id, organisation_id, email, role, custom_permissions_json, token_hash, invited_by_user_id, expires_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(id, orgId, input.email, input.role, permsJson, tokenHash, req.user!.id, expiresAt, now);

        const emailResult = await emailAdapter.send({
          to: input.email,
          subject: `Invitation to join ${req.activeOrg!.organisationName} on MTAANEX`,
          bodyText: `You have been invited as ${input.role}. Accept token: ${rawToken}`,
          category: 'invite',
        });

        writeAuditLog(db, {
          actorUserId: req.user!.id,
          organisationId: orgId,
          action: 'team.invited',
          targetType: 'invitation',
          targetId: id,
          changeSummary: `Invited ${input.email} as ${input.role}`,
        });

        res.status(201).json({
          invitation: {
            id,
            email: input.email,
            role: input.role,
            expiresAt,
            emailDeliveryMode: emailResult.mode,
            // Provided only when SMTP is not configured so single-use invite acceptance can be completed cleanly
            inviteToken: emailResult.delivered ? undefined : rawToken,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post('/api/invitations/:token/accept', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const token = String(req.params.token ?? '').trim();
      if (!token) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invitation token is required.');
      }
      const tokenHash = sha256Hex(token);
      const invite = db
        .prepare('SELECT * FROM invitations WHERE token_hash = ?')
        .get(tokenHash) as
        | {
            id: string;
            organisation_id: string;
            email: string;
            role: 'manager' | 'staff';
            custom_permissions_json: string;
            expires_at: string;
            used_at: string | null;
          }
        | undefined;

      if (!invite) {
        throw new AppError('NOT_FOUND', 404, 'Invitation token not found.');
      }
      if (invite.used_at) {
        throw new AppError('CONFLICT', 409, 'This invitation has already been used.');
      }
      if (new Date(invite.expires_at).getTime() <= Date.now()) {
        throw new AppError('CONFLICT', 409, 'This invitation has expired.');
      }
      if (invite.email.toLowerCase() !== req.user!.email.toLowerCase()) {
        throw new AppError(
          'FORBIDDEN',
          403,
          `This invitation was issued to ${invite.email}. Sign in with that account to accept.`
        );
      }

      const now = new Date().toISOString();
      withTransaction(db, () => {
        const updated = db
          .prepare('UPDATE invitations SET used_at = ? WHERE id = ? AND used_at IS NULL')
          .run(now, invite.id);
        if (updated.changes === 0) {
          throw new AppError('CONFLICT', 409, 'Invitation already consumed.');
        }

        const existingMem = db
          .prepare('SELECT id FROM organisation_memberships WHERE organisation_id = ? AND user_id = ?')
          .get(invite.organisation_id, req.user!.id);

        if (existingMem) {
          db.prepare(
            `UPDATE organisation_memberships SET role = ?, custom_permissions_json = ?, status = 'active', updated_at = ?
             WHERE organisation_id = ? AND user_id = ?`
          ).run(invite.role, invite.custom_permissions_json, now, invite.organisation_id, req.user!.id);
        } else {
          db.prepare(
            `INSERT INTO organisation_memberships (id, organisation_id, user_id, role, custom_permissions_json, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`
          ).run(newId('mem'), invite.organisation_id, req.user!.id, invite.role, invite.custom_permissions_json, now, now);
        }

        writeAuditLog(db, {
          actorUserId: req.user!.id,
          organisationId: invite.organisation_id,
          action: 'team.invitation_accepted',
          targetType: 'invitation',
          targetId: invite.id,
          changeSummary: `${req.user!.email} joined organisation as ${invite.role}`,
        });
      });

      res.json({ ok: true, organisationId: invite.organisation_id, role: invite.role });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/api/organisations/members/:memberId/permissions',
    requireOrgMembership(db),
    requireOrgPermission('team.manage'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const memberId = String(req.params.memberId);
        const input = updateMemberPermissionsSchema.parse(req.body);
        const member = db
          .prepare('SELECT id, user_id, role FROM organisation_memberships WHERE id = ? AND organisation_id = ?')
          .get(memberId, orgId) as { id: string; user_id: string; role: string } | undefined;
        if (!member) {
          throw new AppError('NOT_FOUND', 404, 'Team member not found in this organisation.');
        }
        if (member.role === 'owner' && input.role && input.role !== 'owner') {
          throw new AppError('FORBIDDEN', 403, 'Cannot downgrade the primary owner role.');
        }

        const nextRole = input.role ?? member.role;
        const permsJson = JSON.stringify({ grant: input.grant, revoke: input.revoke });
        const now = new Date().toISOString();

        db.prepare(
          'UPDATE organisation_memberships SET role = ?, custom_permissions_json = ?, updated_at = ? WHERE id = ? AND organisation_id = ?'
        ).run(nextRole, permsJson, now, memberId, orgId);

        writeAuditLog(db, {
          actorUserId: req.user!.id,
          organisationId: orgId,
          action: 'team.permissions_updated',
          targetType: 'organisation_membership',
          targetId: memberId,
          changeSummary: `Updated role=${nextRole}, grants=${input.grant.length}, revokes=${input.revoke.length}`,
        });

        createNotification(db, {
          organisationId: orgId,
          userId: member.user_id,
          title: 'Permissions Updated',
          body: `Your permissions in ${req.activeOrg!.organisationName} were updated.`,
          linkPath: '/app/settings',
        });

        res.json({ ok: true, role: nextRole, customPermissions: { grant: input.grant, revoke: input.revoke } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/organisations/verification/documents',
    uploadLimiter,
    requireOrgMembership(db),
    requireOrgPermission('verification.submit'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Cannot upload verification documents for demo organisations.');
        }
        const body = z
          .object({
            documentType: z.enum(['CR12 / Incorporation Certificate', 'KRA PIN Certificate', 'Business Permit', 'Director ID']),
            fileName: z.string().trim().min(1).max(140),
            mimeType: z.string().trim().min(3).max(80),
            base64Content: z.string().min(4),
          })
          .parse(req.body);

        const stored = savePrivateDocument({
          organisationId: orgId,
          originalName: body.fileName,
          mimeType: body.mimeType,
          base64Content: body.base64Content,
        });

        const latestVer = db
          .prepare('SELECT id FROM business_verifications WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 1')
          .get(orgId) as { id: string } | undefined;

        const docId = newId('doc');
        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO verification_documents (id, organisation_id, verification_id, document_type, file_name, mime_type, size_bytes, storage_key, uploaded_by_user_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          docId,
          orgId,
          latestVer?.id ?? null,
          body.documentType,
          body.fileName,
          body.mimeType,
          stored.sizeBytes,
          stored.storageKey,
          req.user!.id,
          now
        );

        // If previously Resubmission Required or Rejected, move back to Pending review
        db.prepare(
          `UPDATE organisations SET verification_status = 'Pending', updated_at = ?
           WHERE id = ? AND verification_status IN ('Resubmission Required', 'Rejected')`
        ).run(now, orgId);

        writeAuditLog(db, {
          actorUserId: req.user!.id,
          organisationId: orgId,
          action: 'verification.document_uploaded',
          targetType: 'verification_document',
          targetId: docId,
          changeSummary: `Uploaded private verification document (${body.documentType})`,
        });

        res.status(201).json({
          document: {
            id: docId,
            documentType: body.documentType,
            fileName: body.fileName,
            mimeType: body.mimeType,
            sizeBytes: stored.sizeBytes,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/api/verification/documents/:docId/download', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const docId = String(req.params.docId);
      const doc = db
        .prepare('SELECT * FROM verification_documents WHERE id = ?')
        .get(docId) as
        | {
            id: string;
            organisation_id: string;
            file_name: string;
            mime_type: string;
            storage_key: string;
          }
        | undefined;

      if (!doc) {
        throw new AppError('NOT_FOUND', 404, 'Document not found.');
      }

      const isPlatformReviewer = req.user!.platformRole === 'admin' || req.user!.platformRole === 'support';
      const isMember = Boolean(
        db
          .prepare("SELECT id FROM organisation_memberships WHERE organisation_id = ? AND user_id = ? AND status = 'active'")
          .get(doc.organisation_id, req.user!.id)
      );

      if (!isPlatformReviewer && !isMember) {
        throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Not authorised to access this private document.');
      }

      const data = readPrivateDocument(doc.storage_key);
      res.setHeader('Content-Type', doc.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('Content-Disposition', `inline; filename="${doc.file_name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
      res.send(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
