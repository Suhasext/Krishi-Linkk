import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  call,
  coffeeRequestBody,
  makeCoordinator,
  makeFarmer,
  makePublishedRequest,
  makeWorker,
  newKey,
  acceptedApplication,
  register,
  startTestApp,
  api,
  type TestContext,
} from './test/helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
});
afterAll(async () => {
  await ctx.stop();
});

const paths = (res: { body: { error: { details: { path: string }[] } } }) =>
  res.body.error.details.map((detail) => detail.path);

describe('request validation', () => {
  it('creates a partial draft, but refuses to publish until every required field is present', async () => {
    const farmer = await makeFarmer(ctx);
    const draft = await call(ctx, farmer).post('/requests', { title: 'Half written' }).expect(201);
    expect(draft.body.data).toMatchObject({ status: 'DRAFT', title: 'Half written' });

    const res = await call(ctx, farmer).post(`/requests/${draft.body.data.id}/publish`).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(paths(res)).toEqual(
      expect.arrayContaining([
        'body.cropId',
        'body.taskId',
        'body.startDate',
        'body.endDate',
        'body.startTime',
        'body.endTime',
        'body.location',
        'body.headcountRequired',
        'body.wage',
        'body.siteNotes',
        'body.safetyNotes',
      ]),
    );
    for (const detail of res.body.error.details) expect(detail.messageKey).toMatch(/^validation\./);
  });

  it('requires site notes and safety notes to publish', async () => {
    const farmer = await makeFarmer(ctx);
    const body = coffeeRequestBody();
    const draft = await call(ctx, farmer)
      .post('/requests', { ...body, siteNotes: undefined, safetyNotes: '   ' })
      .expect(400);
    // Whitespace-only text is not a valid note, even on a draft.
    expect(paths(draft)).toContain('body.safetyNotes');
  });

  it.each([
    ['end date before start date', { endDate: '2026-12-09' }, 'body.endTime'],
    ['same-day end equal to start', { endDate: '2026-12-10', endTime: '08:00' }, 'body.endTime'],
    ['same-day end before start', { endDate: '2026-12-10', endTime: '07:00' }, 'body.endTime'],
    ['an impossible date', { startDate: '2026-13-45' }, 'body.startDate'],
    ['a malformed time', { startTime: '25:99' }, 'body.startTime'],
    ['a zero wage', { wage: { amount: 0, unit: 'PER_DAY' } }, 'body.wage.amount'],
    ['a negative wage', { wage: { amount: -5, unit: 'PER_DAY' } }, 'body.wage.amount'],
    ['an unknown wage unit', { wage: { amount: 500, unit: 'PER_YEAR' } }, 'body.wage.unit'],
    ['a zero headcount', { headcountRequired: 0 }, 'body.headcountRequired'],
    ['a headcount above 500', { headcountRequired: 501 }, 'body.headcountRequired'],
    ['a fractional headcount', { headcountRequired: 2.5 }, 'body.headcountRequired'],
    ['an unknown crop', { cropId: 'mango' }, 'body.cropId'],
    ['an unknown place', { location: { place: 'atlantis' } }, 'body.location.place'],
  ])('rejects %s with a field error', async (_label, override, expectedPath) => {
    const farmer = await makeFarmer(ctx);
    const res = await call(ctx, farmer).post('/requests', coffeeRequestBody(override)).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(paths(res)).toContain(expectedPath);
  });

  it('accepts a same-day request and a headcount of exactly 500', async () => {
    const farmer = await makeFarmer(ctx);
    await call(ctx, farmer)
      .post(
        '/requests',
        coffeeRequestBody({ endDate: '2026-12-10', endTime: '08:01', headcountRequired: 500 }),
      )
      .expect(201);
  });

  it('strips markup from free-text notes', async () => {
    const farmer = await makeFarmer(ctx);
    const res = await call(ctx, farmer)
      .post(
        '/requests',
        coffeeRequestBody({
          siteNotes: '<script>alert(1)</script>Gate <b>2</b>',
          description: '<img src=x onerror=alert(1)>Pick ripe cherries',
        }),
      )
      .expect(201);
    expect(res.body.data.siteNotes).toBe('alert(1)Gate 2');
    expect(res.body.data.description).toBe('Pick ripe cherries');
  });
});

