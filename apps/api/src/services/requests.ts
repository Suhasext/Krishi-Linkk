import mongoose from 'mongoose';
import {
  REQUEST_TRANSITIONS,
  canTransition,
  createSearchRadiusSchema,
  toWorkInterval,
  workRequestSchema,
  type RequestKind,
  type RequestStatus,
  type WorkRequestUpdateInput,
} from '@krishilink/shared';
import type { AppConfig } from '../config';
import { AppError } from '../http/envelope';
import { Application, Booking } from '../models/booking';
import type { UserDoc } from '../models/user';
import { WorkRequest } from '../models/work-request';
import { notify, recordAudit } from './audit';
import { resolvePlace } from './location';
import { cancelBookingInTransaction, type BookingDocument } from './bookings';
import { assertCoordinatorReady } from './gates';
import type { RequestDocument } from './access';
import type { Types } from 'mongoose';

type Actor = Pick<UserDoc, 'role' | 'name' | 'isAdultConfirmed'> & { _id: Types.ObjectId };

const COPIED_FIELDS = [
  'cropId',
  'taskId',
  'title',
  'description',
  'startDate',
  'endDate',
  'startTime',
  'endTime',
  'headcountRequired',
  'siteNotes',
  'safetyNotes',
] as const;

/** Changing these after a booking is confirmed needs a cancellation or re-confirmation. */
const LOCKED_SCALARS = [
  'cropId',
  'taskId',
  'startDate',
  'endDate',
  'startTime',
  'endTime',
  'headcountRequired',
] as const;

function lockedFieldsChanged(request: RequestDocument, input: WorkRequestUpdateInput): string[] {
  const changed: string[] = LOCKED_SCALARS.filter(
    (key) => input[key] !== undefined && input[key] !== request[key],
  );
  if (input.location && input.location.place !== request.location?.taluk) changed.push('location');
  if (
    input.wage &&
    (input.wage.amount !== request.wage?.amount || input.wage.unit !== request.wage?.unit)
  ) {
    changed.push('wage');
  }
  return changed;
}

export function assertRadiusAllowed(value: number | null | undefined, config: AppConfig): void {
  if (value === null || value === undefined) return;
  if (!createSearchRadiusSchema(config.maxSearchRadiusKm).safeParse(value).success) {
    throw new AppError('VALIDATION_ERROR', [
      { path: 'body.searchRadiusKm', messageKey: 'validation.radius.range', code: 'out_of_range' },
    ]);
  }
}

export function toDocFields(input: WorkRequestUpdateInput): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const key of COPIED_FIELDS) {
    if (input[key] !== undefined) fields[key] = input[key];
  }
  if (input.location) fields.location = resolvePlace(input.location, 'body.location.place');
  if (input.wage) {
    fields.wage = { amount: input.wage.amount, currency: 'INR', unit: input.wage.unit };
  }
  return fields;
}

/** Rebuilds the API input shape from a stored request so it can be validated in full. */
export function requestToInput(request: RequestDocument): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const key of COPIED_FIELDS) {
    if (request[key] !== undefined && request[key] !== null) input[key] = request[key];
  }
  if (request.location?.taluk) {
    input.location = { place: request.location.taluk, village: request.location.village };
  }
  if (request.wage?.amount) {
    input.wage = { amount: request.wage.amount, currency: 'INR', unit: request.wage.unit };
  }
  if (request.searchRadiusKm) input.searchRadiusKm = request.searchRadiusKm;
  return input;
}

export function syncInterval(request: RequestDocument): void {
  const { startDate, endDate, startTime, endTime } = request;
  if (startDate && endDate && startTime && endTime) {
    request.interval = toWorkInterval({ startDate, endDate, startTime, endTime });
  } else {
    request.interval = undefined;
  }
}

export async function createRequest(
  actor: Actor,
  input: WorkRequestUpdateInput & { title: string },
  kind: RequestKind,
  config: AppConfig,
  httpRequestId: string,
): Promise<RequestDocument> {
  assertRadiusAllowed(input.searchRadiusKm, config);
  const request = new WorkRequest({
    ownerUserId: actor._id,
    coordinatorUserId: kind === 'GROUP' ? actor._id : undefined,
    kind,
    status: 'DRAFT',
    timezone: config.timezone,
    ...toDocFields(input),
    searchRadiusKm: input.searchRadiusKm ?? undefined,
  });
  syncInterval(request);
  await request.save();
  await recordAudit({
    actorUserId: actor._id,
    action: 'REQUEST_CREATED',
    entityType: 'WorkRequest',
    entityId: request._id,
    httpRequestId,
    after: { status: 'DRAFT', kind },
  });
  return request;
}

export async function patchRequest(
  request: RequestDocument,
  input: WorkRequestUpdateInput,
  actor: Actor,
  config: AppConfig,
  httpRequestId: string,
): Promise<RequestDocument> {
  if (!['DRAFT', 'PUBLISHED', 'PAUSED'].includes(request.status)) {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
  }
  assertRadiusAllowed(input.searchRadiusKm, config);

  const fields = toDocFields(input);
  if (request.filledCount > 0) {
    const touched = lockedFieldsChanged(request, input);
    if (touched.length > 0) {
      throw new AppError('REQUEST_STATE_CHANGED', {
        reason: 'CONFIRMED_BOOKINGS_EXIST',
        fields: touched,
      });
    }
  }

  const before = { status: request.status, version: request.version };
  request.set(fields);
  if (input.searchRadiusKm !== undefined)
    request.searchRadiusKm = input.searchRadiusKm ?? undefined;
  syncInterval(request);

  if (request.status !== 'DRAFT') {
    // A published request must stay complete and valid after the edit.
    workRequestSchema.parse(requestToInput(request));
    request.version += 1;
  }
  await request.save();
  await recordAudit({
    actorUserId: actor._id,
    action: 'REQUEST_UPDATED',
    entityType: 'WorkRequest',
    entityId: request._id,
    httpRequestId,
    before,
    after: { status: request.status, fields: Object.keys(fields) },
  });
  return request;
}

