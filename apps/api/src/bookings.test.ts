import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pointNorthOf } from './matching/geo';
import { Booking } from './models/booking';
import { AuditEvent, Notification } from './models/misc';
import { WorkRequest } from './models/work-request';
import {
  MUDIGERE,
  acceptedApplication,
  call,
  makeFarmer,
  makePublishedRequest,
  makeWorker,
  newKey,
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

async function setup(headcountRequired = 3, requestOverrides: Record<string, unknown> = {}) {
  const farmer = await makeFarmer(ctx);
  const request = await makePublishedRequest(ctx, farmer, {
    headcountRequired,
    ...requestOverrides,
  });
  return { farmer, request };
}

const confirm = (
  farmer: Parameters<typeof call>[1],
  requestId: string,
  applicationId: string,
  idempotencyKey = newKey(),
) => call(ctx, farmer).post(`/requests/${requestId}/bookings`, { applicationId, idempotencyKey });

describe('request to booking journey', () => {
  it('publishes, applies, accepts and confirms a booking', async () => {
    const { farmer, request } = await setup(3);
    expect(request.body.status).toBe('PUBLISHED');
    expect(request.body).toMatchObject({ filledCount: 0, openSlots: 3, headcountRequired: 3 });

    const worker = await makeWorker(ctx, 'Journey Worker');
    const applied = await call(ctx, worker).post(`/requests/${request.id}/applications`, {
      message: 'Ready',
    });
    expect(applied.status).toBe(201);
    expect(applied.body.data.status).toBe('PENDING');

    const listed = await call(ctx, farmer).get(`/requests/${request.id}/applications`).expect(200);
    expect(listed.body.data).toHaveLength(1);
    expect(listed.body.data[0]).toMatchObject({ status: 'PENDING', workerName: 'Journey Worker' });
    expect(listed.body.data[0].distanceKm).toBe(2);

    await call(ctx, farmer)
      .patch(`/applications/${applied.body.data.id}`, { action: 'ACCEPT' })
      .expect(200);

    const booked = await confirm(farmer, request.id, applied.body.data.id);
    expect(booked.status).toBe(201);
    expect(booked.body.data).toMatchObject({
      status: 'CONFIRMED',
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      startTime: '08:00',
      endTime: '16:00',
      workerName: 'Journey Worker',
      replayed: false,
    });

    const fresh = await call(ctx, farmer).get(`/requests/${request.id}`).expect(200);
    expect(fresh.body.data).toMatchObject({ filledCount: 1, openSlots: 2, status: 'PUBLISHED' });

    const mine = await call(ctx, worker).get('/bookings').expect(200);
    expect(mine.body.data).toHaveLength(1);

    const notifications = await Notification.find({ recipientUserId: worker.id });
    expect(notifications.map((n) => n.type)).toEqual(
      expect.arrayContaining(['APPLICATION_ACCEPTED', 'BOOKING_CONFIRMED']),
    );
    const ownerNotes = await Notification.find({ recipientUserId: farmer.id });
    expect(ownerNotes.map((n) => n.type)).toEqual(expect.arrayContaining(['APPLICATION_RECEIVED']));
  });

  it('writes audit events with a UTC timestamp and the actor', async () => {
    const { farmer, request } = await setup(2);
    const worker = await makeWorker(ctx, 'Audited Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    const booked = await confirm(farmer, request.id, applicationId).expect(201);

    const event = await AuditEvent.findOne({
      action: 'BOOKING_CONFIRMED',
      entityId: booked.body.data.id,
    });
    expect(String(event?.actorUserId)).toBe(farmer.id);
    expect(event?.createdAt).toBeInstanceOf(Date);
    expect(event?.after).toMatchObject({ filledCount: 1 });
  });
});

describe('capacity under concurrency', () => {
  it('lets exactly one of two concurrent confirmations take the last slot (repeated)', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { farmer, request } = await setup(1);
      const [a, b] = await Promise.all([
        makeWorker(ctx, `Race A ${round}`),
        makeWorker(ctx, `Race B ${round}`),
      ]);
      const [appA, appB] = await Promise.all([
        acceptedApplication(ctx, farmer, a, request.id),
        acceptedApplication(ctx, farmer, b, request.id),
      ]);

      const results = await Promise.all([
        confirm(farmer, request.id, appA),
        confirm(farmer, request.id, appB),
      ]);
      const statuses = results.map((res) => res.status).sort();
      expect(statuses).toEqual([201, 409]);
      const loser = results.find((res) => res.status === 409);
      expect(loser?.body.error).toMatchObject({
        code: 'CAPACITY_FULL',
        messageKey: 'error.capacityFull',
      });

      expect(await Booking.countDocuments({ requestId: request.id, status: 'CONFIRMED' })).toBe(1);
      const stored = await WorkRequest.findById(request.id);
      expect(stored).toMatchObject({ filledCount: 1, status: 'FILLED' });
    }
  });

  it('never exceeds headcount when many confirmations race', async () => {
    const { farmer, request } = await setup(2);
    const workers = await Promise.all([1, 2, 3, 4, 5].map((n) => makeWorker(ctx, `Crowd ${n}`)));
    const applications = await Promise.all(
      workers.map((worker) => acceptedApplication(ctx, farmer, worker, request.id)),
    );
    const results = await Promise.all(applications.map((id) => confirm(farmer, request.id, id)));
    expect(results.filter((res) => res.status === 201)).toHaveLength(2);
    expect(results.filter((res) => res.status === 409).map((r) => r.body.error.code)).toEqual([
      'CAPACITY_FULL',
      'CAPACITY_FULL',
      'CAPACITY_FULL',
    ]);
    expect(await WorkRequest.findById(request.id)).toMatchObject({
      filledCount: 2,
      status: 'FILLED',
    });
  });
});