describe('request lifecycle', () => {
  it('moves through publish, pause, resume and cancel', async () => {
    const farmer = await makeFarmer(ctx);
    const created = await call(ctx, farmer).post('/requests', coffeeRequestBody()).expect(201);
    const id = created.body.data.id as string;
    const status = async (action: string) =>
      (await call(ctx, farmer).post(`/requests/${id}/${action}`)).body.data?.status;

    expect(await status('publish')).toBe('PUBLISHED');
    expect(await status('pause')).toBe('PAUSED');
    expect(await status('resume')).toBe('PUBLISHED');
    expect(await status('cancel')).toBe('CANCELLED');
  });

  it.each([
    ['publish', 'publish'],
    ['resume a published request', 'resume'],
    ['complete an unfilled request', 'complete'],
  ])('rejects an invalid transition: %s', async (_label, action) => {
    const farmer = await makeFarmer(ctx);
    const request = await makePublishedRequest(ctx, farmer);
    const res = await call(ctx, farmer).post(`/requests/${request.id}/${action}`).expect(409);
    expect(res.body.error.code).toBe('REQUEST_STATE_CHANGED');
  });

  it('cannot pause a draft or revive a cancelled request', async () => {
    const farmer = await makeFarmer(ctx);
    const draft = await call(ctx, farmer).post('/requests', coffeeRequestBody()).expect(201);
    await call(ctx, farmer).post(`/requests/${draft.body.data.id}/pause`).expect(409);
    await call(ctx, farmer).post(`/requests/${draft.body.data.id}/cancel`).expect(409);

    const request = await makePublishedRequest(ctx, farmer);
    await call(ctx, farmer).post(`/requests/${request.id}/cancel`).expect(200);
    await call(ctx, farmer).post(`/requests/${request.id}/publish`).expect(409);
    await call(ctx, farmer).post(`/requests/${request.id}/resume`).expect(409);
    await call(ctx, farmer).patch(`/requests/${request.id}`, { title: 'Too late' }).expect(409);
  });

  it('shows the owner an activity feed for the request and hides it from others', async () => {
    const farmer = await makeFarmer(ctx);
    const rival = await makeFarmer(ctx, 'Activity Rival');
    const request = await makePublishedRequest(ctx, farmer, { headcountRequired: 2 });
    const worker = await makeWorker(ctx, 'Activity Worker');
    await call(ctx, farmer)
      .post(`/requests/${request.id}/bookings`, {
        applicationId: await acceptedApplication(ctx, farmer, worker, request.id),
        idempotencyKey: newKey(),
      })
      .expect(201);

    const res = await call(ctx, farmer).get(`/requests/${request.id}/activity`).expect(200);
    const actions = res.body.data.map((event: { action: string }) => event.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'REQUEST_CREATED',
        'REQUEST_PUBLISHED',
        'APPLICATION_CREATED',
        'BOOKING_CONFIRMED',
      ]),
    );
    await call(ctx, rival).get(`/requests/${request.id}/activity`).expect(403);
    await call(ctx, worker).get(`/requests/${request.id}/activity`).expect(403);
  });

  it('keeps a published request valid when it is edited', async () => {
    const farmer = await makeFarmer(ctx);
    const request = await makePublishedRequest(ctx, farmer);
    const edited = await call(ctx, farmer)
      .patch(`/requests/${request.id}`, { title: 'Renamed', headcountRequired: 4 })
      .expect(200);
    expect(edited.body.data).toMatchObject({ title: 'Renamed', headcountRequired: 4 });
    const bad = await call(ctx, farmer)
      .patch(`/requests/${request.id}`, { endDate: '2026-12-01' })
      .expect(400);
    expect(paths(bad)).toContain('body.endTime');
  });

  it('blocks date, wage, location and headcount edits once a booking is confirmed', async () => {
    const farmer = await makeFarmer(ctx);
    const request = await makePublishedRequest(ctx, farmer, { headcountRequired: 3 });
    const worker = await makeWorker(ctx, 'Locking Worker');
    await call(ctx, farmer)
      .post(`/requests/${request.id}/bookings`, {
        applicationId: await acceptedApplication(ctx, farmer, worker, request.id),
        idempotencyKey: newKey(),
      })
      .expect(201);

    for (const patch of [
      { startDate: '2026-12-11' },
      { wage: { amount: 700, unit: 'PER_DAY' } },
      { headcountRequired: 5 },
      { location: { place: 'koppa' } },
    ]) {
      const res = await call(ctx, farmer).patch(`/requests/${request.id}`, patch).expect(409);
      expect(res.body.error).toMatchObject({
        code: 'REQUEST_STATE_CHANGED',
        details: { reason: 'CONFIRMED_BOOKINGS_EXIST' },
      });
    }
    // Unchanged values and free-text edits are fine.
    await call(ctx, farmer)
      .patch(`/requests/${request.id}`, { startDate: '2026-12-10' })
      .expect(200);
    await call(ctx, farmer)
      .patch(`/requests/${request.id}`, { siteNotes: 'New gate number' })
      .expect(200);
  });
});

