import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { installKeyedErrorMap } from '@krishilink/shared';
import { successEnvelope } from './http/envelope';
import { buildOpenApi } from './openapi';
import { createErrorHandler, notFoundHandler } from './http/errors';
import { getRequestId, requestId } from './http/request-id';
import { createApplicationsRouter } from './routes/applications';
import { createAuthRouter } from './routes/auth';
import { createBookingsRouter } from './routes/bookings';
import { createGroupsRouter } from './routes/groups';
import { createAdminRouter, createNotificationsRouter, createReportsRouter } from './routes/misc';
import { createRequestsRouter } from './routes/requests';
import { createTaxonomiesRouter } from './routes/taxonomies';
import { createUsersRouter } from './routes/users';
import type { AppDeps } from './types';

export type { AppDeps } from './types';

installKeyedErrorMap();

export function createApp(deps: AppDeps): Express {
  const { config, logger } = deps;
  const app = express();
  app.disable('x-powered-by');

  app.use(requestId);
  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => getRequestId(res as unknown as { locals: Record<string, unknown> }),
      // Only the method and path are logged; query strings and bodies may hold personal data.
      serializers: {
        req: (req: { id: string; method: string; url: string }) => ({
          id: req.id,
          method: req.method,
          url: req.url.split('?')[0],
        }),
      },
    }),
  );
  app.use(helmet());
  app.use(cors({ origin: config.webOrigin, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.get('/health', (_req, res) => {
    res.json(successEnvelope({ status: 'ok', timezone: config.timezone }, getRequestId(res)));
  });
  api.get('/openapi.json', (_req, res) => {
    res.json(buildOpenApi());
  });
  api.use('/auth', createAuthRouter(deps));
  api.use('/users', createUsersRouter(deps));
  api.use('/taxonomies', createTaxonomiesRouter());
  api.use('/requests', createRequestsRouter(deps));
  api.use(createApplicationsRouter(deps));
  api.use(createBookingsRouter(deps));
  api.use(createGroupsRouter(deps));
  api.use('/notifications', createNotificationsRouter(deps));
  api.use('/reports', createReportsRouter(deps));
  api.use('/admin', createAdminRouter(deps));
  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
