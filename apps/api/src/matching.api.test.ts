import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pointNorthOf } from './matching/geo';
import { WorkRequest } from './models/work-request';
import {
  MUDIGERE,
  acceptedApplication,
  call,
  containsCoordinates,
  makeFarmer,
  makePublishedRequest,
  makeWorker,
  newKey,
  resetData,
  startTestApp,
  type TestContext,
} from './test/helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
});
beforeEach(async () => {
  await resetData();
});
afterAll(async () => {
  await ctx.stop();
});

const names = (res: { body: { data: { items: { name: string }[] } } }) =>
  res.body.data.items.map((item) => item.name).sort();

async function farmerWithRequest(overrides: Record<string, unknown> = {}) {
  const farmer = await makeFarmer(ctx, 'Radius Farmer');
  const request = await makePublishedRequest(ctx, farmer, { headcountRequired: 5, ...overrides });
  return { farmer, request };
}

describe('owner-side matches use a hard 15 km radius by default', () => {
  it('includes workers at 14.9 km and 15.0 km and excludes one at 15.1 km', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'At 14.9', { point: pointNorthOf(MUDIGERE, 14.9) });
    await makeWorker(ctx, 'At 15.0', { point: pointNorthOf(MUDIGERE, 15.0) });
    await makeWorker(ctx, 'At 15.1', { point: pointNorthOf(MUDIGERE, 15.1) });

    const res = await call(ctx, farmer).get(`/requests/${request.id}/matches`).expect(200);
    expect(names(res)).toEqual(['At 14.9', 'At 15.0']);
    expect(res.body.data.radiusKm).toBe(15);
  });

  it('returns only a rounded distance and never any coordinates', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'Rounded Worker', { point: pointNorthOf(MUDIGERE, 7.6) });
    const res = await call(ctx, farmer).get(`/requests/${request.id}/matches`).expect(200);
    const item = res.body.data.items[0];
    expect(item.distanceKm).toBe(8);
    expect(Number.isInteger(item.distanceKm)).toBe(true);
    expect(containsCoordinates(res.body)).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/homeArea|13\.1|75\.6/);
  });

  it('explains each score factor and keeps the total within 0 to 100', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'Explained Worker', { point: pointNorthOf(MUDIGERE, 2) });
    const res = await call(ctx, farmer).get(`/requests/${request.id}/matches`).expect(200);
    const item = res.body.data.items[0];
    expect(item.score).toBe(100);
    expect(item.factors.map((factor: { factor: string }) => factor.factor)).toEqual([
      'skill',
      'distance',
      'availability',
      'wage',
      'language',
      'completeness',
    ]);
    for (const factor of item.factors) {
      expect(factor.detailKey).toMatch(/^match\./);
      expect(factor.points).toBeLessThanOrEqual(factor.max);
    }
    expect(item.factors[1].params).toEqual({ km: 2, radius: 15 });
  });

  it('sorts by score, then by distance', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'Far But Skilled', { point: pointNorthOf(MUDIGERE, 12) });
    await makeWorker(ctx, 'Near And Skilled', { point: pointNorthOf(MUDIGERE, 3) });
    await makeWorker(ctx, 'Beginner Nearby', {
      point: pointNorthOf(MUDIGERE, 1),
      skills: [{ cropId: 'coffee', taskId: 'picking', proficiency: 'BEGINNER' }],
    });
    const res = await call(ctx, farmer).get(`/requests/${request.id}/matches`).expect(200);
    expect(res.body.data.items.map((item: { name: string }) => item.name)).toEqual([
      'Near And Skilled',
      'Far But Skilled',
      'Beginner Nearby',
    ]);
  });

  it('excludes workers who lack the skill, availability, coordinates or a free schedule', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'Included');
    await makeWorker(ctx, 'Wrong Skill', {
      skills: [{ cropId: 'paddy', taskId: 'weeding', proficiency: 'EXPERIENCED' }],
    });
    await makeWorker(ctx, 'Not Available', {
      availability: [
        { startDate: '2026-11-01', endDate: '2026-11-30', startTime: '06:00', endTime: '18:00' },
      ],
    });
    await makeWorker(ctx, 'No Location', { point: null });
    await makeWorker(ctx, 'Incomplete', { complete: false });

    const busy = await makeWorker(ctx, 'Busy Worker');
    const otherFarmer = await makeFarmer(ctx, 'Other Radius Farmer');
    const otherRequest = await makePublishedRequest(ctx, otherFarmer, { headcountRequired: 2 });
    await call(ctx, otherFarmer)
      .post(`/requests/${otherRequest.id}/bookings`, {
        applicationId: await acceptedApplication(ctx, otherFarmer, busy, otherRequest.id),
        idempotencyKey: newKey(),
      })
      .expect(201);

    const res = await call(ctx, farmer).get(`/requests/${request.id}/matches`).expect(200);
    expect(names(res)).toEqual(['Included']);
  });

  it('hides a worker once they are booked on this request', async () => {
    const { farmer, request } = await farmerWithRequest();
    const worker = await makeWorker(ctx, 'Soon Booked');
    expect(names(await call(ctx, farmer).get(`/requests/${request.id}/matches`))).toEqual([
      'Soon Booked',
    ]);
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    await call(ctx, farmer)
      .post(`/requests/${request.id}/bookings`, { applicationId, idempotencyKey: newKey() })
      .expect(201);
    expect(names(await call(ctx, farmer).get(`/requests/${request.id}/matches`))).toEqual([]);
  });

  it('only the request owner can see matches', async () => {
    const { request } = await farmerWithRequest();
    const other = await makeFarmer(ctx, 'Snooping Farmer');
    const worker = await makeWorker(ctx, 'Snooping Worker');
    await call(ctx, other).get(`/requests/${request.id}/matches`).expect(403);
    await call(ctx, worker).get(`/requests/${request.id}/matches`).expect(403);
  });
});