describe('idempotency and duplicates', () => {
  it('returns the original booking when the same idempotency key is repeated', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Idem Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    const key = newKey();

    const first = await confirm(farmer, request.id, applicationId, key).expect(201);
    const second = await confirm(farmer, request.id, applicationId, key).expect(200);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(second.body.data.replayed).toBe(true);
    expect(await Booking.countDocuments({ requestId: request.id })).toBe(1);
    expect(await WorkRequest.findById(request.id)).toMatchObject({ filledCount: 1 });
  });

  it('handles concurrent repeats of one idempotency key without double counting', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Idem Race');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    const key = newKey();
    const results = await Promise.all(
      [1, 2, 3].map(() => confirm(farmer, request.id, applicationId, key)),
    );
    for (const res of results) expect([200, 201]).toContain(res.status);
    expect(new Set(results.map((res) => res.body.data.id)).size).toBe(1);
    expect(await Booking.countDocuments({ requestId: request.id })).toBe(1);
    expect(await WorkRequest.findById(request.id)).toMatchObject({ filledCount: 1 });
  });

  it('rejects a new key for a worker who is already booked with DUPLICATE_BOOKING', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Dup Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    await confirm(farmer, request.id, applicationId).expect(201);
    const again = await confirm(farmer, request.id, applicationId).expect(409);
    expect(again.body.error.code).toBe('DUPLICATE_BOOKING');
    expect(await WorkRequest.findById(request.id)).toMatchObject({ filledCount: 1 });
  });

  it('rejects a duplicate application', async () => {
    const { request } = await setup(3);
    const worker = await makeWorker(ctx, 'Twice Applicant');
    await call(ctx, worker).post(`/requests/${request.id}/applications`, {}).expect(201);
    const again = await call(ctx, worker)
      .post(`/requests/${request.id}/applications`, {})
      .expect(409);
    expect(again.body.error.code).toBe('DUPLICATE_BOOKING');
  });
});

