import mongoose, { type ClientSession, type HydratedDocument, type Types } from 'mongoose';
import { toWorkInterval } from '@krishilink/shared';
import { AppError } from '../http/envelope';
import { Application, Booking, GroupAssignment, type BookingDoc } from '../models/booking';
import { WorkerProfile } from '../models/profiles';
import { User, type UserDoc } from '../models/user';
import { WorkRequest, type WorkRequestDoc } from '../models/work-request';
import { assertManager, isManager } from './access';
import { notify, recordAudit } from './audit';

export type BookingDocument = HydratedDocument<BookingDoc>;
type Actor = Pick<UserDoc, 'role' | 'name'> & { _id: Types.ObjectId };

export interface ConfirmInput {
  requestId: string;
  applicationId: string;
  idempotencyKey: string;
  actor: Actor;
  httpRequestId?: string;
}

export interface ConfirmResult {
  booking: BookingDocument;
  replayed: boolean;
}

function intervalOf(request: WorkRequestDoc): { start: Date; end: Date } {
  if (request.interval?.start && request.interval.end) {
    return { start: request.interval.start, end: request.interval.end };
  }
  return toWorkInterval({
    startDate: request.startDate ?? '',
    endDate: request.endDate ?? '',
    startTime: request.startTime ?? '',
    endTime: request.endTime ?? '',
  });
}

/**
 * Confirms a booking atomically. Inside one transaction it checks ownership, request state,
 * application state, duplicates, schedule overlap and capacity, then writes the booking,
 * audit event and notifications. The API (not the UI) is authoritative.
 */
