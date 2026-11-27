import { Router } from 'express';
import {
  applicationActionSchema,
  applicationListQuerySchema,
  applyBodySchema,
  idParamSchema,
  inviteBodySchema,
  type ApplicationDto,
} from '@krishilink/shared';
import { authenticate, getUser, handler, requireRole } from '../auth/middleware';
import { AppError, successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { validate } from '../http/validate';
import { haversineKm, hasCoordinates, roundDistanceKm } from '../matching/geo';
import { Application, Booking } from '../models/booking';
import { WorkerProfile } from '../models/profiles';
import { User } from '../models/user';
import { WorkRequest, type WorkRequestDoc } from '../models/work-request';
import { assertManager, isManager, loadRequest } from '../services/access';
import { notify, recordAudit } from '../services/audit';
import { assertCoordinatorReady, assertWorkerReady } from '../services/gates';
import { checkWorkerEligibility } from '../services/matches';
import { buildRequestDtos } from '../services/request-dto';
import { applicationDto } from '../services/serializers';
import type { AppDeps } from '../types';

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

function managersOf(request: Pick<WorkRequestDoc, 'ownerUserId' | 'coordinatorUserId'>): string[] {
  return [
    ...new Set(
      [request.ownerUserId, request.coordinatorUserId].filter(Boolean).map((id) => String(id)),
    ),
  ];
}

export function createApplicationsRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(['/requests', '/applications'], authenticate(config));

  router.post(
    '/requests/:id/applications',
    requireRole('WORKER'),
    validate({ params: idParamSchema, body: applyBodySchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      if (request.status !== 'PUBLISHED') {
        throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
      }
      await assertWorkerReady(user, { requireSafety: true });

      const { message } = req.body as { message?: string };
      let application;
      try {
        application = await Application.create({
          requestId: request._id,
          workerUserId: user._id,
          source: 'WORKER_APPLIED',
          message: message || undefined,
        });
      } catch (error) {
        if (isDuplicateKey(error))
          throw new AppError('DUPLICATE_BOOKING', { reason: 'APPLICATION_EXISTS' });
        throw error;
      }

      for (const recipientUserId of managersOf(request)) {
        await notify({
          recipientUserId,
          type: 'APPLICATION_RECEIVED',
          messageKey: 'notify.applicationReceived',
          data: { title: request.title, worker: user.name },
          relatedRequestId: request._id,
        });
      }
      await recordAudit({
        actorUserId: user._id,
        action: 'APPLICATION_CREATED',
        entityType: 'Application',
        entityId: application._id,
        httpRequestId: getRequestId(res),
        after: { requestId: request._id, source: 'WORKER_APPLIED' },
      });
      res.status(201).json(successEnvelope(applicationDto(application), getRequestId(res)));
    }),
  );

  router.get(
    '/requests/:id/applications',
    validate({ params: idParamSchema, query: applicationListQuerySchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      assertManager(user, request);
      const { status } = req.query as { status?: string };

      const applications = await Application.find({
        requestId: request._id,
        ...(status ? { status } : {}),
      }).sort({ createdAt: 1 });
      const workerIds = applications.map((application) => application.workerUserId);
      const [users, profiles, bookings] = await Promise.all([
        User.find({ _id: { $in: workerIds } }).select('name'),
        WorkerProfile.find({ userId: { $in: workerIds } }),
        Booking.find({ requestId: request._id, status: 'CONFIRMED' }).select('applicationId'),
      ]);
      const nameById = new Map(users.map((entry) => [String(entry._id), entry.name]));
      const profileById = new Map(profiles.map((entry) => [String(entry.userId), entry]));
      const bookedApplications = new Map(
        bookings.map((b) => [String(b.applicationId), String(b._id)]),
      );

      const items: ApplicationDto[] = applications.map((application) => {
        const profile = profileById.get(String(application.workerUserId));
        const distance =
          hasCoordinates(profile?.homeArea) && hasCoordinates(request.location)
            ? roundDistanceKm(
                haversineKm(
                  { lat: profile.homeArea.lat, lng: profile.homeArea.lng },
                  { lat: request.location.lat, lng: request.location.lng },
                ),
              )
            : undefined;
        return applicationDto(application, {
          workerName: nameById.get(String(application.workerUserId)) ?? null,
          languages: profile ? [...profile.languages] : [],
          ...(distance !== undefined ? { distanceKm: distance } : {}),
          bookingId: bookedApplications.get(String(application._id)) ?? null,
        });
      });
      res.json(successEnvelope(items, getRequestId(res)));
    }),
  );

  router.post(
    '/requests/:id/invitations',
    requireRole('FARMER', 'COORDINATOR'),
    validate({ params: idParamSchema, body: inviteBodySchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      assertManager(user, request);
      if (request.kind === 'GROUP')
        throw new AppError('FORBIDDEN', { reason: 'USE_GROUP_ASSIGNMENT' });
      if (request.status !== 'PUBLISHED') {
        throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
      }
      if (user.role === 'COORDINATOR') await assertCoordinatorReady(user);

      const { workerUserId, message } = req.body as { workerUserId: string; message?: string };
      const check = await checkWorkerEligibility(request, workerUserId, config);
      if (!check.eligible)
        throw new AppError('FORBIDDEN', { reason: 'NOT_ELIGIBLE', detail: check.reason });

      let application;
      try {
        application = await Application.create({
          requestId: request._id,
          workerUserId,
          source: 'OWNER_INVITED',
          invitedByUserId: user._id,
          message: message || undefined,
        });
      } catch (error) {
        if (isDuplicateKey(error))
          throw new AppError('DUPLICATE_BOOKING', { reason: 'APPLICATION_EXISTS' });
        throw error;
      }
      await notify({
        recipientUserId: workerUserId,
        type: 'INVITATION_RECEIVED',
        messageKey: 'notify.invitationReceived',
        data: { title: request.title },
        relatedRequestId: request._id,
      });
      await recordAudit({
        actorUserId: user._id,
        action: 'INVITATION_CREATED',
        entityType: 'Application',
        entityId: application._id,
        httpRequestId: getRequestId(res),
        after: { requestId: request._id, workerUserId },
      });
      res.status(201).json(successEnvelope(applicationDto(application), getRequestId(res)));
    }),
  );

  router.get(
    '/applications/mine',
    requireRole('WORKER'),
    validate({ query: applicationListQuerySchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const { status } = req.query as { status?: string };
      const applications = await Application.find({
        workerUserId: user._id,
        ...(status ? { status } : {}),
      }).sort({ createdAt: -1 });
      const requests = await WorkRequest.find({
        _id: { $in: applications.map((a) => a.requestId) },
      });
      const dtos = await buildRequestDtos(requests, config);
      const requestById = new Map(dtos.map((dto) => [dto.id, dto]));
      const bookings = await Booking.find({
        workerUserId: user._id,
        applicationId: { $in: applications.map((a) => a._id) },
        status: 'CONFIRMED',
      }).select('applicationId');
      const bookingByApplication = new Map(
        bookings.map((b) => [String(b.applicationId), String(b._id)]),
      );

      const items = applications.flatMap((application) => {
        const request = requestById.get(String(application.requestId));
        if (!request) return [];
        return [
          applicationDto(application, {
            workerName: user.name,
            bookingId: bookingByApplication.get(String(application._id)) ?? null,
            request: {
              id: request.id,
              title: request.title,
              cropId: request.cropId,
              taskId: request.taskId,
              startDate: request.startDate,
              endDate: request.endDate,
              startTime: request.startTime,
              endTime: request.endTime,
              location: request.location,
              wage: request.wage,
              status: request.status,
              ownerName: request.ownerName,
            },
          }),
        ];
      });
      res.json(successEnvelope(items, getRequestId(res)));
    }),
  );

  router.patch(
    '/applications/:id',
    validate({ params: idParamSchema, body: applicationActionSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const application = await Application.findById(String(req.params.id));
      if (!application) throw new AppError('NOT_FOUND');
      const request = await loadRequest(String(application.requestId));
      const { action } = req.body as { action: 'ACCEPT' | 'REJECT' | 'WITHDRAW' };

      const isOwnApplication = String(application.workerUserId) === String(user._id);
      const manager = isManager(user, request);
      let nextStatus: 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN';

      if (action === 'WITHDRAW') {
        if (!isOwnApplication) throw new AppError('FORBIDDEN', { reason: 'NOT_OWNER' });
        nextStatus = 'WITHDRAWN';
      } else {
        if (application.source === 'COORDINATOR_PROPOSED') {
          throw new AppError('FORBIDDEN', { reason: 'USE_GROUP_ASSIGNMENT' });
        }
        const decidedByOwner = application.source === 'WORKER_APPLIED';
        if (decidedByOwner ? !manager : !isOwnApplication) {
          throw new AppError('FORBIDDEN', { reason: 'NOT_OWNER' });
        }
        if (!decidedByOwner && action === 'ACCEPT') {
          await assertWorkerReady(user, { requireSafety: true });
        }
        if (action === 'ACCEPT' && request.status !== 'PUBLISHED') {
          throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
        }
        nextStatus = action === 'ACCEPT' ? 'ACCEPTED' : 'REJECTED';
      }

      const updated = await Application.findOneAndUpdate(
        { _id: application._id, status: 'PENDING' },
        { status: nextStatus, respondedAt: new Date() },
        { new: true },
      );
      if (!updated) {
        throw new AppError('REQUEST_STATE_CHANGED', { applicationStatus: application.status });
      }

      if (action !== 'WITHDRAW') {
        const invited = application.source === 'OWNER_INVITED';
        const accepted = nextStatus === 'ACCEPTED';
        const recipients = invited ? managersOf(request) : [String(application.workerUserId)];
        for (const recipientUserId of recipients) {
          await notify({
            recipientUserId,
            type: invited
              ? accepted
                ? 'INVITATION_ACCEPTED'
                : 'INVITATION_DECLINED'
              : accepted
                ? 'APPLICATION_ACCEPTED'
                : 'APPLICATION_REJECTED',
            messageKey: invited
              ? accepted
                ? 'notify.invitationAccepted'
                : 'notify.invitationDeclined'
              : accepted
                ? 'notify.applicationAccepted'
                : 'notify.applicationRejected',
            data: { title: request.title, worker: invited ? user.name : '' },
            relatedRequestId: request._id,
          });
        }
      }
      await recordAudit({
        actorUserId: user._id,
        action: `APPLICATION_${nextStatus}`,
        entityType: 'Application',
        entityId: application._id,
        httpRequestId: getRequestId(res),
        before: { status: 'PENDING' },
        after: { status: nextStatus, requestId: request._id },
      });
      res.json(successEnvelope(applicationDto(updated), getRequestId(res)));
    }),
  );

  return router;
}