describe('schedule overlap', () => {
  async function bookedWorker() {
    const { farmer, request } = await setup(3); // 2026-12-10 08:00 -> 2026-12-12 16:00
    const worker = await makeWorker(ctx, `Busy ${Math.random().toString(36).slice(2, 6)}`);
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    await confirm(farmer, request.id, applicationId).expect(201);
    return worker;
  }

  async function tryBooking(
    worker: Awaited<ReturnType<typeof makeWorker>>,
    schedule: Record<string, string>,
  ) {
    const other = await makeFarmer(ctx, 'Other Farmer');
    const request = await makePublishedRequest(ctx, other, { headcountRequired: 2, ...schedule });
    const applicationId = await acceptedApplication(ctx, other, worker, request.id);
    return { res: await confirm(other, request.id, applicationId), request, other };
  }

  it('rejects an overlapping confirmed booking with SCHEDULE_CONFLICT and does not consume capacity', async () => {
    const worker = await bookedWorker();
    const { res, request } = await tryBooking(worker, {
      startDate: '2026-12-12',
      endDate: '2026-12-12',
      startTime: '15:00',
      endTime: '18:00',
    });
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'SCHEDULE_CONFLICT',
      messageKey: 'error.scheduleConflict',
    });
    expect(await WorkRequest.findById(request.id)).toMatchObject({ filledCount: 0 });
  });

  it('allows an interval that starts exactly when the previous one ends', async () => {
    const worker = await bookedWorker();
    const { res } = await tryBooking(worker, {
      startDate: '2026-12-12',
      endDate: '2026-12-12',
      startTime: '16:00',
      endTime: '20:00',
    });
    expect(res.status).toBe(201);
  });

  it('allows an interval that ends exactly when the previous one starts', async () => {
    const worker = await bookedWorker();
    const { res } = await tryBooking(worker, {
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      startTime: '04:00',
      endTime: '08:00',
    });
    expect(res.status).toBe(201);
  });

  it('lets only one of two simultaneous bookings for the same worker succeed', async () => {
    const worker = await makeWorker(ctx, 'Double Booked');
    const schedule = {
      startDate: '2026-12-20',
      endDate: '2026-12-20',
      startTime: '08:00',
      endTime: '16:00',
    };
    const farmerA = await makeFarmer(ctx, 'Race Farmer A');
    const farmerB = await makeFarmer(ctx, 'Race Farmer B');
    const requestA = await makePublishedRequest(ctx, farmerA, schedule);
    const requestB = await makePublishedRequest(ctx, farmerB, { ...schedule, startTime: '10:00' });
    const [appA, appB] = await Promise.all([
      acceptedApplication(ctx, farmerA, worker, requestA.id),
      acceptedApplication(ctx, farmerB, worker, requestB.id),
    ]);
    const results = await Promise.all([
      confirm(farmerA, requestA.id, appA),
      confirm(farmerB, requestB.id, appB),
    ]);
    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(results.find((res) => res.status === 409)?.body.error.code).toBe('SCHEDULE_CONFLICT');
    expect(await Booking.countDocuments({ workerUserId: worker.id, status: 'CONFIRMED' })).toBe(1);
  });
});

