export const ORG_ROLES = ['owner', 'manager', 'staff'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PLATFORM_ROLES = ['none', 'support', 'admin'] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const ORG_PERMISSIONS = [
  'org.read',
  'org.write',
  'team.read',
  'team.invite',
  'team.manage',
  'branches.read',
  'branches.write',
  'products.read',
  'products.write',
  'rfqs.read',
  'rfqs.write',
  'quotations.read',
  'quotations.write',
  'orders.read',
  'orders.create',
  'orders.submit',
  'orders.accept',
  'orders.fulfill',
  'orders.cancel',
  'orders.dispute',
  'stock.read',
  'stock.adjust',
  'stock.receive',
  'stock.transfer',
  'stock.reconcile',
  'shipments.read',
  'shipments.write',
  'shipments.update_status',
  'invoices.read',
  'invoices.issue',
  'payments.initiate',
  'payments.reconcile',
  'payments.refund',
  'insights.read',
  'billing.read',
  'billing.manage',
  'integrations.read',
  'integrations.manage',
  'verification.submit',
] as const;

export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

export const PLATFORM_PERMISSIONS = [
  'platform.orgs.read',
  'platform.orgs.manage',
  'platform.verifications.decide',
  'platform.disputes.resolve',
  'platform.audit.read',
  'platform.analytics.read',
  'platform.integrations.manage',
  'platform.tickets.manage',
] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export const ORG_ROLE_PERMISSIONS: Record<OrgRole, readonly OrgPermission[]> = {
  owner: ORG_PERMISSIONS,
  manager: [
    'org.read',
    'team.read',
    'team.invite',
    'branches.read',
    'branches.write',
    'products.read',
    'products.write',
    'rfqs.read',
    'rfqs.write',
    'quotations.read',
    'quotations.write',
    'orders.read',
    'orders.create',
    'orders.submit',
    'orders.accept',
    'orders.fulfill',
    'orders.cancel',
    'orders.dispute',
    'stock.read',
    'stock.adjust',
    'stock.receive',
    'stock.transfer',
    'stock.reconcile',
    'shipments.read',
    'shipments.write',
    'shipments.update_status',
    'invoices.read',
    'invoices.issue',
    'payments.initiate',
    'payments.reconcile',
    'insights.read',
    'billing.read',
    'integrations.read',
    'verification.submit',
  ],
  staff: [
    'org.read',
    'branches.read',
    'products.read',
    'rfqs.read',
    'quotations.read',
    'orders.read',
    'orders.create',
    'stock.read',
    'stock.receive',
    'shipments.read',
    'shipments.update_status',
    'invoices.read',
  ],
};

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRole, readonly PlatformPermission[]> = {
  none: [],
  support: [
    'platform.orgs.read',
    'platform.audit.read',
    'platform.analytics.read',
    'platform.tickets.manage',
  ],
  admin: PLATFORM_PERMISSIONS,
};

export interface PermissionOverrides {
  grant?: OrgPermission[];
  revoke?: OrgPermission[];
}

export function resolveOrgPermissions(
  role: OrgRole,
  overrides?: PermissionOverrides | null
): Set<OrgPermission> {
  const base = new Set<OrgPermission>(ORG_ROLE_PERMISSIONS[role]);
  if (role === 'owner') {
    return base;
  }
  if (overrides?.grant) {
    for (const perm of overrides.grant) {
      if (ORG_PERMISSIONS.includes(perm)) {
        base.add(perm);
      }
    }
  }
  if (overrides?.revoke) {
    for (const perm of overrides.revoke) {
      base.delete(perm);
    }
  }
  return base;
}

export function hasOrgPermission(
  role: OrgRole,
  permission: OrgPermission,
  overrides?: PermissionOverrides | null
): boolean {
  return resolveOrgPermissions(role, overrides).has(permission);
}

export function hasPlatformPermission(
  role: PlatformRole,
  permission: PlatformPermission
): boolean {
  return PLATFORM_ROLE_PERMISSIONS[role].includes(permission);
}