async function confirmInTransaction(
  input: ConfirmInput,
  session: ClientSession,
): Promise<ConfirmResult> {
  const { actor } = input;

  const request = await WorkRequest.findById(input.requestId).session(session);
  if (!request) throw new AppError('NOT_FOUND');
  assertManager(actor, request);

  const application = await Application.findOne({
    _id: input.applicationId,
    requestId: request._id,
  }).session(session);
  if (!application) throw new AppError('NOT_FOUND');

  // Idempotency: the same key returns the original booking.
  const keyed = await Booking.findOne({
    requestId: request._id,
    idempotencyKey: input.idempotencyKey,
  }).session(session);
  if (keyed) {
    if (String(keyed.applicationId) !== String(application._id)) {
      throw new AppError('DUPLICATE_BOOKING', { reason: 'IDEMPOTENCY_KEY_REUSED' });
    }
    return { booking: keyed, replayed: true };
  }

  const alreadyBooked = await Booking.exists({
    requestId: request._id,
    workerUserId: application.workerUserId,
    status: 'CONFIRMED',
  }).session(session);
  if (alreadyBooked) throw new AppError('DUPLICATE_BOOKING', { reason: 'ALREADY_BOOKED' });

  if (request.status === 'FILLED') throw new AppError('CAPACITY_FULL');
  if (request.status !== 'PUBLISHED') {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
  }
  if (application.status !== 'ACCEPTED') {
    throw new AppError('REQUEST_STATE_CHANGED', { applicationStatus: application.status });
  }

  const worker = await User.findById(application.workerUserId).session(session);
  if (!worker || worker.status !== 'ACTIVE') {
    throw new AppError('ACCOUNT_SUSPENDED', { subject: 'WORKER' });
  }

  const interval = intervalOf(request);
  // existing.start < newEnd AND existing.end > newStart. Adjacent intervals are allowed.
  const conflicting = await Booking.exists({
    workerUserId: application.workerUserId,
    status: 'CONFIRMED',
    'interval.start': { $lt: interval.end },
    'interval.end': { $gt: interval.start },
  }).session(session);
  if (conflicting) throw new AppError('SCHEDULE_CONFLICT');

  // Writing to the worker's profile makes two concurrent bookings for the same worker conflict,
  // which closes the write-skew gap in the overlap check above.
  await WorkerProfile.updateOne(
    { userId: application.workerUserId },
    { $inc: { bookingSeq: 1 } },
    { session },
  );

  // Capacity: only succeeds while filledCount < headcountRequired and the version still matches.
  const updated = await WorkRequest.findOneAndUpdate(
    {
      _id: request._id,
      status: 'PUBLISHED',
      version: request.version,
      $expr: { $lt: ['$filledCount', '$headcountRequired'] },
    },
    [
      {
        $set: {
          filledCount: { $add: ['$filledCount', 1] },
          version: { $add: ['$version', 1] },
          status: {
            $cond: [
              { $gte: [{ $add: ['$filledCount', 1] }, '$headcountRequired'] },
              'FILLED',
              '$status',
            ],
          },
        },
      },
    ],
    { session, new: true },
  );
  if (!updated) {
    const fresh = await WorkRequest.findById(request._id).session(session);
    const full =
      !!fresh && fresh.headcountRequired != null && fresh.filledCount >= fresh.headcountRequired;
    throw new AppError(full ? 'CAPACITY_FULL' : 'REQUEST_STATE_CHANGED');
  }

  const [booking] = await Booking.create(
    [
      {
        requestId: request._id,
        workerUserId: application.workerUserId,
        applicationId: application._id,
        confirmedByUserId: actor._id,
        status: 'CONFIRMED',
        idempotencyKey: input.idempotencyKey,
        interval,
        snapshot: {
          title: request.title,
          cropId: request.cropId,
          taskId: request.taskId,
          startDate: request.startDate,
          endDate: request.endDate,
          startTime: request.startTime,
          endTime: request.endTime,
          location: {
            district: request.location?.district,
            taluk: request.location?.taluk,
            village: request.location?.village,
          },
          wage: {
            amount: request.wage?.amount,
            currency: request.wage?.currency,
            unit: request.wage?.unit,
          },
        },
      },
    ],
    { session },
  );
  if (!booking) throw new AppError('INTERNAL_ERROR');

  await recordAudit(
    {
      actorUserId: actor._id,
      action: 'BOOKING_CONFIRMED',
      entityType: 'Booking',
      entityId: booking._id,
      httpRequestId: input.httpRequestId,
      before: { filledCount: request.filledCount, requestStatus: request.status },
      after: {
        filledCount: updated.filledCount,
        requestStatus: updated.status,
        requestId: request._id,
      },
    },
    session,
  );
  await notify(
    {
      recipientUserId: application.workerUserId,
      type: 'BOOKING_CONFIRMED',
      messageKey: 'notify.bookingConfirmed',
      data: { title: request.title },
      relatedRequestId: request._id,
      relatedBookingId: booking._id,
    },
    session,
  );
  if (String(request.ownerUserId) !== String(actor._id)) {
    await notify(
      {
        recipientUserId: request.ownerUserId,
        type: 'BOOKING_CONFIRMED',
        messageKey: 'notify.bookingConfirmedOwner',
        data: { title: request.title, worker: worker.name },
        relatedRequestId: request._id,
        relatedBookingId: booking._id,
      },
      session,
    );
  }
  if (updated.status === 'FILLED') {
    await recordAudit(
      {
        actorUserId: actor._id,
        action: 'REQUEST_FILLED',
        entityType: 'WorkRequest',
        entityId: request._id,
        httpRequestId: input.httpRequestId,
        before: { status: 'PUBLISHED' },
        after: { status: 'FILLED' },
      },
      session,
    );
  }

  return { booking, replayed: false };
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

export async function confirmBooking(input: ConfirmInput): Promise<ConfirmResult> {
  const session = await mongoose.startSession();
  try {
    let result: ConfirmResult | undefined;
    try {
      await session.withTransaction(async () => {
        result = await confirmInTransaction(input, session);
      });
    } catch (error) {
      // A concurrent call with the same idempotency key lost the unique-index race: replay it.
      if (isDuplicateKey(error)) {
        const original = await Booking.findOne({
          requestId: input.requestId,
          idempotencyKey: input.idempotencyKey,
        });
        if (original && String(original.applicationId) === input.applicationId) {
          return { booking: original, replayed: true };
        }
        throw new AppError('DUPLICATE_BOOKING', { reason: 'ALREADY_BOOKED' });
      }
      throw error;
    }
    if (!result) throw new AppError('INTERNAL_ERROR');
    return result;
  } finally {
    await session.endSession();
  }
}

export interface CancelInput {
  bookingId: string;
  actor: Actor;
  reason?: string;
  httpRequestId?: string;
}

/** Releases capacity exactly once, and only on a CONFIRMED -> CANCELLED transition. */
export async function cancelBookingInTransaction(
  booking: BookingDocument,
  actor: Actor,
  reason: string | undefined,
  session: ClientSession,
  httpRequestId?: string,
): Promise<BookingDocument> {
  const cancelled = await Booking.findOneAndUpdate(
    { _id: booking._id, status: 'CONFIRMED' },
    {
      status: 'CANCELLED',
      cancellationReason: reason,
      cancelledAt: new Date(),
      cancelledByUserId: actor._id,
    },
    { session, new: true },
  );
  if (!cancelled) throw new AppError('REQUEST_STATE_CHANGED', { bookingStatus: booking.status });

  await WorkRequest.updateOne({ _id: booking.requestId, filledCount: { $gt: 0 } }, [
    {
      $set: {
        filledCount: { $max: [0, { $subtract: ['$filledCount', 1] }] },
        version: { $add: ['$version', 1] },
        status: { $cond: [{ $eq: ['$status', 'FILLED'] }, 'PUBLISHED', '$status'] },
      },
    },
  ]).session(session);
  await Application.updateOne(
    { _id: booking.applicationId, status: 'ACCEPTED' },
    { status: 'CANCELLED' },
    { session },
  );
  await GroupAssignment.updateOne(
    { bookingId: booking._id, status: 'CONFIRMED' },
    { status: 'CANCELLED' },
    { session },
  );

  await recordAudit(
    {
      actorUserId: actor._id,
      action: 'BOOKING_CANCELLED',
      entityType: 'Booking',
      entityId: booking._id,
      httpRequestId,
      before: { status: 'CONFIRMED' },
      after: { status: 'CANCELLED', reason: reason ?? null, requestId: booking.requestId },
    },
    session,
  );
  return cancelled;
}

export async function cancelBooking(input: CancelInput): Promise<BookingDocument> {
  const session = await mongoose.startSession();
  try {
    let result: BookingDocument | undefined;
    await session.withTransaction(async () => {
      const booking = await Booking.findById(input.bookingId).session(session);
      if (!booking) throw new AppError('NOT_FOUND');
      const request = await WorkRequest.findById(booking.requestId).session(session);
      if (!request) throw new AppError('NOT_FOUND');

      const isWorker = String(booking.workerUserId) === String(input.actor._id);
      if (!isWorker && !isManager(input.actor, request) && input.actor.role !== 'ADMIN') {
        throw new AppError('FORBIDDEN', { reason: 'NOT_PARTICIPANT' });
      }

      result = await cancelBookingInTransaction(
        booking,
        input.actor,
        input.reason,
        session,
        input.httpRequestId,
      );

      const counterpart = isWorker ? request.ownerUserId : booking.workerUserId;
      await notify(
        {
          recipientUserId: counterpart,
          type: 'BOOKING_CANCELLED',
          messageKey: 'notify.bookingCancelled',
          data: { title: request.title },
          relatedRequestId: request._id,
          relatedBookingId: booking._id,
        },
        session,
      );
    });
    if (!result) throw new AppError('INTERNAL_ERROR');
    return result;
  } finally {
    await session.endSession();
  }
}