describe('ownership, roles and state', () => {
  it("does not let a farmer confirm another owner's application", async () => {
    const { farmer, request } = await setup(3);
    const intruder = await makeFarmer(ctx, 'Intruder');
    const worker = await makeWorker(ctx, 'Owned Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);

    const res = await confirm(intruder, request.id, applicationId).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(await Booking.countDocuments({ requestId: request.id })).toBe(0);
  });

  it('does not let a worker confirm bookings or accept applications', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Pushy Worker');
    const other = await makeWorker(ctx, 'Other Worker');
    const applicationId = await acceptedApplication(ctx, farmer, other, request.id);
    await confirm(worker, request.id, applicationId).expect(403);

    const applied = await call(ctx, worker)
      .post(`/requests/${request.id}/applications`, {})
      .expect(201);
    await call(ctx, worker)
      .patch(`/applications/${applied.body.data.id}`, { action: 'ACCEPT' })
      .expect(403);
  });

  it('rejects confirmation of an application that is still pending', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Pending Worker');
    const applied = await call(ctx, worker)
      .post(`/requests/${request.id}/applications`, {})
      .expect(201);
    const res = await confirm(farmer, request.id, applied.body.data.id).expect(409);
    expect(res.body.error.code).toBe('REQUEST_STATE_CHANGED');
  });

  it('rejects confirmation after the request was paused', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Paused Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    await call(ctx, farmer).post(`/requests/${request.id}/pause`).expect(200);
    const res = await confirm(farmer, request.id, applicationId).expect(409);
    expect(res.body.error.code).toBe('REQUEST_STATE_CHANGED');
  });

  it('blocks confirmation for a suspended worker', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Suspended Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    const { setUserStatus } = await import('./test/helpers');
    await setUserStatus(worker.id, 'SUSPENDED');
    const res = await confirm(farmer, request.id, applicationId).expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('validates the booking body', async () => {
    const { farmer, request } = await setup(3);
    const res = await call(ctx, farmer)
      .post(`/requests/${request.id}/bookings`, { applicationId: 'nope', idempotencyKey: 'x' })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['body.applicationId', 'body.idempotencyKey']));
  });
});

describe('worker readiness gates', () => {
  it('requires the safety acknowledgement before applying', async () => {
    const { request } = await setup(3);
    const worker = await makeWorker(ctx, 'No Safety Ack', { safetyAck: false });
    const res = await call(ctx, worker)
      .post(`/requests/${request.id}/applications`, {})
      .expect(403);
    expect(res.body.error).toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'SAFETY_ACK_REQUIRED' },
    });

    await call(ctx, worker).post('/users/me/consents', { safetyAcknowledged: true }).expect(200);
    await call(ctx, worker).post(`/requests/${request.id}/applications`, {}).expect(201);
  });

  it('requires a complete profile before applying', async () => {
    const { request } = await setup(3);
    const worker = await makeWorker(ctx, 'Incomplete Profile', { complete: false });
    const res = await call(ctx, worker)
      .post(`/requests/${request.id}/applications`, {})
      .expect(403);
    expect(res.body.error.details).toMatchObject({ reason: 'PROFILE_INCOMPLETE' });
  });

  it('requires a home location for a complete profile', async () => {
    const { request } = await setup(3);
    const worker = await makeWorker(ctx, 'No Location', { point: null });
    const res = await call(ctx, worker)
      .post(`/requests/${request.id}/applications`, {})
      .expect(403);
    expect(res.body.error.details).toMatchObject({ reason: 'PROFILE_INCOMPLETE' });
  });
});

