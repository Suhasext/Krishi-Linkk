import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from '../app';
import { loadConfig } from '../config';
import { createLogger } from '../logger';
import { seedDemo } from '../seed/demo';
import { seedTaxonomy } from '../seed/taxonomy';

/**
 * Self-contained API for the Playwright journey. It starts its own in-memory MongoDB replica set
 * (so no Docker is needed), seeds the demo data and serves the API. For tests only.
 */
const port = Number(process.env.E2E_API_PORT ?? 4100);
const webOrigin = process.env.E2E_WEB_ORIGIN ?? 'http://localhost:5174';

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
await mongoose.connect(replSet.getUri(), { dbName: 'krishilink_e2e' });

const config = loadConfig({
  NODE_ENV: 'test',
  JWT_SECRET: 'e2e-secret-e2e-secret-e2e-secret-0123456789',
  WEB_ORIGIN: webOrigin,
  API_PORT: String(port),
  RATE_LIMIT_LOGIN_MAX: '1000',
  RATE_LIMIT_REPORT_MAX: '1000',
});

await mongoose.connection.syncIndexes();
await seedTaxonomy();
await seedDemo(config);

const server = createApp({ config, logger: createLogger(config) }).listen(port, () => {
  console.log(`E2E API ready on http://localhost:${port}/api/v1`);
});

const shutdown = (): void => {
  server.close(() => {
    void mongoose
      .disconnect()
      .then(() => replSet.stop())
      .finally(() => process.exit(0));
  });
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