describe('radius settings and overrides', () => {
  it('widening the saved radius to 25 km includes a worker at 20 km', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'Twenty Km', { point: pointNorthOf(MUDIGERE, 20), radiusKm: 25 });
    expect(names(await call(ctx, farmer).get(`/requests/${request.id}/matches`))).toEqual([]);

    const saved = await call(ctx, farmer)
      .put('/users/me/settings', { searchRadiusKm: 25 })
      .expect(200);
    expect(saved.body.data.searchRadiusKm).toBe(25);
    const res = await call(ctx, farmer).get(`/requests/${request.id}/matches`).expect(200);
    expect(names(res)).toEqual(['Twenty Km']);
    expect(res.body.data.radiusKm).toBe(25);
  });

  it('a per-request override includes the worker without changing the saved default', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'Twenty Km Override', {
      point: pointNorthOf(MUDIGERE, 20),
      radiusKm: 25,
    });
    await call(ctx, farmer).patch(`/requests/${request.id}`, { searchRadiusKm: 25 }).expect(200);

    expect(names(await call(ctx, farmer).get(`/requests/${request.id}/matches`))).toEqual([
      'Twenty Km Override',
    ]);
    const settings = await call(ctx, farmer).get('/users/me/settings').expect(200);
    expect(settings.body.data.searchRadiusKm).toBe(15);
  });

  it('a per-search override applies to that search only', async () => {
    const { farmer, request } = await farmerWithRequest();
    await makeWorker(ctx, 'Twenty Km Search', { point: pointNorthOf(MUDIGERE, 20), radiusKm: 25 });
    const wide = await call(ctx, farmer)
      .get(`/requests/${request.id}/matches?maxDistanceKm=25`)
      .expect(200);
    expect(names(wide)).toEqual(['Twenty Km Search']);
    expect(wide.body.data.radiusKm).toBe(25);

    expect(names(await call(ctx, farmer).get(`/requests/${request.id}/matches`))).toEqual([]);
    expect((await call(ctx, farmer).get('/users/me/settings')).body.data.searchRadiusKm).toBe(15);
    const stored = await call(ctx, farmer).get(`/requests/${request.id}`).expect(200);
    expect(stored.body.data.searchRadiusKm).toBeNull();
  });

  it('is mutual: a worker with a 15 km radius is excluded even when the owner searches 25 km', async () => {
    const { farmer, request } = await farmerWithRequest({ searchRadiusKm: 25 });
    await makeWorker(ctx, 'Short Radius', { point: pointNorthOf(MUDIGERE, 20), radiusKm: 15 });
    await makeWorker(ctx, 'Long Radius', { point: pointNorthOf(MUDIGERE, 20), radiusKm: 25 });
    const res = await call(ctx, farmer).get(`/requests/${request.id}/matches`).expect(200);
    expect(names(res)).toEqual(['Long Radius']);
  });

  it.each([
    ['0', 0],
    ['101', 101],
    ['-5', -5],
    ['text', 'abc'],
    ['null', null],
    ['empty', ''],
  ])('rejects a saved radius of %s with a field error', async (_label, value) => {
    const farmer = await makeFarmer(ctx, 'Settings Farmer');
    const res = await call(ctx, farmer)
      .put('/users/me/settings', { searchRadiusKm: value })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0]).toMatchObject({ path: 'body.searchRadiusKm' });
    expect(res.body.error.details[0].messageKey).toMatch(/^validation\./);
  });

  it.each(['0', '101', 'abc', ''])('rejects maxDistanceKm=%s on matches', async (value) => {
    const { farmer, request } = await farmerWithRequest();
    const res = await call(ctx, farmer)
      .get(`/requests/${request.id}/matches?maxDistanceKm=${value}`)
      .expect(400);
    expect(res.body.error.details[0].path).toBe('query.maxDistanceKm');
  });

  it('accepts the boundary values 1 and 100 and the presets', async () => {
    const farmer = await makeFarmer(ctx, 'Preset Farmer');
    for (const km of [1, 5, 10, 15, 25, 50, 100]) {
      const res = await call(ctx, farmer)
        .put('/users/me/settings', { searchRadiusKm: km })
        .expect(200);
      expect(res.body.data.searchRadiusKm).toBe(km);
    }
  });

  it('rejects a per-request radius outside the range', async () => {
    const { farmer, request } = await farmerWithRequest();
    const res = await call(ctx, farmer)
      .patch(`/requests/${request.id}`, { searchRadiusKm: 101 })
      .expect(400);
    expect(res.body.error.details[0].path).toBe('body.searchRadiusKm');
  });

  it('respects a lower configured maximum', async () => {
    const { appWithConfig } = await import('./test/helpers');
    const small = appWithConfig(ctx, {
      MAX_SEARCH_RADIUS_KM: '30',
      DEFAULT_SEARCH_RADIUS_KM: '10',
    });
    const farmer = await makeFarmer(small, 'Small Max Farmer');
    await call(small, farmer).put('/users/me/settings', { searchRadiusKm: 30 }).expect(200);
    await call(small, farmer).put('/users/me/settings', { searchRadiusKm: 31 }).expect(400);
    const settings = await call(small, farmer).get('/users/me/settings').expect(200);
    expect(settings.body.data).toMatchObject({ maxSearchRadiusKm: 30, defaultSearchRadiusKm: 10 });
  });
});

