import { Router } from 'express';
import {
  bookingCancelSchema,
  bookingCreateSchema,
  idParamSchema,
  type BookingCreateInput,
} from '@krishilink/shared';
import { authenticate, getUser, handler, requireRole } from '../auth/middleware';
import { AppError, successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { validate } from '../http/validate';
import { Booking } from '../models/booking';
import { User } from '../models/user';
import { WorkRequest } from '../models/work-request';
import { isManager, loadRequest } from '../services/access';
import { cancelBooking, confirmBooking } from '../services/bookings';
import { bookingDto } from '../services/serializers';
import type { AppDeps } from '../types';

export function createBookingsRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(['/requests', '/bookings'], authenticate(config));

  router.post(
    '/requests/:id/bookings',
    requireRole('FARMER', 'COORDINATOR'),
    validate({ params: idParamSchema, body: bookingCreateSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const input = req.body as BookingCreateInput;
      const { booking, replayed } = await confirmBooking({
        requestId: String(req.params.id),
        applicationId: input.applicationId,
        idempotencyKey: input.idempotencyKey,
        actor: user,
        httpRequestId: getRequestId(res),
      });
      const worker = await User.findById(booking.workerUserId).select('name');
      res
        .status(replayed ? 200 : 201)
        .json(
          successEnvelope(
            { ...bookingDto(booking, worker?.name ?? null), replayed },
            getRequestId(res),
          ),
        );
    }),
  );

  router.get(
    '/bookings',
    handler(async (req, res) => {
      const user = getUser(res);
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      const filter: Record<string, unknown> = status ? { status } : {};

      if (user.role === 'WORKER') {
        filter.workerUserId = user._id;
      } else if (user.role !== 'ADMIN') {
        const mine = await WorkRequest.find({
          $or: [{ ownerUserId: user._id }, { coordinatorUserId: user._id }],
        }).select('_id');
        filter.requestId = { $in: mine.map((request) => request._id) };
      }

      const bookings = await Booking.find(filter).sort({ 'interval.start': 1 }).limit(500);
      const workers = await User.find({ _id: { $in: bookings.map((b) => b.workerUserId) } }).select(
        'name',
      );
      const nameById = new Map(workers.map((worker) => [String(worker._id), worker.name]));
      res.json(
        successEnvelope(
          bookings.map((booking) =>
            bookingDto(booking, nameById.get(String(booking.workerUserId)) ?? null),
          ),
          getRequestId(res),
        ),
      );
    }),
  );

  router.get(
    '/bookings/:id',
    validate({ params: idParamSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const booking = await Booking.findById(String(req.params.id));
      if (!booking) throw new AppError('NOT_FOUND');
      const request = await loadRequest(String(booking.requestId));
      const allowed =
        String(booking.workerUserId) === String(user._id) ||
        isManager(user, request) ||
        user.role === 'ADMIN';
      if (!allowed) throw new AppError('NOT_FOUND');
      const worker = await User.findById(booking.workerUserId).select('name');
      res.json(successEnvelope(bookingDto(booking, worker?.name ?? null), getRequestId(res)));
    }),
  );

  router.post(
    '/bookings/:id/cancel',
    validate({ params: idParamSchema, body: bookingCancelSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const { reason } = req.body as { reason?: string };
      const booking = await cancelBooking({
        bookingId: String(req.params.id),
        actor: user,
        reason: reason || undefined,
        httpRequestId: getRequestId(res),
      });
      res.json(successEnvelope(bookingDto(booking), getRequestId(res)));
    }),
  );

  return router;
}