describe('cancellation', () => {
  it('releases capacity exactly once and reopens a filled request', async () => {
    const { farmer, request } = await setup(1);
    const worker = await makeWorker(ctx, 'Cancel Worker');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    const booked = await confirm(farmer, request.id, applicationId).expect(201);
    expect(await WorkRequest.findById(request.id)).toMatchObject({
      status: 'FILLED',
      filledCount: 1,
    });

    const cancelled = await call(ctx, farmer)
      .post(`/bookings/${booked.body.data.id}/cancel`, { reason: 'Rain' })
      .expect(200);
    expect(cancelled.body.data).toMatchObject({ status: 'CANCELLED', cancellationReason: 'Rain' });
    expect(await WorkRequest.findById(request.id)).toMatchObject({
      status: 'PUBLISHED',
      filledCount: 0,
    });

    const repeat = await call(ctx, farmer)
      .post(`/bookings/${booked.body.data.id}/cancel`, {})
      .expect(409);
    expect(repeat.body.error.code).toBe('REQUEST_STATE_CHANGED');
    expect(await WorkRequest.findById(request.id)).toMatchObject({ filledCount: 0 });

    const event = await AuditEvent.findOne({
      action: 'BOOKING_CANCELLED',
      entityId: booked.body.data.id,
    });
    expect(event?.after).toMatchObject({ status: 'CANCELLED' });
  });

  it('releases capacity only once when cancellations race', async () => {
    const { farmer, request } = await setup(2);
    const [a, b] = await Promise.all([makeWorker(ctx, 'Keeper'), makeWorker(ctx, 'Leaver')]);
    const keepApp = await acceptedApplication(ctx, farmer, a, request.id);
    const leaveApp = await acceptedApplication(ctx, farmer, b, request.id);
    await confirm(farmer, request.id, keepApp).expect(201);
    const leaving = await confirm(farmer, request.id, leaveApp).expect(201);

    const results = await Promise.all([
      call(ctx, farmer).post(`/bookings/${leaving.body.data.id}/cancel`, {}),
      call(ctx, b).post(`/bookings/${leaving.body.data.id}/cancel`, {}),
      call(ctx, farmer).post(`/bookings/${leaving.body.data.id}/cancel`, {}),
    ]);
    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
    expect(await WorkRequest.findById(request.id)).toMatchObject({ filledCount: 1 });
  });

  it('lets another worker take a released slot', async () => {
    const { farmer, request } = await setup(1);
    const first = await makeWorker(ctx, 'First Worker');
    const second = await makeWorker(ctx, 'Second Worker');
    const firstApp = await acceptedApplication(ctx, farmer, first, request.id);
    const secondApp = await acceptedApplication(ctx, farmer, second, request.id);
    const booked = await confirm(farmer, request.id, firstApp).expect(201);
    const full = await confirm(farmer, request.id, secondApp).expect(409);
    expect(full.body.error.code).toBe('CAPACITY_FULL');

    await call(ctx, first).post(`/bookings/${booked.body.data.id}/cancel`, {}).expect(200);
    await confirm(farmer, request.id, secondApp).expect(201);
  });

  it('only participants can cancel a booking', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Booked Worker');
    const bystander = await makeWorker(ctx, 'Bystander');
    const stranger = await makeFarmer(ctx, 'Stranger');
    const applicationId = await acceptedApplication(ctx, farmer, worker, request.id);
    const booked = await confirm(farmer, request.id, applicationId).expect(201);
    await call(ctx, bystander).post(`/bookings/${booked.body.data.id}/cancel`, {}).expect(403);
    await call(ctx, stranger).post(`/bookings/${booked.body.data.id}/cancel`, {}).expect(403);
    await call(ctx, bystander).get(`/bookings/${booked.body.data.id}`).expect(404);
    await call(ctx, worker).post(`/bookings/${booked.body.data.id}/cancel`, {}).expect(200);
  });

  it('cancelling a request cancels every confirmed booking once and rejects pending applications', async () => {
    const { farmer, request } = await setup(3);
    const [a, b, pending] = await Promise.all([
      makeWorker(ctx, 'Cascade A'),
      makeWorker(ctx, 'Cascade B'),
      makeWorker(ctx, 'Cascade Pending'),
    ]);
    await confirm(farmer, request.id, await acceptedApplication(ctx, farmer, a, request.id)).expect(
      201,
    );
    await confirm(farmer, request.id, await acceptedApplication(ctx, farmer, b, request.id)).expect(
      201,
    );
    const pendingApp = await call(ctx, pending)
      .post(`/requests/${request.id}/applications`, {})
      .expect(201);

    const cancelled = await call(ctx, farmer).post(`/requests/${request.id}/cancel`).expect(200);
    expect(cancelled.body.data).toMatchObject({ status: 'CANCELLED', filledCount: 0 });
    expect(await Booking.countDocuments({ requestId: request.id, status: 'CANCELLED' })).toBe(2);
    const stored = await call(ctx, pending).get('/applications/mine').expect(200);
    expect(
      stored.body.data.find((x: { id: string }) => x.id === pendingApp.body.data.id).status,
    ).toBe('REJECTED');

    const notes = await Notification.find({
      recipientUserId: a.id,
      messageKey: 'notify.requestCancelled',
    });
    expect(notes).toHaveLength(1);
    await call(ctx, farmer).post(`/requests/${request.id}/cancel`).expect(409);
  });

  it('completes a filled request and its bookings', async () => {
    const { farmer, request } = await setup(1);
    const worker = await makeWorker(ctx, 'Complete Worker');
    await confirm(
      farmer,
      request.id,
      await acceptedApplication(ctx, farmer, worker, request.id),
    ).expect(201);
    await call(ctx, farmer).post(`/requests/${request.id}/complete`).expect(200);
    expect(await Booking.countDocuments({ requestId: request.id, status: 'COMPLETED' })).toBe(1);
    await call(ctx, farmer).post(`/requests/${request.id}/complete`).expect(409);
  });

  it('refuses to complete a request that is not filled', async () => {
    const { farmer, request } = await setup(3);
    const res = await call(ctx, farmer).post(`/requests/${request.id}/complete`).expect(409);
    expect(res.body.error.code).toBe('REQUEST_STATE_CHANGED');
  });
});

