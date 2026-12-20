// Builds the Express app. No listening and no DB connection here, so tests
// can create a fresh app (with fresh rate-limit stores) whenever they need one.
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { env, isProduction } from './config/env.js';
import { buildOpenApiDocument } from './config/swagger.js';
import { logger } from './common/logger.js';
import { newId } from './common/utils/crypto.js';
import { createGlobalLimiter } from './common/middleware/rateLimit.js';
import { notFound } from './common/middleware/notFound.js';
import { errorHandler } from './common/middleware/error.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createApplicationRouter } from './modules/applications/application.routes.js';
import { createDashboardRouter } from './modules/dashboard/dashboard.routes.js';
import { createGmailRouter } from './modules/gmail/gmail.routes.js';
import { createSenderRouter } from './modules/senders/sender.routes.js';
import { createSyncRouter, createEmailRouter } from './modules/emails/email.routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.headers['x-request-id']?.toString().slice(0, 64) || newId(),
      // Log only method, path and status: never headers, bodies or query strings.
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, path: req.url?.split('?')[0] }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Plain-http localhost would break if assets were upgraded to https.
          upgradeInsecureRequests: isProduction ? [] : null,
        },
      },
    }),
  );
  app.use(cors({ origin: [env.APP_BASE_URL], credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(createGlobalLimiter());

  app.use(createHealthRouter());

  const openApiDoc = buildOpenApiDocument();
  app.get('/api/docs.json', (_req, res) => res.json(openApiDoc));
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(openApiDoc, {
      customSiteTitle: 'Placement Tracker API',
      swaggerOptions: { persistAuthorization: true, withCredentials: true },
    }),
  );

  app.use('/api/auth', createAuthRouter());
  app.use('/api/applications', createApplicationRouter());
  app.use('/api/dashboard', createDashboardRouter());
  app.use('/api/gmail/senders', createSenderRouter());
  app.use('/api/gmail/sync', createSyncRouter());
  app.use('/api/gmail', createGmailRouter());
  app.use('/api/emails', createEmailRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}