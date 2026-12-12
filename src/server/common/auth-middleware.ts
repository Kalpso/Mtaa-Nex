import type { NextFunction, Request, Response } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { AppError } from './errors.ts';
import { sha256Hex } from './crypto.ts';
import {
  hasOrgPermission,
  hasPlatformPermission,
  resolveOrgPermissions,
  type OrgPermission,
  type OrgRole,
  type PermissionOverrides,
  type PlatformPermission,
  type PlatformRole,
} from '../../shared/permissions.ts';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  platformRole: PlatformRole;
}

export interface ActiveOrgContext {
  organisationId: string;
  organisationName: string;
  orgType: string;
  currency: string;
  countryCode: string;
  verificationStatus: string;
  isBuyer: boolean;
  isSupplier: boolean;
  allowNegativeStock: boolean;
  isDemo: boolean;
  role: OrgRole;
  permissions: Set<OrgPermission>;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionId?: string;
  activeOrg?: ActiveOrgContext;
}

export function attachSessionMiddleware(db: DatabaseSync) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next();
      return;
    }

    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken) {
      next();
      return;
    }

    const tokenHash = sha256Hex(rawToken);
    const sessionRow = db
      .prepare(
        `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
                u.id AS user_id, u.full_name, u.email, u.phone, u.platform_role, u.is_suspended
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(tokenHash) as
      | {
          session_id: string;
          expires_at: string;
          revoked_at: string | null;
          user_id: string;
          full_name: string;
          email: string;
          phone: string;
          platform_role: PlatformRole;
          is_suspended: number;
        }
      | undefined;

    if (!sessionRow || sessionRow.revoked_at || sessionRow.is_suspended === 1) {
      next();
      return;
    }

    if (new Date(sessionRow.expires_at).getTime() <= Date.now()) {
      next();
      return;
    }

    req.sessionId = sessionRow.session_id;
    req.user = {
      id: sessionRow.user_id,
      fullName: sessionRow.full_name,
      email: sessionRow.email,
      phone: sessionRow.phone,
      platformRole: sessionRow.platform_role,
    };

    next();
  };
}

export function requireAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new AppError('UNAUTHENTICATED', 401, 'Authentication required. Please sign in.'));
    return;
  }
  next();
}

export function requireOrgMembership(db: DatabaseSync) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('UNAUTHENTICATED', 401, 'Authentication required.'));
      return;
    }

    const headerOrgId = req.headers['x-organisation-id'];
    const orgId = typeof headerOrgId === 'string' ? headerOrgId.trim() : '';
    if (!orgId) {
      next(new AppError('FORBIDDEN', 403, 'Active X-Organisation-Id header is required.'));
      return;
    }

    const row = db
      .prepare(
        `SELECT o.id, o.name, o.org_type, o.currency, o.country_code, o.verification_status,
                o.is_buyer, o.is_supplier, o.allow_negative_stock, o.is_demo,
                m.role, m.custom_permissions_json, m.status AS membership_status
         FROM organisations o
         LEFT JOIN organisation_memberships m
           ON m.organisation_id = o.id AND m.user_id = ?
         WHERE o.id = ?`
      )
      .get(req.user.id, orgId) as
      | {
          id: string;
          name: string;
          org_type: string;
          currency: string;
          country_code: string;
          verification_status: string;
          is_buyer: number;
          is_supplier: number;
          allow_negative_stock: number;
          is_demo: number;
          role: OrgRole | null;
          custom_permissions_json: string | null;
          membership_status: string | null;
        }
      | undefined;

    if (!row) {
      next(new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Organisation not found or access denied.'));
      return;
    }

    // Demo organisations are readable/explorable cleanly in demo mode for authenticated users,
    // while real organisations strictly require active membership!
    if (row.is_demo === 1) {
      req.activeOrg = {
        organisationId: row.id,
        organisationName: row.name,
        orgType: row.org_type,
        currency: row.currency,
        countryCode: row.country_code,
        verificationStatus: row.verification_status,
        isBuyer: row.is_buyer === 1,
        isSupplier: row.is_supplier === 1,
        allowNegativeStock: row.allow_negative_stock === 1,
        isDemo: true,
        role: 'owner',
        permissions: resolveOrgPermissions('owner', null),
      };
      next();
      return;
    }

    if (!row.role || row.membership_status !== 'active') {
      next(
        new AppError(
          'TENANT_ISOLATION_VIOLATION',
          403,
          'You do not have active membership in the requested organisation.'
        )
      );
      return;
    }

    let overrides: PermissionOverrides | null = null;
    if (row.custom_permissions_json) {
      try {
        overrides = JSON.parse(row.custom_permissions_json) as PermissionOverrides;
      } catch {
        overrides = null;
      }
    }

    req.activeOrg = {
      organisationId: row.id,
      organisationName: row.name,
      orgType: row.org_type,
      currency: row.currency,
      countryCode: row.country_code,
      verificationStatus: row.verification_status,
      isBuyer: row.is_buyer === 1,
      isSupplier: row.is_supplier === 1,
      allowNegativeStock: row.allow_negative_stock === 1,
      isDemo: false,
      role: row.role,
      permissions: resolveOrgPermissions(row.role, overrides),
    };
    next();
  };
}

export function requireOrgPermission(permission: OrgPermission) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.activeOrg) {
      next(new AppError('FORBIDDEN', 403, 'Active organisation context required.'));
      return;
    }
    if (!req.activeOrg.permissions.has(permission)) {
      next(
        new AppError(
          'FORBIDDEN',
          403,
          `Missing required organisation permission: ${permission}`
        )
      );
      return;
    }
    next();
  };
}

export function checkOrgPermission(ctx: ActiveOrgContext, permission: OrgPermission): boolean {
  return hasOrgPermission(ctx.role, permission, {
    grant: Array.from(ctx.permissions),
  });
}

export function requirePlatformPermission(permission: PlatformPermission) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('UNAUTHENTICATED', 401, 'Authentication required.'));
      return;
    }
    if (!hasPlatformPermission(req.user.platformRole, permission)) {
      next(
        new AppError(
          'FORBIDDEN',
          403,
          `Missing required platform permission: ${permission}`
        )
      );
      return;
    }
    next();
  };
}