describe('invitations', () => {
  it('lets an owner invite an eligible worker, who accepts, then the owner confirms', async () => {
    const { farmer, request } = await setup(3);
    const worker = await makeWorker(ctx, 'Invited Worker');
    const invited = await call(ctx, farmer)
      .post(`/requests/${request.id}/invitations`, { workerUserId: worker.id })
      .expect(201);
    expect(invited.body.data).toMatchObject({ source: 'OWNER_INVITED', status: 'PENDING' });

    // The owner cannot accept on the worker's behalf.
    await call(ctx, farmer)
      .patch(`/applications/${invited.body.data.id}`, { action: 'ACCEPT' })
      .expect(403);
    await call(ctx, worker)
      .patch(`/applications/${invited.body.data.id}`, { action: 'ACCEPT' })
      .expect(200);
    await confirm(farmer, request.id, invited.body.data.id).expect(201);
  });

  it('refuses to invite a worker outside the search radius', async () => {
    const { farmer, request } = await setup(3);
    const far = await makeWorker(ctx, 'Far Worker', { point: pointNorthOf(MUDIGERE, 40) });
    const res = await call(ctx, farmer)
      .post(`/requests/${request.id}/invitations`, { workerUserId: far.id })
      .expect(403);
    expect(res.body.error.details).toMatchObject({
      reason: 'NOT_ELIGIBLE',
      detail: 'OUT_OF_RADIUS',
    });
  });

  it('lets a worker withdraw a pending application, once', async () => {
    const { request } = await setup(3);
    const worker = await makeWorker(ctx, 'Withdrawing Worker');
    const applied = await call(ctx, worker)
      .post(`/requests/${request.id}/applications`, {})
      .expect(201);
    await call(ctx, worker)
      .patch(`/applications/${applied.body.data.id}`, { action: 'WITHDRAW' })
      .expect(200);
    const again = await call(ctx, worker)
      .patch(`/applications/${applied.body.data.id}`, { action: 'WITHDRAW' })
      .expect(409);
    expect(again.body.error.code).toBe('REQUEST_STATE_CHANGED');
  });
});

describe('audit log is append-only', () => {
  it('rejects updates and deletes of audit events', async () => {
    const event = await AuditEvent.findOne();
    expect(event).not.toBeNull();
    await expect(AuditEvent.updateOne({ _id: event?._id }, { action: 'TAMPERED' })).rejects.toThrow(
      /append-only/,
    );
    await expect(AuditEvent.deleteMany({})).rejects.toThrow(/append-only/);
    if (event) {
      event.action = 'TAMPERED';
      await expect(event.save()).rejects.toThrow(/append-only/);
    }
  });
});
