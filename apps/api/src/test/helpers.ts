import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { inject } from 'vitest';
import type { Express } from 'express';
import type { GeoPoint } from '../matching/geo';
import { pointNorthOf } from '../matching/geo';
import { createApp } from '../app';
import { hashPassword } from '../auth/password';
import { loadConfig, type AppConfig } from '../config';
import { createLogger } from '../logger';
import { Booking } from '../models/booking';
import { AuditEvent } from '../models/misc';
import { CoordinatorProfile, FarmProfile, WorkerProfile } from '../models/profiles';
import { User } from '../models/user';
import { WorkRequest } from '../models/work-request';
import { seedTaxonomy } from '../seed/taxonomy';

export const MUDIGERE: GeoPoint = { lat: 13.133, lng: 75.64 };
export const PASSWORD = 'TestPass123!';

export interface TestContext {
  app: Express;
  config: AppConfig;
  stop: () => Promise<void>;
}

export async function startTestApp(overrides: Record<string, string> = {}): Promise<TestContext> {
  const config = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
    RATE_LIMIT_LOGIN_MAX: '1000',
    RATE_LIMIT_REPORT_MAX: '1000',
    ...overrides,
  });
  await mongoose.connect(inject('mongoUri'), { dbName: `t_${randomUUID().replace(/-/g, '')}` });
  // Indexes (unique, partial) must exist before tests rely on them.
  await mongoose.connection.syncIndexes();
  await seedTaxonomy();
  const app = createApp({ config, logger: createLogger(config) });
  return {
    app,
    config,
    stop: async () => {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    },
  };
}

export const api = (ctx: TestContext) => request(ctx.app);

/** A second app on the same database with different config (for example a tiny rate limit). */
export function appWithConfig(ctx: TestContext, overrides: Record<string, string>): TestContext {
  const config = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
    ...overrides,
  });
  return { ...ctx, config, app: createApp({ config, logger: createLogger(config) }) };
}

export interface Account {
  id: string;
  token: string;
  email: string;
  name: string;
}

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter += 1)}`;

export async function register(
  ctx: TestContext,
  role: 'FARMER' | 'WORKER' | 'COORDINATOR',
  name: string,
  extra: Record<string, unknown> = {},
): Promise<Account> {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}.${unique()}@test.local`;
  const res = await api(ctx)
    .post('/api/v1/auth/register')
    .send({
      role,
      name,
      email,
      password: PASSWORD,
      preferredLanguage: 'kn-IN',
      adultConfirmed: role !== 'FARMER',
      termsAccepted: true,
      privacyAccepted: true,
      ...extra,
    });
  if (res.status !== 201)
    throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.data.user.id, token: res.body.data.accessToken, email, name };
}

export const call = (ctx: TestContext, account: Pick<Account, 'token'>) => ({
  get: (path: string) =>
    api(ctx).get(`/api/v1${path}`).set('Authorization', `Bearer ${account.token}`),
  post: (path: string, body?: object) =>
    api(ctx).post(`/api/v1${path}`).set('Authorization', `Bearer ${account.token}`).send(body),
  put: (path: string, body?: object) =>
    api(ctx).put(`/api/v1${path}`).set('Authorization', `Bearer ${account.token}`).send(body),
  patch: (path: string, body?: object) =>
    api(ctx).patch(`/api/v1${path}`).set('Authorization', `Bearer ${account.token}`).send(body),
  delete: (path: string) =>
    api(ctx).delete(`/api/v1${path}`).set('Authorization', `Bearer ${account.token}`),
});

export interface WorkerOptions {
  point?: GeoPoint | null;
  radiusKm?: number;
  skills?: {
    cropId: string;
    taskId: string;
    proficiency: 'BEGINNER' | 'INTERMEDIATE' | 'EXPERIENCED';
  }[];
  languages?: string[];
  availability?: { startDate: string; endDate: string; startTime: string; endTime: string }[];
  wagePreference?: { amount: number; unit: 'PER_DAY' | 'PER_HOUR' | 'PER_TASK' } | null;
  safetyAck?: boolean;
  complete?: boolean;
}

export const FULL_DECEMBER = {
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  startTime: '06:00',
  endTime: '18:00',
};

/** Creates a worker with a complete profile. `point` sets the private home coordinates exactly. */
export async function makeWorker(
  ctx: TestContext,
  name: string,
  options: WorkerOptions = {},
): Promise<Account> {
  const account = await register(ctx, 'WORKER', name);
  const {
    point = pointNorthOf(MUDIGERE, 2),
    radiusKm,
    skills = [{ cropId: 'coffee', taskId: 'picking', proficiency: 'EXPERIENCED' }],
    languages = ['kn'],
    availability = [FULL_DECEMBER],
    wagePreference = { amount: 600, unit: 'PER_DAY' },
    safetyAck = true,
    complete = true,
  } = options;

  const res = await call(ctx, account).put('/users/me/profile', {
    skills: complete ? skills : [],
    homeArea: point ? { place: 'mudigere' } : null,
    ...(radiusKm ? { searchRadiusKm: radiusKm } : {}),
    languages,
    availability,
    wagePreference,
    transport: 'OWN',
  });
  if (res.status !== 200)
    throw new Error(`profile failed: ${res.status} ${JSON.stringify(res.body)}`);

  if (point) {
    await WorkerProfile.updateOne(
      { userId: account.id },
      { 'homeArea.lat': point.lat, 'homeArea.lng': point.lng },
    );
  }
  if (safetyAck) {
    const consent = await call(ctx, account).post('/users/me/consents', {
      safetyAcknowledged: true,
    });
    if (consent.status !== 200) throw new Error('safety consent failed');
  }
  return account;
}