describe('worker-side Find Work', () => {
  async function requestAt(km: number, title: string) {
    const farmer = await makeFarmer(ctx, `Find Work Farmer ${title}`);
    const request = await makePublishedRequest(ctx, farmer, { title });
    const point = pointNorthOf(MUDIGERE, km);
    await WorkRequest.updateOne(
      { _id: request.id },
      { 'location.lat': point.lat, 'location.lng': point.lng },
    );
    return request;
  }

  const titles = (res: { body: { data: { items: { title: string }[] } } }) =>
    res.body.data.items.map((item) => item.title).sort();

  it('lists only requests within the worker radius and raising it reveals farther ones', async () => {
    const worker = await makeWorker(ctx, 'Seeker', { point: MUDIGERE });
    await requestAt(10, 'FW ten km');
    await requestAt(16, 'FW sixteen km');
    await requestAt(22, 'FW twenty-two km');

    const base = await call(ctx, worker).get('/requests').expect(200);
    expect(titles(base).filter((t) => t.startsWith('FW'))).toEqual(['FW ten km']);
    expect(base.body.data.radiusKm).toBe(15);

    // A per-search override does not change the saved radius.
    const wide = await call(ctx, worker).get('/requests?maxDistanceKm=25').expect(200);
    expect(titles(wide).filter((t) => t.startsWith('FW'))).toEqual([
      'FW sixteen km',
      'FW ten km',
      'FW twenty-two km',
    ]);
    expect((await call(ctx, worker).get('/users/me/settings')).body.data.searchRadiusKm).toBe(15);

    await call(ctx, worker).put('/users/me/settings', { searchRadiusKm: 20 }).expect(200);
    const saved = await call(ctx, worker).get('/requests').expect(200);
    expect(titles(saved).filter((t) => t.startsWith('FW'))).toEqual(['FW sixteen km', 'FW ten km']);
  });

  it('includes a request exactly at the radius and shows a rounded distance only', async () => {
    const worker = await makeWorker(ctx, 'Edge Seeker', { point: MUDIGERE });
    await requestAt(15, 'FW exactly fifteen');
    await requestAt(15.1, 'FW just outside');
    const res = await call(ctx, worker).get('/requests').expect(200);
    const found = res.body.data.items.filter((item: { title: string }) =>
      item.title.startsWith('FW'),
    );
    expect(found.map((item: { title: string }) => item.title)).toEqual(['FW exactly fifteen']);
    expect(found[0].distanceKm).toBe(15);
    expect(containsCoordinates(res.body)).toBe(false);
  });

  it('excludes requests without coordinates and prompts a worker without a location', async () => {
    const worker = await makeWorker(ctx, 'Located Seeker', { point: MUDIGERE });
    const noCoords = await requestAt(1, 'FW no coordinates');
    await WorkRequest.updateOne(
      { _id: noCoords.id },
      { $unset: { 'location.lat': '', 'location.lng': '' } },
    );
    const res = await call(ctx, worker).get('/requests').expect(200);
    expect(titles(res)).not.toContain('FW no coordinates');

    const homeless = await makeWorker(ctx, 'Homeless Seeker', { point: null });
    const prompt = await call(ctx, homeless).get('/requests').expect(200);
    expect(prompt.body.data).toMatchObject({ items: [], needsLocation: true });
  });

  it('applies crop, task, wage and group-size filters', async () => {
    const worker = await makeWorker(ctx, 'Filtering Seeker', { point: MUDIGERE });
    const farmer = await makeFarmer(ctx, 'Filter Farmer');
    await makePublishedRequest(ctx, farmer, { title: 'FILTER coffee picking' });
    await makePublishedRequest(ctx, farmer, {
      title: 'FILTER paddy weeding',
      cropId: 'paddy',
      taskId: 'weeding',
      wage: { amount: 900, unit: 'PER_DAY' },
      headcountRequired: 20,
    });
    const find = async (query: string) =>
      titles(await call(ctx, worker).get(`/requests?${query}`).expect(200)).filter((t) =>
        t.startsWith('FILTER'),
      );

    expect(await find('cropId=paddy')).toEqual(['FILTER paddy weeding']);
    expect(await find('taskId=picking')).toEqual(['FILTER coffee picking']);
    expect(await find('minWage=800&wageUnit=PER_DAY')).toEqual(['FILTER paddy weeding']);
    expect(await find('minHeadcount=10')).toEqual(['FILTER paddy weeding']);
    expect(await find('from=2026-12-11&to=2026-12-11')).toHaveLength(2);
    expect(await find('from=2027-01-01')).toEqual([]);
  });

  it('does not list paused, cancelled, draft or filled requests', async () => {
    const worker = await makeWorker(ctx, 'Status Seeker', { point: MUDIGERE });
    const farmer = await makeFarmer(ctx, 'Status Farmer');
    const paused = await makePublishedRequest(ctx, farmer, { title: 'STATUS paused' });
    const cancelled = await makePublishedRequest(ctx, farmer, { title: 'STATUS cancelled' });
    await makePublishedRequest(ctx, farmer, { title: 'STATUS open' });
    await call(ctx, farmer).post('/requests', { title: 'STATUS draft' }).expect(201);
    await call(ctx, farmer).post(`/requests/${paused.id}/pause`).expect(200);
    await call(ctx, farmer).post(`/requests/${cancelled.id}/cancel`).expect(200);
    const res = await call(ctx, worker).get('/requests').expect(200);
    expect(titles(res).filter((t) => t.startsWith('STATUS'))).toEqual(['STATUS open']);
  });
});

