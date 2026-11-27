import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditEvent, Notification, Report } from './models/misc';
import { Taxonomy } from './models/taxonomy';
import {
  api,
  appWithConfig,
  call,
  containsCoordinates,
  makeAdmin,
  makeFarmer,
  makePublishedRequest,
  makeWorker,
  register,
  startTestApp,
  type TestContext,
} from './test/helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
});
afterAll(async () => {
  await ctx.stop();
});

describe('safety reports', () => {
  it('lets any signed-in user file a private report, sanitised and audited', async () => {
    const worker = await makeWorker(ctx, 'Reporting Worker');
    const farmer = await makeFarmer(ctx);
    const request = await makePublishedRequest(ctx, farmer);
    const res = await call(ctx, worker)
      .post('/reports', {
        category: 'UNSAFE_CONDITIONS',
        description: '<b>No</b> water at the site',
        relatedRequestId: request.id,
      })
      .expect(201);
    expect(res.body.data).toMatchObject({
      category: 'UNSAFE_CONDITIONS',
      description: 'No water at the site',
      status: 'OPEN',
    });
    const audit = await AuditEvent.findOne({
      action: 'REPORT_CREATED',
      entityId: res.body.data.id,
    });
    expect(String(audit?.actorUserId)).toBe(worker.id);
  });

  it('requires authentication and valid input', async () => {
    await api(ctx)
      .post('/api/v1/reports')
      .send({ category: 'HARASSMENT', description: 'x' })
      .expect(401);
    const worker = await makeWorker(ctx, 'Invalid Reporter');
    const res = await call(ctx, worker)
      .post('/reports', { category: 'GOSSIP', description: '   ' })
      .expect(400);
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['body.category', 'body.description']));
  });

  it('is private: only admins can list or resolve reports', async () => {
    const reporter = await makeWorker(ctx, 'Private Reporter');
    const farmer = await makeFarmer(ctx);
    const admin = await makeAdmin(ctx);
    const created = await call(ctx, reporter)
      .post('/reports', { category: 'WAGE_MISMATCH', description: 'Paid less than posted' })
      .expect(201);

    await call(ctx, reporter).get('/reports').expect(403);
    await call(ctx, farmer).get('/reports').expect(403);
    await call(ctx, farmer)
      .patch(`/reports/${created.body.data.id}`, { status: 'DISMISSED' })
      .expect(403);

    const list = await call(ctx, admin).get('/reports').expect(200);
    expect(list.body.data.map((r: { id: string }) => r.id)).toContain(created.body.data.id);
    const resolved = await call(ctx, admin)
      .patch(`/reports/${created.body.data.id}`, {
        status: 'RESOLVED',
        resolutionNote: 'Spoke to the owner',
      })
      .expect(200);
    expect(resolved.body.data).toMatchObject({
      status: 'RESOLVED',
      resolutionNote: 'Spoke to the owner',
    });
    expect(await Report.countDocuments({ status: 'RESOLVED' })).toBeGreaterThan(0);
  });

  it('is rate limited', async () => {
    const limited = appWithConfig(ctx, { RATE_LIMIT_REPORT_MAX: '3' });
    const worker = await register(limited, 'WORKER', 'Spammy Reporter');
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await call(limited, worker).post('/reports', {
        category: 'HARASSMENT',
        description: `Report ${i}`,
      });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([201, 201, 201, 429, 429]);
  });
});

describe('notifications', () => {
  it('lists only the signed-in recipient and lets them mark one as read', async () => {
    const farmer = await makeFarmer(ctx);
    const request = await makePublishedRequest(ctx, farmer);
    const worker = await makeWorker(ctx, 'Notified Worker');
    const stranger = await makeWorker(ctx, 'Unrelated Worker');
    await call(ctx, worker).post(`/requests/${request.id}/applications`, {}).expect(201);

    const mine = await call(ctx, farmer).get('/notifications').expect(200);
    const note = mine.body.data.find((n: { type: string }) => n.type === 'APPLICATION_RECEIVED');
    expect(note).toMatchObject({ read: false, messageKey: 'notify.applicationReceived' });
    expect(note.data).toMatchObject({ worker: 'Notified Worker' });
    expect((await call(ctx, stranger).get('/notifications')).body.data).toHaveLength(0);

    await call(ctx, stranger).post(`/notifications/${note.id}/read`).expect(404);
    expect((await Notification.findById(note.id))?.read).toBe(false);
    const read = await call(ctx, farmer).post(`/notifications/${note.id}/read`).expect(200);
    expect(read.body.data.read).toBe(true);
  });
});

describe('taxonomy', () => {
  it('serves crops, tasks, districts and named places without coordinates', async () => {
    const res = await api(ctx).get('/api/v1/taxonomies').expect(200);
    expect(res.body.data.crops).toEqual(
      expect.arrayContaining(['coffee', 'paddy', 'ragi', 'arecanut']),
    );
    expect(res.body.data.crops).toHaveLength(9);
    expect(res.body.data.tasks).toHaveLength(12);
    expect(res.body.data.districts).toHaveLength(8);
    expect(res.body.data.places[0]).toEqual({
      key: expect.any(String),
      district: expect.any(String),
    });
    expect(containsCoordinates(res.body)).toBe(false);
  });

  it('lets an admin deactivate an entry, and only an admin', async () => {
    const admin = await makeAdmin(ctx);
    const farmer = await makeFarmer(ctx);
    const banana = await Taxonomy.findOne({ kind: 'CROP', key: 'banana' });
    await call(ctx, farmer)
      .patch(`/admin/taxonomies/${banana?._id}`, { active: false })
      .expect(403);
    await call(ctx, admin).patch(`/admin/taxonomies/${banana?._id}`, { active: false }).expect(200);
    const res = await api(ctx).get('/api/v1/taxonomies').expect(200);
    expect(res.body.data.crops).not.toContain('banana');
    await call(ctx, admin).patch(`/admin/taxonomies/${banana?._id}`, { active: true }).expect(200);
  });
});

describe('admin views', () => {
  it('lists users, requests, bookings and the audit log for admins only', async () => {
    const admin = await makeAdmin(ctx);
    const farmer = await makeFarmer(ctx);
    await makePublishedRequest(ctx, farmer);

    for (const path of [
      '/admin/users',
      '/admin/requests',
      '/admin/bookings',
      '/admin/audit',
      '/admin/taxonomies',
    ]) {
      await call(ctx, farmer).get(path).expect(403);
      await call(ctx, admin).get(path).expect(200);
    }
    const audit = await call(ctx, admin).get('/admin/audit').expect(200);
    expect(audit.body.data.map((e: { action: string }) => e.action)).toEqual(
      expect.arrayContaining(['REQUEST_PUBLISHED', 'REQUEST_CREATED']),
    );
    const users = await call(ctx, admin).get('/admin/users').expect(200);
    expect(JSON.stringify(users.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect(containsCoordinates(users.body)).toBe(false);
  });

  it('does not let an admin suspend themselves', async () => {
    const admin = await makeAdmin(ctx);
    await call(ctx, admin).patch(`/admin/users/${admin.id}`, { status: 'SUSPENDED' }).expect(403);
  });
});

describe('request IDs and logging hygiene', () => {
  it('echoes a request ID on errors too', async () => {
    const res = await api(ctx).get('/api/v1/requests').expect(401);
    expect(res.body.meta.requestId).toEqual(res.headers['x-request-id']);
  });
});