export async function makeFarmer(ctx: TestContext, name = 'Farmer One'): Promise<Account> {
  const account = await register(ctx, 'FARMER', name);
  const res = await call(ctx, account).put('/users/me/profile', {
    farmName: `${name} Estate`,
    crops: ['coffee'],
    location: { place: 'mudigere' },
    preferredContact: 'IN_APP',
  });
  if (res.status !== 200) throw new Error(`farm profile failed: ${JSON.stringify(res.body)}`);
  return account;
}

export async function makeCoordinator(
  ctx: TestContext,
  name = 'Coordinator One',
): Promise<Account> {
  const account = await register(ctx, 'COORDINATOR', name);
  const res = await call(ctx, account).put('/users/me/profile', {
    organizationName: `${name} Labour Group`,
    baseLocation: { place: 'chikkamagaluru' },
  });
  if (res.status !== 200)
    throw new Error(`coordinator profile failed: ${JSON.stringify(res.body)}`);
  return account;
}

export const coffeeRequestBody = (overrides: Record<string, unknown> = {}) => ({
  cropId: 'coffee',
  taskId: 'picking',
  title: 'Coffee picking at Mudigere',
  description: 'Hand picking of ripe cherries',
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  startTime: '08:00',
  endTime: '16:00',
  location: { place: 'mudigere', village: 'Test village' },
  headcountRequired: 3,
  wage: { amount: 650, unit: 'PER_DAY' },
  siteNotes: 'Meet at the estate gate. Water is provided.',
  safetyNotes: 'Wear boots. Watch for snakes in the shade.',
  ...overrides,
});

/** Creates and publishes a coffee request, then pins its coordinates to the Mudigere point. */
export async function makePublishedRequest(
  ctx: TestContext,
  farmer: Account,
  overrides: Record<string, unknown> = {},
): Promise<{
  id: string;
  body: Record<string, unknown> & {
    status: string;
    filledCount: number;
    openSlots: number;
    headcountRequired: number;
  };
}> {
  const created = await call(ctx, farmer).post('/requests', coffeeRequestBody(overrides));
  if (created.status !== 201) throw new Error(`create failed: ${JSON.stringify(created.body)}`);
  const id = created.body.data.id as string;
  const published = await call(ctx, farmer).post(`/requests/${id}/publish`);
  if (published.status !== 200)
    throw new Error(`publish failed: ${JSON.stringify(published.body)}`);
  await WorkRequest.updateOne(
    { _id: id },
    { 'location.lat': MUDIGERE.lat, 'location.lng': MUDIGERE.lng },
  );
  return { id, body: published.body.data };
}

/** Worker applies; owner accepts. Returns the application ID ready for confirmation. */
export async function acceptedApplication(
  ctx: TestContext,
  farmer: Account,
  worker: Account,
  requestId: string,
): Promise<string> {
  const applied = await call(ctx, worker).post(`/requests/${requestId}/applications`, {});
  if (applied.status !== 201) throw new Error(`apply failed: ${JSON.stringify(applied.body)}`);
  const accepted = await call(ctx, farmer).patch(`/applications/${applied.body.data.id}`, {
    action: 'ACCEPT',
  });
  if (accepted.status !== 200) throw new Error(`accept failed: ${JSON.stringify(accepted.body)}`);
  return applied.body.data.id as string;
}

let keyCounter = 0;
export const newKey = () => `test-key-${Date.now()}-${(keyCounter += 1)}`;

export async function setUserStatus(userId: string, status: 'ACTIVE' | 'SUSPENDED' | 'DELETED') {
  await User.updateOne({ _id: userId }, { status });
}

export async function makeAdmin(ctx: TestContext): Promise<Account> {
  const email = `admin.${unique()}@test.local`;
  const user = await User.create({
    role: 'ADMIN',
    name: 'Test Admin',
    email,
    passwordHash: await hashPassword(PASSWORD, ctx.config.bcryptCost),
    isAdultConfirmed: true,
  });
  const res = await api(ctx)
    .post('/api/v1/auth/login')
    .send({ identifier: email, password: PASSWORD });
  return { id: String(user._id), token: res.body.data.accessToken, email, name: 'Test Admin' };
}

export const models = {
  Booking,
  AuditEvent,
  FarmProfile,
  CoordinatorProfile,
  WorkerProfile,
  WorkRequest,
  User,
};

/**
 * Empties every collection except taxonomy so a test starts from a clean slate. The raw driver is
 * used for audit events because the model refuses deletes by design.
 */
export async function resetData(): Promise<void> {
  const collections = await mongoose.connection.db?.collections();
  for (const collection of collections ?? []) {
    if (collection.collectionName === 'taxonomies') continue;
    await collection.deleteMany({});
  }
}

/** True when any object key anywhere in the value looks like a coordinate. */
export function containsCoordinates(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsCoordinates);
  if (value && typeof value === 'object') {
    return Object.entries(value).some(
      ([key, entry]) =>
        ['lat', 'lng', 'latitude', 'longitude', 'homeArea.lat'].includes(key) ||
        containsCoordinates(entry),
    );
  }
  return false;
}