describe('privacy of worker home coordinates', () => {
  it('never appears in profile, application, booking or request responses', async () => {
    const farmer = await makeFarmer(ctx, 'Privacy Farmer');
    const request = await makePublishedRequest(ctx, farmer, { headcountRequired: 3 });
    const worker = await makeWorker(ctx, 'Privacy Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    const booked = await call(ctx, farmer)
      .post(`/requests/${request.id}/bookings`, { applicationId, idempotencyKey: newKey() })
      .expect(201);

    const responses = [
      await call(ctx, worker).get('/users/me/profile'),
      await call(ctx, worker).get('/auth/me'),
      await call(ctx, worker).get('/applications/mine'),
      await call(ctx, worker).get('/bookings'),
      await call(ctx, worker).get(`/requests/${request.id}`),
      await call(ctx, farmer).get(`/requests/${request.id}/applications`),
      await call(ctx, farmer).get(`/bookings/${booked.body.data.id}`),
      await call(ctx, farmer).get('/bookings'),
      await call(ctx, farmer).get('/requests'),
    ];
    for (const res of responses) {
      expect(res.status).toBe(200);
      expect(containsCoordinates(res.body)).toBe(false);
      expect(JSON.stringify(res.body)).not.toContain('homeArea":{"lat');
    }
    const profile = await call(ctx, worker).get('/users/me/profile');
    expect(profile.body.data.homeArea).toEqual({
      district: 'chikkamagaluru',
      place: 'mudigere',
      village: null,
    });
  });
});
