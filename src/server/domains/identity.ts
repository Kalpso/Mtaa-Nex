import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { loginSchema, registerSchema } from '../../shared/schemas.ts';
import {
  generateOpaqueToken,
  hashPassword,
  newId,
  sha256Hex,
  verifyPassword,
} from '../common/crypto.ts';
import { AppError } from '../common/errors.ts';
import { writeAuditLog } from '../common/audit.ts';
import { createRateLimiter } from '../common/rate-limit.ts';
import { requireAuth, type AuthenticatedRequest } from '../common/auth-middleware.ts';
import type { PlatformRole } from '../../shared/permissions.ts';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function createIdentityRouter(db: DatabaseSync): Router {
  const router = Router();
  const authLimiter = createRateLimiter({
    bucket: 'auth',
    windowMs: 60_000,
    maxRequests: 30,
  });

  router.post('/api/auth/register', authLimiter, (req, res, next) => {
    try {
      const input = registerSchema.parse(req.body);
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(input.email);
      if (existing) {
        throw new AppError('CONFLICT', 409, 'An account with this email already exists.');
      }

      const now = new Date().toISOString();
      const userId = newId('usr');
      const passwordHash = hashPassword(input.password);
      const rawToken = generateOpaqueToken();
      const tokenHash = sha256Hex(rawToken);
      const sessionId = newId('ses');
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

      db.prepare(
        `INSERT INTO users (id, full_name, email, phone, password_hash, platform_role, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'none', 0, ?, ?)`
      ).run(userId, input.fullName, input.email, input.phone ?? '', passwordHash, now, now);

      db.prepare(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(sessionId, userId, tokenHash, expiresAt, now);

      writeAuditLog(db, {
        actorUserId: userId,
        organisationId: null,
        action: 'user.registered',
        targetType: 'user',
        targetId: userId,
        changeSummary: `Registered user ${input.email}`,
      });

      res.status(201).json({
        token: rawToken,
        expiresAt,
        user: {
          id: userId,
          fullName: input.fullName,
          email: input.email,
          phone: input.phone ?? '',
          platformRole: 'none' as PlatformRole,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/auth/login', authLimiter, (req, res, next) => {
    try {
      const input = loginSchema.parse(req.body);
      const user = db
        .prepare(
          'SELECT id, full_name, email, phone, password_hash, platform_role, is_suspended, is_demo FROM users WHERE email = ?'
        )
        .get(input.email) as
        | {
            id: string;
            full_name: string;
            email: string;
            phone: string;
            password_hash: string;
            platform_role: PlatformRole;
            is_suspended: number;
            is_demo: number;
          }
        | undefined;

      if (!user || user.is_demo === 1 || !verifyPassword(input.password, user.password_hash)) {
        throw new AppError('UNAUTHENTICATED', 401, 'Invalid email or password.');
      }

      if (user.is_suspended === 1) {
        throw new AppError('FORBIDDEN', 403, 'This account has been suspended by platform administration.');
      }

      const now = new Date().toISOString();
      const rawToken = generateOpaqueToken();
      const tokenHash = sha256Hex(rawToken);
      const sessionId = newId('ses');
      const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

      db.prepare(
        `INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).run(sessionId, user.id, tokenHash, expiresAt, now);

      res.json({
        token: rawToken,
        expiresAt,
        user: {
          id: user.id,
          fullName: user.full_name,
          email: user.email,
          phone: user.phone,
          platformRole: user.platform_role,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.sessionId) {
        db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(
          new Date().toISOString(),
          req.sessionId
        );
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const userId = req.user!.id;
      const memberships = db
        .prepare(
          `SELECT o.id AS organisation_id, o.name, o.org_type, o.currency, o.country_code,
                  o.verification_status, o.is_buyer, o.is_supplier, o.is_demo,
                  m.role, m.custom_permissions_json
           FROM organisation_memberships m
           JOIN organisations o ON o.id = m.organisation_id
           WHERE m.user_id = ? AND m.status = 'active' AND o.is_demo = 0
           ORDER BY o.created_at ASC`
        )
        .all(userId) as Array<{
        organisation_id: string;
        name: string;
        org_type: string;
        currency: string;
        country_code: string;
        verification_status: string;
        is_buyer: number;
        is_supplier: number;
        is_demo: number;
        role: string;
        custom_permissions_json: string;
      }>;

      const demoOrgs = db
        .prepare(
          `SELECT id AS organisation_id, name, org_type, currency, country_code,
                  verification_status, is_buyer, is_supplier, is_demo
           FROM organisations WHERE is_demo = 1 ORDER BY id ASC`
        )
        .all() as Array<{
        organisation_id: string;
        name: string;
        org_type: string;
        currency: string;
        country_code: string;
        verification_status: string;
        is_buyer: number;
        is_supplier: number;
        is_demo: number;
      }>;

      const adminExists = Boolean(
        db.prepare("SELECT id FROM users WHERE platform_role = 'admin' AND is_demo = 0 LIMIT 1").get()
      );

      res.json({
        user: req.user,
        platformAdminClaimed: adminExists,
        organisations: memberships.map((m) => ({
          id: m.organisation_id,
          name: m.name,
          orgType: m.org_type,
          currency: m.currency,
          countryCode: m.country_code,
          verificationStatus: m.verification_status,
          isBuyer: m.is_buyer === 1,
          isSupplier: m.is_supplier === 1,
          isDemo: false,
          role: m.role,
          customPermissions: JSON.parse(m.custom_permissions_json || '{"grant":[],"revoke":[]}'),
        })),
        demoOrganisations: demoOrgs.map((d) => ({
          id: d.organisation_id,
          name: d.name,
          orgType: d.org_type,
          currency: d.currency,
          countryCode: d.country_code,
          verificationStatus: d.verification_status,
          isBuyer: d.is_buyer === 1,
          isSupplier: d.is_supplier === 1,
          isDemo: true,
          role: 'owner',
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // One-time first-run platform admin bootstrap (or passcode claim if configured in env)
  router.post('/api/auth/claim-platform-admin', requireAuth, (req: AuthenticatedRequest, res, next) => {
    try {
      const body = z.object({ passcode: z.string().optional() }).parse(req.body ?? {});
      const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
      const existingAdmin = db
        .prepare("SELECT id FROM users WHERE platform_role = 'admin' AND is_demo = 0 LIMIT 1")
        .get();

      if (envPasscode) {
        if (body.passcode !== envPasscode) {
          throw new AppError('FORBIDDEN', 403, 'Invalid platform admin passcode.');
        }
      } else if (existingAdmin) {
        throw new AppError(
          'CONFLICT',
          409,
          'Platform administrator has already been claimed. Contact an existing administrator.'
        );
      }

      db.prepare("UPDATE users SET platform_role = 'admin', updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        req.user!.id
      );

      writeAuditLog(db, {
        actorUserId: req.user!.id,
        organisationId: null,
        action: 'platform.admin_claimed',
        targetType: 'user',
        targetId: req.user!.id,
        changeSummary: `Platform administrator role assigned to ${req.user!.email}`,
        reason: envPasscode ? 'Passcode bootstrap' : 'First-run platform admin claim',
      });

      res.json({ ok: true, platformRole: 'admin' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
