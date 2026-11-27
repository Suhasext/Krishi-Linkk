import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { GlobalSetupContext } from 'vitest/node';

let replSet: MongoMemoryReplSet | undefined;

/** One in-memory single-node replica set for all API tests (transactions need a replica set). */
export async function setup({ provide }: GlobalSetupContext): Promise<void> {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  provide('mongoUri', replSet.getUri());
}

export async function teardown(): Promise<void> {
  await replSet?.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}
