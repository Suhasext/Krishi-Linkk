import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pointNorthOf } from './matching/geo';
import { GroupAssignment } from './models/booking';
import { WorkRequest } from './models/work-request';
import {
  MUDIGERE,
  acceptedApplication,
  call,
  coffeeRequestBody,
  makeCoordinator,
  makeFarmer,
  makePublishedRequest,
  makeWorker,
  newKey,
  register,
  resetData,
  startTestApp,
  type Account,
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

async function groupRequest(coordinator: Account, headcountRequired = 4, overrides = {}) {
  const created = await call(ctx, coordinator)
    .post(
      '/group-requests',
      coffeeRequestBody({
        title: 'Coffee sorting group',
        taskId: 'sorting',
        headcountRequired,
        ...overrides,
      }),
    )
    .expect(201);
  const id = created.body.data.id as string;
  await call(ctx, coordinator).post(`/requests/${id}/publish`).expect(200);
  await WorkRequest.updateOne(
    { _id: id },
    { 'location.lat': MUDIGERE.lat, 'location.lng': MUDIGERE.lng },
  );
  return id;
}

const sortingWorker = (name: string, extra = {}) =>
  makeWorker(ctx, name, {
    skills: [{ cropId: 'coffee', taskId: 'sorting', proficiency: 'EXPERIENCED' }],
    ...extra,
  });

const propose = (coordinator: Account, id: string, worker: Account) =>
  call(ctx, coordinator).post(`/group-requests/${id}/assignments`, { workerUserId: worker.id });

describe('group requests', () => {
  it('lets a coordinator create, publish and view a group request', async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 6);
    const res = await call(ctx, coordinator).get(`/group-requests/${id}`).expect(200);
    expect(res.body.data.request).toMatchObject({
      kind: 'GROUP',
      status: 'PUBLISHED',
      headcountRequired: 6,
    });
    expect(res.body.data.counts).toEqual({
      required: 6,
      proposed: 0,
      accepted: 0,
      confirmed: 0,
      conflict: 0,
    });
  });

  it('is limited to coordinators', async () => {
    const farmer = await makeFarmer(ctx);
    const worker = await makeWorker(ctx, 'Group Worker');
    await call(ctx, farmer).post('/group-requests', coffeeRequestBody()).expect(403);
    await call(ctx, worker).post('/group-requests', coffeeRequestBody()).expect(403);
  });

  it('requires adult confirmation and a complete coordinator profile to publish', async () => {
    const incomplete = await register(ctx, 'COORDINATOR', 'Bare Coordinator');
    const created = await call(ctx, incomplete)
      .post('/group-requests', coffeeRequestBody())
      .expect(201);
    const res = await call(ctx, incomplete)
      .post(`/requests/${created.body.data.id}/publish`)
      .expect(403);
    expect(res.body.error.details).toMatchObject({ reason: 'PROFILE_INCOMPLETE' });
  });

  it('walks proposed -> worker accepted -> confirmed and tracks counts', async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 4);
    const [a, b, c] = await Promise.all([
      sortingWorker('Group A'),
      sortingWorker('Group B'),
      sortingWorker('Group C'),
    ]);
    const proposals = await Promise.all(
      [a, b, c].map((worker) => propose(coordinator, id, worker)),
    );
    for (const proposal of proposals) expect(proposal.status).toBe(201);
    expect(proposals[0]?.body.data.status).toBe('PROPOSED');

    let summary = (await call(ctx, coordinator).get(`/group-requests/${id}`)).body.data;
    expect(summary.counts).toMatchObject({ required: 4, proposed: 3, accepted: 0, confirmed: 0 });

    // Workers respond. One declines.
    await call(ctx, a)
      .patch(`/group-assignments/${proposals[0]?.body.data.id}`, { action: 'ACCEPT' })
      .expect(200);
    await call(ctx, b)
      .patch(`/group-assignments/${proposals[1]?.body.data.id}`, { action: 'ACCEPT' })
      .expect(200);
    await call(ctx, c)
      .patch(`/group-assignments/${proposals[2]?.body.data.id}`, { action: 'DECLINE' })
      .expect(200);

    summary = (await call(ctx, coordinator).get(`/group-requests/${id}`)).body.data;
    expect(summary.counts).toMatchObject({ proposed: 0, accepted: 2, confirmed: 0 });
    expect(
      summary.assignments.find((x: { workerName: string }) => x.workerName === 'Group A').consentAt,
    ).not.toBeNull();

    const confirmed = await call(ctx, coordinator)
      .post(`/group-requests/${id}/confirm`, {})
      .expect(200);
    expect(confirmed.body.data.results.map((r: { outcome: string }) => r.outcome)).toEqual([
      'CONFIRMED',
      'CONFIRMED',
    ]);
    expect(confirmed.body.data.counts).toMatchObject({ accepted: 0, confirmed: 2 });
    expect(confirmed.body.data.request).toMatchObject({ filledCount: 2, status: 'PUBLISHED' });

    // The workers see their bookings, and confirming again is a safe no-op.
    expect((await call(ctx, a).get('/bookings')).body.data).toHaveLength(1);
    await call(ctx, coordinator).post(`/group-requests/${id}/confirm`, {}).expect(200);
    expect(await WorkRequest.findById(id)).toMatchObject({ filledCount: 2 });
  });

  it('does not let a coordinator bypass worker acceptance', async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 4);
    const worker = await sortingWorker('Silent Worker');
    const proposal = await propose(coordinator, id, worker).expect(201);

    // Confirming without the worker's acceptance confirms nobody.
    const confirm = await call(ctx, coordinator)
      .post(`/group-requests/${id}/confirm`, {})
      .expect(200);
    expect(confirm.body.data.results).toEqual([]);
    expect(await WorkRequest.findById(id)).toMatchObject({ filledCount: 0 });

    // The coordinator cannot answer on the worker's behalf.
    await call(ctx, coordinator)
      .patch(`/group-assignments/${proposal.body.data.id}`, { action: 'ACCEPT' })
      .expect(403);
    // Nor can another worker.
    const other = await sortingWorker('Other Worker');
    await call(ctx, other)
      .patch(`/group-assignments/${proposal.body.data.id}`, { action: 'ACCEPT' })
      .expect(403);
    // Direct booking attempts have no application to point at.
    await call(ctx, coordinator)
      .post(`/requests/${id}/bookings`, {
        applicationId: '64b7f0f0f0f0f0f0f0f0f0f0',
        idempotencyKey: newKey(),
      })
      .expect(404);
  });

  it('requires the worker safety acknowledgement before accepting a proposal', async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 4);
    const worker = await sortingWorker('Unbriefed Worker', { safetyAck: false });
    const proposal = await propose(coordinator, id, worker).expect(201);
    const res = await call(ctx, worker)
      .patch(`/group-assignments/${proposal.body.data.id}`, { action: 'ACCEPT' })
      .expect(403);
    expect(res.body.error.details).toMatchObject({ reason: 'SAFETY_ACK_REQUIRED' });
  });

  it('records a CONFLICT for a worker with an overlapping booking, and allows a replacement', async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 4);

    const busy = await sortingWorker('Busy Group Worker');
    const farmer = await makeFarmer(ctx);
    const clash = await makePublishedRequest(ctx, farmer, { headcountRequired: 1 });
    await call(ctx, farmer)
      .post(`/requests/${clash.id}/bookings`, {
        applicationId: await acceptedApplication(ctx, farmer, busy, clash.id),
        idempotencyKey: newKey(),
      })
      .expect(201);

    const conflict = await propose(coordinator, id, busy).expect(201);
    expect(conflict.body.data).toMatchObject({
      status: 'CONFLICT',
      conflictReason: 'SCHEDULE_CONFLICT',
    });
    const summary = (await call(ctx, coordinator).get(`/group-requests/${id}`)).body.data;
    expect(summary.counts.conflict).toBe(1);

    const replacement = await sortingWorker('Replacement Worker');
    const replaced = await call(ctx, coordinator)
      .patch(`/group-assignments/${conflict.body.data.id}`, {
        action: 'REPLACE',
        replacementWorkerUserId: replacement.id,
      })
      .expect(200);
    expect(replaced.body.data).toMatchObject({
      status: 'PROPOSED',
      workerName: 'Replacement Worker',
    });
    const old = await GroupAssignment.findById(conflict.body.data.id);
    expect(String(old?.replacedByUserId)).toBe(replacement.id);
  });

  it('refuses to propose a worker outside the search radius or a duplicate', async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 4);
    const far = await sortingWorker('Far Group Worker', { point: pointNorthOf(MUDIGERE, 40) });
    const res = await propose(coordinator, id, far).expect(403);
    expect(res.body.error.details).toMatchObject({
      reason: 'NOT_ELIGIBLE',
      detail: 'OUT_OF_RADIUS',
    });

    const near = await sortingWorker('Near Group Worker');
    await propose(coordinator, id, near).expect(201);
    const dup = await propose(coordinator, id, near).expect(409);
    expect(dup.body.error.code).toBe('DUPLICATE_BOOKING');
  });

  it('stops at capacity and reports the rest', async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 1);
    const workers = await Promise.all([sortingWorker('Cap A'), sortingWorker('Cap B')]);
    for (const worker of workers) {
      const proposal = await propose(coordinator, id, worker).expect(201);
      await call(ctx, worker)
        .patch(`/group-assignments/${proposal.body.data.id}`, { action: 'ACCEPT' })
        .expect(200);
    }
    const res = await call(ctx, coordinator).post(`/group-requests/${id}/confirm`, {}).expect(200);
    expect(res.body.data.results.map((r: { outcome: string }) => r.outcome)).toEqual([
      'CONFIRMED',
      'CAPACITY_FULL',
    ]);
    expect(res.body.data.request).toMatchObject({ filledCount: 1, status: 'FILLED' });
  });

  it("hides one coordinator's group from another and from farmers", async () => {
    const owner = await makeCoordinator(ctx, 'Owner Coordinator');
    const rival = await makeCoordinator(ctx, 'Rival Coordinator');
    const farmer = await makeFarmer(ctx);
    const id = await groupRequest(owner, 4);
    await call(ctx, rival).get(`/group-requests/${id}`).expect(404);
    await call(ctx, farmer).get(`/group-requests/${id}`).expect(404);
    const worker = await sortingWorker('Poached Worker');
    await call(ctx, rival)
      .post(`/group-requests/${id}/assignments`, { workerUserId: worker.id })
      .expect(403);
    await call(ctx, rival).post(`/group-requests/${id}/confirm`, {}).expect(403);
  });

  it("lists a worker's proposals", async () => {
    const coordinator = await makeCoordinator(ctx);
    const id = await groupRequest(coordinator, 4);
    const worker = await sortingWorker('Listed Worker');
    await propose(coordinator, id, worker).expect(201);
    const mine = await call(ctx, worker).get('/group-assignments/mine').expect(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0]).toMatchObject({
      status: 'PROPOSED',
      request: { title: 'Coffee sorting group' },
    });
  });
});
