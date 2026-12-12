import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { createShipmentSchema, disputeSchema, shipmentEventSchema } from '../../shared/schemas.ts';
import { newId } from '../common/crypto.ts';
import { AppError } from '../common/errors.ts';
import { createNotification, parsePagination, writeAuditLog } from '../common/audit.ts';
import {
  requireOrgMembership,
  requireOrgPermission,
  type AuthenticatedRequest,
} from '../common/auth-middleware.ts';
import { withTransaction } from '../db/database.ts';
import { logisticsAdapter } from '../integrations/logistics/adapter.ts';

export function createFlowRouter(db: DatabaseSync): Router {
  const router = Router();

  router.get(
    '/api/flow/shipments',
    requireOrgMembership(db),
    requireOrgPermission('shipments.read'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const { limit, offset } = parsePagination(req.query as Record<string, unknown>);
        const shipments = db
          .prepare(
            `SELECT s.*, po.po_number, b.name AS buyer_name, sup.name AS supplier_name
             FROM shipments s
             JOIN purchase_orders po ON po.id = s.purchase_order_id
             JOIN organisations b ON b.id = s.buyer_org_id
             JOIN organisations sup ON sup.id = s.supplier_org_id
             WHERE s.buyer_org_id = ? OR s.supplier_org_id = ?
             ORDER BY s.created_at DESC LIMIT ? OFFSET ?`
          )
          .all(orgId, orgId, limit, offset) as Array<Record<string, unknown>>;

        const getEvents = db.prepare(
          `SELECT de.*, u.full_name AS actor_name
           FROM delivery_events de JOIN users u ON u.id = de.actor_user_id
           WHERE de.shipment_id = ? ORDER BY de.created_at ASC`
        );
        const getPod = db.prepare('SELECT * FROM proof_of_delivery WHERE shipment_id = ?');

        res.json({
          shipments: shipments.map((s) => ({
            ...s,
            events: getEvents.all(String(s.id)),
            proofOfDelivery: getPod.get(String(s.id)) ?? null,
          })),
          limit,
          nextCursor: shipments.length === limit ? offset + limit : null,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/flow/shipments',
    requireOrgMembership(db),
    requireOrgPermission('shipments.write'),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = createShipmentSchema.parse(req.body);
        const po = db
          .prepare('SELECT * FROM purchase_orders WHERE id = ? AND (buyer_org_id = ? OR supplier_org_id = ?) AND is_demo = 0')
          .get(input.purchaseOrderId, orgId, orgId) as
          | { id: string; po_number: string; buyer_org_id: string; supplier_org_id: string; status: string }
          | undefined;

        if (!po) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Purchase order not found or access denied.');
        }

        const count = (db.prepare('SELECT COUNT(*) AS c FROM shipments WHERE organisation_id = ?').get(orgId) as { c: number }).c;
        const shipmentNumber = `SHP-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
        const shipmentId = newId('shp');
        const now = new Date().toISOString();

        await logisticsAdapter.registerDispatch({
          shipmentNumber,
          pickupLocation: input.pickupLocation,
          deliveryAddress: input.deliveryAddress,
          carrierName: input.carrierName,
        });

        withTransaction(db, () => {
          db.prepare(
            `INSERT INTO shipments (
              id, shipment_number, organisation_id, purchase_order_id, buyer_org_id, supplier_org_id,
              carrier_name, driver_name, driver_phone, vehicle_plate, pickup_location, delivery_address,
              estimated_window, estimated_window_source, status, is_demo, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Requested', 0, ?, ?)`
          ).run(
            shipmentId,
            shipmentNumber,
            orgId,
            po.id,
            po.buyer_org_id,
            po.supplier_org_id,
            input.carrierName,
            input.driverName,
            input.driverPhone,
            input.vehiclePlate,
            input.pickupLocation,
            input.deliveryAddress,
            input.estimatedWindow ?? null,
            input.estimatedWindow ? (input.estimatedWindowSource || `Entered manually by ${req.user!.fullName}`) : null,
            now,
            now
          );

          db.prepare(
            `INSERT INTO delivery_events (id, shipment_id, status, location_note, notes, actor_user_id, created_at)
             VALUES (?, ?, 'Requested', ?, ?, ?, ?)`
          ).run(newId('dev'), shipmentId, input.pickupLocation, `Shipment created for ${po.po_number}`, req.user!.id, now);

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'shipment.created',
            targetType: 'shipment',
            targetId: shipmentId,
            changeSummary: `Created ${shipmentNumber} for ${po.po_number} via ${input.carrierName}`,
          });
        });

        res.status(201).json({ shipment: { id: shipmentId, shipmentNumber, status: 'Requested' } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/flow/shipments/:shipmentId/events',
    requireOrgMembership(db),
    requireOrgPermission('shipments.update_status'),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        const shipmentId = String(req.params.shipmentId);
        const input = shipmentEventSchema.parse(req.body);

        const shipment = db
          .prepare('SELECT * FROM shipments WHERE id = ? AND (buyer_org_id = ? OR supplier_org_id = ?) AND is_demo = 0')
          .get(shipmentId, orgId, orgId) as
          | { id: string; shipment_number: string; buyer_org_id: string; supplier_org_id: string; status: string }
          | undefined;

        if (!shipment) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Shipment not found or access denied.');
        }

        if (input.status === 'Failed' && !input.reasonCode) {
          throw new AppError('VALIDATION_ERROR', 400, 'A failure reason code is required when marking a delivery Failed.');
        }
        if (input.status === 'Delivered' && (!input.recipientName || input.recipientName.trim().length < 2)) {
          throw new AppError('VALIDATION_ERROR', 400, 'Recipient name is required for Proof of Delivery.');
        }

        const now = new Date().toISOString();
        const eventId = newId('dev');

        withTransaction(db, () => {
          db.prepare('UPDATE shipments SET status = ?, updated_at = ? WHERE id = ?').run(input.status, now, shipment.id);

          db.prepare(
            `INSERT INTO delivery_events (id, shipment_id, status, location_note, notes, reason_code, actor_user_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            eventId,
            shipment.id,
            input.status,
            input.locationNote,
            input.notes,
            input.reasonCode ?? null,
            req.user!.id,
            now
          );

          if (input.status === 'Delivered' && input.recipientName) {
            db.prepare(
              `INSERT OR REPLACE INTO proof_of_delivery (id, shipment_id, recipient_name, signature_text, captured_by_user_id, captured_at)
               VALUES (?, ?, ?, ?, ?, ?)`
            ).run(newId('pod'), shipment.id, input.recipientName, input.signatureText ?? '', req.user!.id, now);
          }

          const notifyOrg = orgId === shipment.buyer_org_id ? shipment.supplier_org_id : shipment.buyer_org_id;
          createNotification(db, {
            organisationId: notifyOrg,
            title: `${shipment.shipment_number}: ${input.status}`,
            body: input.notes,
            linkPath: '/app/flow',
          });

          writeAuditLog(db, {
            actorUserId: req.user!.id,
            organisationId: orgId,
            action: 'shipment.event_recorded',
            targetType: 'shipment',
            targetId: shipment.id,
            changeSummary: `${shipment.shipment_number} updated to ${input.status}`,
            reason: input.reasonCode ?? input.notes,
          });
        });

        res.status(201).json({ event: { id: eventId, status: input.status } });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/api/flow/disputes',
    requireOrgMembership(db),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const orgId = req.activeOrg!.organisationId;
        if (req.activeOrg!.isDemo) {
          throw new AppError('FORBIDDEN', 403, 'Demo workspace is read-only.');
        }
        const input = disputeSchema.parse(req.body);

        let ownsEntity = false;
        if (input.entityType === 'order') {
          ownsEntity = Boolean(
            db
              .prepare('SELECT id FROM purchase_orders WHERE id = ? AND (buyer_org_id = ? OR supplier_org_id = ?) AND is_demo = 0')
              .get(input.entityId, orgId, orgId)
          );
        } else if (input.entityType === 'shipment') {
          ownsEntity = Boolean(
            db
              .prepare('SELECT id FROM shipments WHERE id = ? AND (buyer_org_id = ? OR supplier_org_id = ?) AND is_demo = 0')
              .get(input.entityId, orgId, orgId)
          );
        } else if (input.entityType === 'invoice') {
          ownsEntity = Boolean(
            db
              .prepare('SELECT id FROM invoices WHERE id = ? AND (issuer_org_id = ? OR payer_org_id = ?) AND is_demo = 0')
              .get(input.entityId, orgId, orgId)
          );
        }

        if (!ownsEntity) {
          throw new AppError('TENANT_ISOLATION_VIOLATION', 403, 'Target entity not found or access denied.');
        }

        const disputeId = newId('dsp');
        const now = new Date().toISOString();

        db.prepare(
          `INSERT INTO disputes (id, organisation_id, entity_type, entity_id, reason, status, raised_by_user_id, is_demo, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'Open', ?, 0, ?, ?)`
        ).run(disputeId, orgId, input.entityType, input.entityId, input.reason, req.user!.id, now, now);

        writeAuditLog(db, {
          actorUserId: req.user!.id,
          organisationId: orgId,
          action: 'dispute.opened',
          targetType: input.entityType,
          targetId: input.entityId,
          changeSummary: `Opened dispute ${disputeId}`,
          reason: input.reason,
        });

        res.status(201).json({ dispute: { id: disputeId, status: 'Open' } });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
