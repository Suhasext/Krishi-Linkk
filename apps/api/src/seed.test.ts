import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { haversineKm } from './matching/geo';
import { Booking, GroupAssignment } from './models/booking';
import { User } from './models/user';
import { WorkRequest } from './models/work-request';
import { WorkerProfile } from './models/profiles';
import { DEMO_LOGIN_PASSWORD, DEMO_LOGINS, seedDemo } from './seed/demo';
import { api, call, newKey, startTestApp, type TestContext } from './test/helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
  await seedDemo(ctx.config);
});
afterAll(async () => {
  await ctx.stop();
});

const login = async (email: string) => {
  const res = await api(ctx)
    .post('/api/v1/auth/login')
    .send({ identifier: email, password: DEMO_LOGIN_PASSWORD })
    .expect(200);
  return { token: res.body.data.accessToken as string, id: res.body.data.user.id as string };
};

describe('demo seed', () => {
  it('is idempotent: running it again changes nothing', async () => {
    const counts = async () => ({
      users: await User.countDocuments(),
      requests: await WorkRequest.countDocuments(),
      bookings: await Booking.countDocuments(),
      assignments: await GroupAssignment.countDocuments(),
    });
    const before = await counts();
    await seedDemo(ctx.config);
    expect(await counts()).toEqual(before);
    expect(before).toMatchObject({ users: 16, requests: 5, assignments: 6 });
  });

  it('creates the four demo accounts, which can sign in, with hashed passwords', async () => {
    for (const demo of DEMO_LOGINS) {
      const { id } = await login(demo.email);
      const stored = await User.findById(id);
      expect(stored?.role).toBe(demo.role);
      expect(stored?.isDemo).toBe(true);
      expect(stored?.passwordHash).toMatch(/^\$2[aby]\$/);
    }
  });

  it('seeds the five requests described in the PRD', async () => {
    const byKey = async (key: string) => WorkRequest.findOne({ fixtureKey: key });
    expect(await byKey('request-coffee-picking-mudigere')).toMatchObject({
      status: 'PUBLISHED',
      headcountRequired: 8,
      filledCount: 3,
      wage: { amount: 650, unit: 'PER_DAY' },
    });
    expect(await byKey('request-paddy-transplanting-mandya')).toMatchObject({
      status: 'PUBLISHED',
      headcountRequired: 12,
      filledCount: 0,
      wage: { amount: 700 },
    });
    expect(await byKey('request-arecanut-maintenance-koppa')).toMatchObject({
      status: 'PAUSED',
      headcountRequired: 5,
    });
    expect(await byKey('request-coffee-sorting-group-chikkamagaluru')).toMatchObject({
      kind: 'GROUP',
      status: 'PUBLISHED',
      headcountRequired: 6,
    });
    expect(await byKey('request-ragi-weeding-history')).toMatchObject({ status: 'COMPLETED' });
    expect(await Booking.countDocuments({ status: 'CONFIRMED' })).toBeGreaterThanOrEqual(3);
  });

  it('places nearby-search fixtures about 14 km and 16 km from the Mudigere request', async () => {
    const request = await WorkRequest.findOne({ fixtureKey: 'request-coffee-picking-mudigere' });
    const distanceOf = async (email: string) => {
      const user = await User.findOne({ email });
      const profile = await WorkerProfile.findOne({ userId: user?._id });
      return haversineKm(
        { lat: request?.location?.lat ?? 0, lng: request?.location?.lng ?? 0 },
        { lat: profile?.homeArea?.lat ?? 0, lng: profile?.homeArea?.lng ?? 0 },
      );
    };
    expect(await distanceOf('worker.near14@krishilink.local')).toBeCloseTo(14, 1);
    expect(await distanceOf('worker.far16@krishilink.local')).toBeCloseTo(16, 1);
    const wide = await User.findOne({ email: 'worker.wide25@krishilink.local' });
    expect((await WorkerProfile.findOne({ userId: wide?._id }))?.searchRadiusKm).toBe(25);
  });

  it('shows the 14 km worker, hides the 16 km one, and reveals the 25 km worker at a wider radius', async () => {
    const farmer = await login('farmer.demo@krishilink.local');
    const request = await WorkRequest.findOne({ fixtureKey: 'request-coffee-picking-mudigere' });
    const names = async (query = '') =>
      (
        await call(ctx, farmer).get(`/requests/${request?._id}/matches${query}`).expect(200)
      ).body.data.items.map((item: { name: string }) => item.name);

    const base = await names();
    expect(base).toEqual(expect.arrayContaining(['Kavitha (demo)', 'Manjula (demo)']));
    expect(base).not.toContain('Mahesh (demo)');
    expect(base).not.toContain('Shobha (demo)');

    await call(ctx, farmer).put('/users/me/settings', { searchRadiusKm: 25 }).expect(200);
    const wide = await names();
    expect(wide).toContain('Shobha (demo)');
    expect(wide).not.toContain('Mahesh (demo)');
  });

  it('gives the overlapping worker a SCHEDULE_CONFLICT when confirmed on the coffee request', async () => {
    const farmer = await login('farmer.demo@krishilink.local');
    const request = await WorkRequest.findOne({ fixtureKey: 'request-coffee-picking-mudigere' });
    const overlap = await User.findOne({ email: 'worker.overlap@krishilink.local' });
    const applications = await call(ctx, farmer)
      .get(`/requests/${request?._id}/applications`)
      .expect(200);
    const application = applications.body.data.find(
      (entry: { workerUserId: string }) => entry.workerUserId === String(overlap?._id),
    );
    expect(application.status).toBe('ACCEPTED');

    const res = await call(ctx, farmer)
      .post(`/requests/${request?._id}/bookings`, {
        applicationId: application.id,
        idempotencyKey: newKey(),
      })
      .expect(409);
    expect(res.body.error.code).toBe('SCHEDULE_CONFLICT');
  });

  it('lets the demo worker apply and the farmer confirm (the walkthrough path)', async () => {
    const farmer = await login('farmer.demo@krishilink.local');
    const worker = await login('worker.demo@krishilink.local');
    const request = await WorkRequest.findOne({ fixtureKey: 'request-coffee-picking-mudigere' });
    const applied = await call(ctx, worker)
      .post(`/requests/${request?._id}/applications`, {})
      .expect(201);
    await call(ctx, farmer)
      .patch(`/applications/${applied.body.data.id}`, { action: 'ACCEPT' })
      .expect(200);
    const booked = await call(ctx, farmer)
      .post(`/requests/${request?._id}/bookings`, {
        applicationId: applied.body.data.id,
        idempotencyKey: newKey(),
      })
      .expect(201);
    expect(booked.body.data.status).toBe('CONFIRMED');
    const calendar = await call(ctx, worker).get('/bookings').expect(200);
    expect(calendar.body.data).toHaveLength(1);
  });

  it('seeds the group in mixed assignment states', async () => {
    const coordinator = await login('coordinator.demo@krishilink.local');
    const request = await WorkRequest.findOne({ kind: 'GROUP' });
    const res = await call(ctx, coordinator).get(`/group-requests/${request?._id}`).expect(200);
    const statuses = res.body.data.assignments.map((a: { status: string }) => a.status).sort();
    expect(statuses).toEqual([
      'CONFIRMED',
      'CONFLICT',
      'DECLINED',
      'PROPOSED',
      'PROPOSED',
      'WORKER_ACCEPTED',
    ]);
    expect(res.body.data.counts).toEqual({
      required: 6,
      proposed: 2,
      accepted: 1,
      confirmed: 1,
      conflict: 1,
    });
  });
});
