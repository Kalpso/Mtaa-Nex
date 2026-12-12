# MTAANEX Permissions Matrix

MTAANEX enforces two orthogonal RBAC layers in `src/shared/permissions.ts` and `src/server/common/auth-middleware.ts`:

1. **Organisation Roles** (`owner`, `manager`, `staff`) — scoped strictly per `organisation_memberships`.
2. **Platform Roles** (`none`, `support`, `admin`) — scoped to platform governance (`/api/admin/*`) and verification/dispute resolution.

## Organisation Role Matrix

| Domain / Resource | Action | Owner | Manager | Staff (Default) | Owner Custom Override |
|---|---|---|---|---|---|
| **Organisation Profile** | Read (`org.read`) | Yes | Yes | Yes | N/A |
| **Organisation Profile** | Edit / Policy (`org.write`) | Yes | No | No | Grantable |
| **Branches** | Read (`branches.read`) | Yes | Yes | Yes | N/A |
| **Branches** | Create (`branches.write`) | Yes | Yes | No | Grantable |
| **Team & Invites** | View (`team.read`) / Invite (`team.invite`) | Yes | Yes | No | Grantable |
| **Team Permissions** | Manage roles & overrides (`team.manage`) | Yes | No | No | Grantable |
| **Verification** | Upload docs (`verification.submit`) | Yes | Yes | No | Grantable |
| **Catalogue** | Read (`products.read`) | Yes | Yes | Yes | N/A |
| **Catalogue** | Publish SKUs (`products.write`) | Yes | Yes | No | Grantable |
| **RFQs & Quotes** | Read (`rfqs.read`, `quotations.read`) | Yes | Yes | Yes | N/A |
| **RFQs & Quotes** | Create RFQ / Submit Quote (`rfqs.write`, `quotations.write`) | Yes | Yes | No | Grantable |
| **Purchase Orders** | Read & Create Draft (`orders.read`, `orders.create`) | Yes | Yes | Yes | N/A |
| **Purchase Orders** | Submit (`orders.submit`) / Accept (`orders.accept`) / Fulfill (`orders.fulfill`) | Yes | Yes | No | Grantable |
| **Purchase Orders** | Cancel (`orders.cancel`) / Dispute (`orders.dispute`) | Yes | Yes | No | Grantable |
| **Inventory (Ops)** | Read (`stock.read`) / Receive PO (`stock.receive`) | Yes | Yes | Yes | N/A |
| **Inventory (Ops)** | Adjust (`stock.adjust`) / Transfer (`stock.transfer`) / Count (`stock.reconcile`) | Yes | Yes | No | Grantable |
| **Logistics (Flow)** | Read & Update Status (`shipments.read`, `shipments.update_status`) | Yes | Yes | Yes | N/A |
| **Logistics (Flow)** | Create Dispatch (`shipments.write`) | Yes | Yes | No | Grantable |
| **Invoices & Pay** | View Invoices (`invoices.read`) | Yes | Yes | Yes | N/A |
| **Invoices & Pay** | Issue Invoice (`invoices.issue`), Initiate / Reconcile (`payments.initiate`, `payments.reconcile`) | Yes | Yes | No | Grantable |
| **Refunds & Billing** | Issue Refunds (`payments.refund`), Manage Plan (`billing.manage`) | Yes | No | No | Grantable |

*Note: `owner` permissions cannot be revoked via overrides (`resolveOrgPermissions` always preserves full `ORG_PERMISSIONS`).*

## Platform Role Matrix

| Capability | `none` | `support` | `admin` |
|---|---|---|---|
| Read real organisations & users (`platform.orgs.read`) | No | Yes | Yes |
| Read platform analytics & leads (`platform.analytics.read`) | No | Yes | Yes |
| Read global audit logs (`platform.audit.read`) | No | Yes | Yes |
| Manage support tickets (`platform.tickets.manage`) | No | Yes | Yes |
| Approve / Reject / Suspend Verifications (`platform.verifications.decide`) | No | No | Yes |
| Suspend users / manage orgs (`platform.orgs.manage`) | No | No | Yes |
| Resolve platform disputes (`platform.disputes.resolve`) | No | No | Yes |
| Manage integration configs (`platform.integrations.manage`) | No | No | Yes |