async function transition(
  request: RequestDocument,
  to: RequestStatus,
  actor: Actor,
  httpRequestId: string,
  action: string,
): Promise<RequestDocument> {
  const from = request.status;
  if (!canTransition(REQUEST_TRANSITIONS, from, to)) {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: from });
  }
  const updated = await WorkRequest.findOneAndUpdate(
    { _id: request._id, status: from },
    { status: to, $inc: { version: 1 } },
    { new: true },
  );
  if (!updated) throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: from });
  await recordAudit({
    actorUserId: actor._id,
    action,
    entityType: 'WorkRequest',
    entityId: request._id,
    httpRequestId,
    before: { status: from },
    after: { status: to },
  });
  return updated;
}

export async function publishRequest(
  request: RequestDocument,
  actor: Actor,
  httpRequestId: string,
): Promise<RequestDocument> {
  if (request.status !== 'DRAFT') {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
  }
  // Publishing needs every required field (dates, times, location, headcount, wage, notes).
  workRequestSchema.parse(requestToInput(request));
  if (request.kind === 'GROUP') await assertCoordinatorReady(actor);
  return transition(request, 'PUBLISHED', actor, httpRequestId, 'REQUEST_PUBLISHED');
}

export const pauseRequest = (request: RequestDocument, actor: Actor, httpRequestId: string) =>
  transition(request, 'PAUSED', actor, httpRequestId, 'REQUEST_PAUSED');

export async function resumeRequest(request: RequestDocument, actor: Actor, httpRequestId: string) {
  if (request.status !== 'PAUSED') {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
  }
  return transition(request, 'PUBLISHED', actor, httpRequestId, 'REQUEST_RESUMED');
}

/** Cancelling releases every confirmed booking (each exactly once) and closes open applications. */
export async function cancelRequest(
  request: RequestDocument,
  actor: Actor,
  httpRequestId: string,
): Promise<RequestDocument> {
  if (!canTransition(REQUEST_TRANSITIONS, request.status, 'CANCELLED')) {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
  }
  const session = await mongoose.startSession();
  try {
    let result: RequestDocument | undefined;
    await session.withTransaction(async () => {
      const bookings = (await Booking.find({ requestId: request._id, status: 'CONFIRMED' }).session(
        session,
      )) as BookingDocument[];
      for (const booking of bookings) {
        await cancelBookingInTransaction(
          booking,
          actor,
          'REQUEST_CANCELLED',
          session,
          httpRequestId,
        );
        await notify(
          {
            recipientUserId: booking.workerUserId,
            type: 'BOOKING_CANCELLED',
            messageKey: 'notify.requestCancelled',
            data: { title: request.title },
            relatedRequestId: request._id,
            relatedBookingId: booking._id,
          },
          session,
        );
      }
      await Application.updateMany(
        { requestId: request._id, status: 'PENDING' },
        { status: 'REJECTED', respondedAt: new Date() },
        { session },
      );
      const updated = await WorkRequest.findOneAndUpdate(
        { _id: request._id, status: { $in: ['PUBLISHED', 'PAUSED', 'FILLED'] } },
        { status: 'CANCELLED', $inc: { version: 1 } },
        { session, new: true },
      );
      if (!updated) throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
      await recordAudit(
        {
          actorUserId: actor._id,
          action: 'REQUEST_CANCELLED',
          entityType: 'WorkRequest',
          entityId: request._id,
          httpRequestId,
          before: { status: request.status, filledCount: request.filledCount },
          after: { status: 'CANCELLED', bookingsCancelled: bookings.length },
        },
        session,
      );
      result = updated;
    });
    if (!result) throw new AppError('INTERNAL_ERROR');
    return result;
  } finally {
    await session.endSession();
  }
}

export async function completeRequest(
  request: RequestDocument,
  actor: Actor,
  httpRequestId: string,
): Promise<RequestDocument> {
  if (!canTransition(REQUEST_TRANSITIONS, request.status, 'COMPLETED')) {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
  }
  const session = await mongoose.startSession();
  try {
    let result: RequestDocument | undefined;
    await session.withTransaction(async () => {
      const updated = await WorkRequest.findOneAndUpdate(
        { _id: request._id, status: 'FILLED' },
        { status: 'COMPLETED', $inc: { version: 1 } },
        { session, new: true },
      );
      if (!updated) throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
      await Booking.updateMany(
        { requestId: request._id, status: 'CONFIRMED' },
        { status: 'COMPLETED' },
        { session },
      );
      await recordAudit(
        {
          actorUserId: actor._id,
          action: 'REQUEST_COMPLETED',
          entityType: 'WorkRequest',
          entityId: request._id,
          httpRequestId,
          before: { status: 'FILLED' },
          after: { status: 'COMPLETED' },
        },
        session,
      );
      result = updated;
    });
    if (!result) throw new AppError('INTERNAL_ERROR');
    return result;
  } finally {
    await session.endSession();
  }
}
