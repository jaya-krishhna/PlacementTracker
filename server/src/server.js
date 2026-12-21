// Entry point: connect to MongoDB, then listen. Shuts down cleanly on signals.
import { env } from './config/env.js';
import { logger } from './common/logger.js';
import { connectDb, disconnectDb } from './config/db.js';
import { createApp } from './app.js';
import { passwordService } from './modules/auth/password.service.js';
import { getAiProvider } from './ai/provider.factory.js';
import { scheduler } from './modules/scheduler/index.js';

async function main() {
  getAiProvider(); // fail fast if the AI provider is misconfigured
  await connectDb(env.MONGODB_URI, {
    auth: env.MONGODB_USERNAME ? { username: env.MONGODB_USERNAME, password: env.MONGODB_PASSWORD } : undefined,
  });
  await passwordService.warmUp(); // precompute the dummy hash used for timing equalisation

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT} (docs: /api/docs)`);
    if (env.SCHEDULER_ENABLED) scheduler.start();
    else logger.info('Scheduler disabled (SCHEDULER_ENABLED=false)');
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    scheduler.stop();
    server.close(async () => {
      await disconnectDb().catch(() => {});
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  logger.fatal({ err: { name: err?.name, message: err?.message } }, 'Failed to start server');
  process.exit(1);
});