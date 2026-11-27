import { Router } from 'express';
import type { Types } from 'mongoose';
import {
  idParamSchema,
  matchesQuerySchema,
  requestListQuerySchema,
  workRequestDraftSchema,
  workRequestUpdateSchema,
  type MatchListDto,
  type RequestListDto,
  type WorkRequestDto,
} from '@krishilink/shared';
import { authenticate, getUser, handler, requireRole } from '../auth/middleware';
import { AppError, successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { validate } from '../http/validate';
import { haversineKm, hasCoordinates, isWithinRadius, roundDistanceKm } from '../matching/geo';
import { Application, Booking } from '../models/booking';
import { WorkerProfile } from '../models/profiles';
import { AuditEvent } from '../models/misc';
import { User } from '../models/user';
import { WorkRequest } from '../models/work-request';
import { assertManager, isManager, loadRequest, requestRadiusKm } from '../services/access';
import { auditDto } from '../services/serializers';
import { assertRadiusAllowed } from '../services/requests';
import { findMatches } from '../services/matches';
import { buildRequestDtos, type RequestExtras } from '../services/request-dto';
import {
  cancelRequest,
  completeRequest,
  createRequest,
  patchRequest,
  pauseRequest,
  publishRequest,
  resumeRequest,
} from '../services/requests';
import type { AppDeps } from '../types';

export function createRequestsRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(authenticate(config));

  const oneDto = async (request: Parameters<typeof buildRequestDtos>[0][number]) => {
    const [dto] = await buildRequestDtos([request], config);
    return dto as WorkRequestDto;
  };

  router.post(
    '/',
    requireRole('FARMER'),
    handler(async (req, res) => {
      const user = getUser(res);
      const input = workRequestDraftSchema.parse(req.body);
      const request = await createRequest(user, input, 'INDIVIDUAL', config, getRequestId(res));
      res.status(201).json(successEnvelope(await oneDto(request), getRequestId(res)));
    }),
  );

  router.get(
    '/',
    validate({ query: requestListQuerySchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const query = req.query as unknown as ReturnType<typeof requestListQuerySchema.parse>;
      assertRadiusAllowed(query.maxDistanceKm, config);

      const filter: Record<string, unknown> = {};
      if (query.cropId) filter.cropId = query.cropId;
      if (query.taskId) filter.taskId = query.taskId;
      if (query.kind) filter.kind = query.kind;
      if (query.from) filter.endDate = { $gte: query.from };
      if (query.to) filter.startDate = { $lte: query.to };

      if (user.role === 'WORKER') {
        const list = await workerFindWork(user._id, query, filter);
        res.json(successEnvelope(list, getRequestId(res)));
        return;
      }

      if (user.role !== 'ADMIN') {
        filter.$or = [{ ownerUserId: user._id }, { coordinatorUserId: user._id }];
      }
      if (query.status) filter.status = query.status;
      const requests = await WorkRequest.find(filter).sort({ createdAt: -1 }).limit(200);
      const list: RequestListDto = {
        items: await buildRequestDtos(requests, config),
        needsLocation: false,
        radiusKm: null,
      };
      res.json(successEnvelope(list, getRequestId(res)));
    }),
  );

  /** Worker-side Find Work: published requests within the worker's active search radius. */
  async function workerFindWork(
    workerId: Types.ObjectId,
    query: ReturnType<typeof requestListQuerySchema.parse>,
    baseFilter: Record<string, unknown>,
  ): Promise<RequestListDto> {
    const profile = await WorkerProfile.findOne({ userId: workerId });
    if (!profile || !hasCoordinates(profile.homeArea)) {
      return { items: [], needsLocation: true, radiusKm: null };
    }
    const radiusKm = query.maxDistanceKm ?? profile.searchRadiusKm;
    const filter: Record<string, unknown> = { ...baseFilter, status: 'PUBLISHED' };
    if (query.minHeadcount) filter.headcountRequired = { $gte: query.minHeadcount };

    const candidates = await WorkRequest.find(filter).sort({ startDate: 1 }).limit(500);
    const origin = { lat: profile.homeArea.lat, lng: profile.homeArea.lng };

    let inRadius = candidates.flatMap((request) => {
      // Requests without coordinates are excluded from radius results.
      if (!hasCoordinates(request.location)) return [];
      const distance = haversineKm(origin, {
        lat: request.location.lat,
        lng: request.location.lng,
      });
      return isWithinRadius(distance, radiusKm) ? [{ request, distance }] : [];
    });

    if (query.minWage) {
      inRadius = inRadius.filter(
        ({ request }) =>
          request.wage?.amount != null &&
          request.wage.amount >= (query.minWage ?? 0) &&
          (!query.wageUnit || request.wage.unit === query.wageUnit),
      );
    }
    if (query.language) {
      const owners = await User.find({
        _id: { $in: inRadius.map(({ request }) => request.ownerUserId) },
        preferredLanguage: query.language,
      }).select('_id');
      const ownerIds = new Set(owners.map((owner) => String(owner._id)));
      inRadius = inRadius.filter(({ request }) => ownerIds.has(String(request.ownerUserId)));
    }
    inRadius.sort((a, b) => a.distance - b.distance);

    const applications = await Application.find({
      workerUserId: workerId,
      requestId: { $in: inRadius.map(({ request }) => request._id) },
    }).select('requestId status');
    const statusByRequest = new Map(applications.map((a) => [String(a.requestId), a.status]));

    const extras = new Map<string, RequestExtras>();
    for (const { request, distance } of inRadius) {
      extras.set(String(request._id), {
        distanceKm: roundDistanceKm(distance),
        myApplicationStatus: statusByRequest.get(String(request._id)) ?? null,
      });
    }
    return {
      items: await buildRequestDtos(
        inRadius.map(({ request }) => request),
        config,
        extras,
      ),
      needsLocation: false,
      radiusKm,
    };
  }

  router.get(
    '/:id',
    validate({ params: idParamSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      const manager = isManager(user, request);

      if (manager || user.role === 'ADMIN') {
        res.json(successEnvelope(await oneDto(request), getRequestId(res)));
        return;
      }

      if (user.role === 'WORKER') {
        const [application, booking, profile] = await Promise.all([
          Application.findOne({ requestId: request._id, workerUserId: user._id }),
          Booking.exists({ requestId: request._id, workerUserId: user._id }),
          WorkerProfile.findOne({ userId: user._id }),
        ]);
        const visible = request.status !== 'DRAFT' || !!application;
        if (!visible && !booking) throw new AppError('NOT_FOUND');

        const extras = new Map<string, RequestExtras>();
        extras.set(String(request._id), {
          myApplicationStatus: application?.status ?? null,
          ...(hasCoordinates(profile?.homeArea) && hasCoordinates(request.location)
            ? {
                distanceKm: roundDistanceKm(
                  haversineKm(
                    { lat: profile.homeArea.lat, lng: profile.homeArea.lng },
                    { lat: request.location.lat, lng: request.location.lng },
                  ),
                ),
              }
            : {}),
        });
        const [dto] = await buildRequestDtos([request], config, extras);
        res.json(successEnvelope(dto, getRequestId(res)));
        return;
      }

      // Another owner's request is hidden, not just read-only.
      throw new AppError('NOT_FOUND');
    }),
  );

  router.patch(
    '/:id',
    validate({ params: idParamSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      assertManager(user, request);
      const input = workRequestUpdateSchema.parse(req.body);
      const updated = await patchRequest(request, input, user, config, getRequestId(res));
      res.json(successEnvelope(await oneDto(updated), getRequestId(res)));
    }),
  );

  const lifecycle = (
    path: string,
    run: (...args: Parameters<typeof publishRequest>) => ReturnType<typeof publishRequest>,
  ) =>
    router.post(
      `/:id/${path}`,
      validate({ params: idParamSchema }),
      handler(async (req, res) => {
        const user = getUser(res);
        const request = await loadRequest(String(req.params.id));
        assertManager(user, request);
        const updated = await run(request, user, getRequestId(res));
        res.json(successEnvelope(await oneDto(updated), getRequestId(res)));
      }),
    );

  lifecycle('publish', publishRequest);
  lifecycle('pause', pauseRequest);
  lifecycle('resume', resumeRequest);
  lifecycle('cancel', cancelRequest);
  lifecycle('complete', completeRequest);

  router.get(
    '/:id/activity',
    validate({ params: idParamSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      assertManager(user, request);
      const id = String(request._id);
      const events = await AuditEvent.find({
        $or: [
          { entityType: 'WorkRequest', entityId: id },
          { 'after.requestId': { $in: [request._id, id] } },
        ],
      })
        .sort({ createdAt: -1 })
        .limit(100);
      res.json(successEnvelope(events.map(auditDto), getRequestId(res)));
    }),
  );

  router.get(
    '/:id/matches',
    validate({ params: idParamSchema, query: matchesQuerySchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      assertManager(user, request);
      if (
        request.status !== 'PUBLISHED' &&
        request.status !== 'PAUSED' &&
        request.status !== 'FILLED'
      ) {
        throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
      }
      const { maxDistanceKm } = req.query as { maxDistanceKm?: number };
      assertRadiusAllowed(maxDistanceKm, config);
      const result = await findMatches(request, config, maxDistanceKm);
      const body: MatchListDto = {
        items: result.items,
        radiusKm: maxDistanceKm ?? (await requestRadiusKm(request, config)),
        needsLocation: result.needsLocation,
      };
      res.json(successEnvelope(body, getRequestId(res)));
    }),
  );

  return router;
}