describe('role, ownership and visibility guards', () => {
  it('requires authentication', async () => {
    await api(ctx).get('/api/v1/requests').expect(401);
    await api(ctx).post('/api/v1/requests').send(coffeeRequestBody()).expect(401);
  });

  it('does not let workers or coordinators create individual requests', async () => {
    const worker = await makeWorker(ctx, 'Role Worker');
    const coordinator = await makeCoordinator(ctx);
    await call(ctx, worker).post('/requests', coffeeRequestBody()).expect(403);
    await call(ctx, coordinator).post('/requests', coffeeRequestBody()).expect(403);
  });

  it("does not let a worker edit or change a farmer's request", async () => {
    const farmer = await makeFarmer(ctx);
    const request = await makePublishedRequest(ctx, farmer);
    const worker = await makeWorker(ctx, 'Editing Worker');
    for (const [method, path, body] of [
      ['patch', `/requests/${request.id}`, { title: 'Hacked' }],
      ['post', `/requests/${request.id}/cancel`, undefined],
      ['post', `/requests/${request.id}/pause`, undefined],
      ['post', `/requests/${request.id}/publish`, undefined],
    ] as const) {
      const res = await call(ctx, worker)[method](path, body);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    const stored = await call(ctx, farmer).get(`/requests/${request.id}`).expect(200);
    expect(stored.body.data).toMatchObject({
      title: 'Coffee picking at Mudigere',
      status: 'PUBLISHED',
    });
  });

  it("does not let another farmer change or see a farmer's request", async () => {
    const owner = await makeFarmer(ctx, 'Owner Farmer');
    const rival = await makeFarmer(ctx, 'Rival Farmer');
    const request = await makePublishedRequest(ctx, owner);
    const draft = await call(ctx, owner).post('/requests', coffeeRequestBody()).expect(201);

    await call(ctx, rival).patch(`/requests/${request.id}`, { title: 'Hijack' }).expect(403);
    await call(ctx, rival).post(`/requests/${request.id}/cancel`).expect(403);
    await call(ctx, rival).get(`/requests/${request.id}`).expect(404);
    await call(ctx, rival).get(`/requests/${draft.body.data.id}`).expect(404);
    await call(ctx, rival).get(`/requests/${request.id}/applications`).expect(403);
    const list = await call(ctx, rival).get('/requests').expect(200);
    expect(list.body.data.items).toHaveLength(0);
  });

  it('keeps drafts hidden from workers but shows published requests', async () => {
    const farmer = await makeFarmer(ctx);
    const worker = await makeWorker(ctx, 'Viewing Worker');
    const draft = await call(ctx, farmer).post('/requests', coffeeRequestBody()).expect(201);
    const published = await makePublishedRequest(ctx, farmer);
    await call(ctx, worker).get(`/requests/${draft.body.data.id}`).expect(404);
    const res = await call(ctx, worker).get(`/requests/${published.id}`).expect(200);
    expect(res.body.data).toMatchObject({
      status: 'PUBLISHED',
      siteNotes: expect.any(String),
      safetyNotes: expect.any(String),
      wage: { amount: 650, unit: 'PER_DAY' },
    });
  });

  it('only shows an owner their own requests', async () => {
    const a = await makeFarmer(ctx, 'List Farmer A');
    const b = await makeFarmer(ctx, 'List Farmer B');
    await makePublishedRequest(ctx, a, { title: 'A only' });
    await makePublishedRequest(ctx, b, { title: 'B only' });
    const list = await call(ctx, a).get('/requests').expect(200);
    expect(list.body.data.items.map((item: { title: string }) => item.title)).toEqual(['A only']);
  });

  it('validates path IDs', async () => {
    const farmer = await makeFarmer(ctx);
    const res = await call(ctx, farmer).get('/requests/not-an-id').expect(400);
    expect(res.body.error.details[0].path).toBe('params.id');
    await call(ctx, farmer).get('/requests/64b7f0f0f0f0f0f0f0f0f0f0').expect(404);
  });
});

describe('profile validation', () => {
  it('rejects an unknown place and an out-of-range radius on a worker profile', async () => {
    const worker = await register(ctx, 'WORKER', 'Profile Worker');
    const res = await call(ctx, worker)
      .put('/users/me/profile', {
        skills: [{ cropId: 'coffee', taskId: 'picking', proficiency: 'EXPERIENCED' }],
        homeArea: { place: 'atlantis' },
        searchRadiusKm: 500,
        languages: ['kn'],
        availability: [],
        wagePreference: null,
        transport: 'OWN',
      })
      .expect(400);
    expect(paths(res)).toEqual(
      expect.arrayContaining(['body.homeArea.place', 'body.searchRadiusKm']),
    );
  });

  it('is incomplete without a home area, then complete once one is set', async () => {
    const worker = await register(ctx, 'WORKER', 'Completion Worker');
    const body = {
      skills: [{ cropId: 'coffee', taskId: 'picking', proficiency: 'BEGINNER' }],
      languages: ['kn'],
      availability: [],
      wagePreference: null,
      transport: 'NONE',
    };
    const first = await call(ctx, worker)
      .put('/users/me/profile', { ...body, homeArea: null })
      .expect(200);
    expect(first.body.data).toMatchObject({ profileComplete: false, hasLocation: false });
    const second = await call(ctx, worker)
      .put('/users/me/profile', { ...body, homeArea: { place: 'koppa' } })
      .expect(200);
    expect(second.body.data).toMatchObject({ profileComplete: true, hasLocation: true });
  });

  it('enforces a worker-only profile shape per role', async () => {
    const farmer = await makeFarmer(ctx);
    const res = await call(ctx, farmer)
      .put('/users/me/profile', {
        skills: [],
        homeArea: null,
        languages: [],
        availability: [],
        transport: 'OWN',
        wagePreference: null,
      })
      .expect(400);
    expect(paths(res)).toContain('body.farmName');
  });
});
