import { Router } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { demoLeadSchema } from '../../shared/schemas.ts';
import { newId } from '../common/crypto.ts';
import { createRateLimiter } from '../common/rate-limit.ts';

export function createPublicRouter(db: DatabaseSync): Router {
  const router = Router();
  const leadLimiter = createRateLimiter({ bucket: 'demo-leads', windowMs: 60_000, maxRequests: 10 });

  router.get('/api/public/integrations-status', (_req, res, next) => {
    try {
      const integrations = db
        .prepare('SELECT provider_key, display_name, category, state, config_summary FROM integration_connections ORDER BY category ASC')
        .all();
      res.json({ integrations });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/public/demo-leads', leadLimiter, (req, res, next) => {
    try {
      const input = demoLeadSchema.parse(req.body);
      const id = newId('lead');
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO demo_leads (id, full_name, business_name, email, phone, org_type, monthly_volume_note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, input.fullName, input.businessName, input.email, input.phone, input.orgType, input.monthlyVolumeNote, now);

      res.status(201).json({
        ok: true,
        leadId: id,
        message: 'Demonstration request recorded. Our Nairobi commercial infrastructure team will respond via email.',
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
