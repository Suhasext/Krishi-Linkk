import mongoose from 'mongoose';
import { loadConfig } from './config';
import { loadEnvFile } from './env-file';
import { createApp } from './app';
import { createLogger } from './logger';

loadEnvFile();
const config = loadConfig();
const logger = createLogger(config);

async function main(): Promise<void> {
  await mongoose.connect(config.mongodbUri);
  logger.info('Connected to MongoDB');

  const app = createApp({ config, logger });
  const server = app.listen(config.apiPort, () => {
    logger.info(`API listening on port ${config.apiPort}`);
  });

  const shutdown = (): void => {
    server.close(() => {
      void mongoose.disconnect().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err: unknown) => {
  logger.error({ err }, 'Failed to start API');
  process.exit(1);
});
