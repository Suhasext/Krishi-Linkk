import mongoose from 'mongoose';
import { TAXONOMY_KEYS, TAXONOMY_KINDS } from '@krishilink/shared';
import { loadConfig } from '../config';
import { loadEnvFile } from '../env-file';
import { Taxonomy } from '../models/taxonomy';
import { DEMO_LOGINS, DEMO_LOGIN_PASSWORD, seedDemo } from './demo';
import { seedTaxonomy } from './taxonomy';

async function main(): Promise<void> {
  loadEnvFile();
  const config = loadConfig();
  if (config.nodeEnv === 'production') {
    throw new Error('Refusing to seed demo data when NODE_ENV=production.');
  }
  await mongoose.connect(config.mongodbUri);
  try {
    // Index creation makes the unique and partial indexes exist before any upsert.
    await mongoose.connection.syncIndexes();
    await seedTaxonomy();
    const expected = TAXONOMY_KINDS.reduce((sum, kind) => sum + TAXONOMY_KEYS[kind].length, 0);
    console.log(`Taxonomy: ${await Taxonomy.countDocuments()} rows (expected ${expected}).`);

    const demo = await seedDemo(config);
    console.log(
      `Demo data: ${demo.users} users, ${demo.requests} requests, ${demo.bookings} bookings, ${demo.assignments} group assignments.`,
    );
    console.log('\nDemo accounts (fictional, local only):');
    for (const login of DEMO_LOGINS)
      console.log(`  ${login.role.padEnd(12)} ${login.email} / ${DEMO_LOGIN_PASSWORD}`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err: unknown) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
