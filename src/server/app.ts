import express, { type Express } from 'express';
import type { DatabaseSync } from 'node:sqlite';
import { attachSessionMiddleware, requireOrgMembership, type AuthenticatedRequest } from './common/auth-middleware.ts';
import { errorHandlerMiddleware } from './common/errors.ts';
import { createIdentityRouter } from './domains/identity.ts';
import { createOrganisationsRouter } from './domains/organisations.ts';
import { createTradeRouter } from './domains/trade.ts';
import { createOpsRouter } from './domains/ops.ts';
import { createFlowRouter } from './domains/flow.ts';
import { createPayRouter } from './domains/pay.ts';
import { createInsightRouter } from './domains/insight.ts';
import { createSubscriptionsRouter } from './domains/subscriptions.ts';
import { createAdminRouter } from './domains/admin.ts';
import { createPublicRouter } from './domains/public.ts';

export function createApiApp(db: DatabaseSync): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '4mb' }));
  app.use(attachSessionMiddleware(db));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'mtaanex' });
  });

  app.get('/api/integrations/status', requireOrgMembership(db), (_req: AuthenticatedRequest, res, next) => {
    try {
      const integrations = db
        .prepare('SELECT provider_key, display_name, category, state, config_summary, updated_at FROM integration_connections ORDER BY category ASC')
        .all();
      res.json({ integrations });
    } catch (err) {
      next(err);
    }
  });

  app.use(createPublicRouter(db));
  app.use(createIdentityRouter(db));
  app.use(createOrganisationsRouter(db));
  app.use(createTradeRouter(db));
  app.use(createOpsRouter(db));
  app.use(createFlowRouter(db));
  app.use(createPayRouter(db));
  app.use(createInsightRouter(db));
  app.use(createSubscriptionsRouter(db));
  app.use(createAdminRouter(db));

  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found.',
      },
    });
  });

  app.use(errorHandlerMiddleware);
  return app;
}
