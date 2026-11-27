import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  adminTaxonomyUpdateSchema,
  adminUserUpdateSchema,
  idParamSchema,
  paginationQuerySchema,
  reportCreateSchema,
  reportUpdateSchema,
} from '@krishilink/shared';
import { authenticate, getUser, handler, requireRole } from '../auth/middleware';
import { revokeAllRefreshTokens } from '../auth/tokens';
import { AppError, errorEnvelope, successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { validate } from '../http/validate';
import { Booking } from '../models/booking';
import { AuditEvent, Notification, Report } from '../models/misc';
import { Taxonomy } from '../models/taxonomy';
import { User } from '../models/user';
import { WorkRequest } from '../models/work-request';
import { recordAudit } from '../services/audit';
import { buildRequestDtos } from '../services/request-dto';
import {
  auditDto,
  bookingDto,
  notificationDto,
  reportDto,
  taxonomyDto,
  userDto,
} from '../services/serializers';
import { loadProfile } from '../services/profiles';
import type { AnyProfileDoc } from '../services/serializers';
import type { AppDeps } from '../types';

export function createNotificationsRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(authenticate(config));

  router.get(
    '/',
    handler(async (_req, res) => {
      const user = getUser(res);
      const notifications = await Notification.find({ recipientUserId: user._id })
        .sort({ createdAt: -1 })
        .limit(100);
      res.json(successEnvelope(notifications.map(notificationDto), getRequestId(res)));
    }),
  );

  router.post(
    '/:id/read',
    validate({ params: idParamSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      // Scoped to the recipient, so one user cannot mark another's notifications.
      const notification = await Notification.findOneAndUpdate(
        { _id: String(req.params.id), recipientUserId: user._id },
        { read: true },
        { new: true },
      );
      if (!notification) throw new AppError('NOT_FOUND');
      res.json(successEnvelope(notificationDto(notification), getRequestId(res)));
    }),
  );

  return router;
}

export function createReportsRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(authenticate(config));

  const reportLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    limit: config.rateLimit.reportMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json(errorEnvelope('RATE_LIMITED', null, getRequestId(res)));
    },
  });

  router.post(
    '/',
    reportLimiter,
    validate({ body: reportCreateSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const input = req.body as {
        category: string;
        description: string;
        relatedRequestId?: string;
      };
      const report = await Report.create({
        reporterUserId: user._id,
        category: input.category,
        description: input.description,
        relatedRequestId: input.relatedRequestId,
      });
      await recordAudit({
        actorUserId: user._id,
        action: 'REPORT_CREATED',
        entityType: 'Report',
        entityId: report._id,
        httpRequestId: getRequestId(res),
        after: { category: report.category },
      });
      res.status(201).json(successEnvelope(reportDto(report), getRequestId(res)));
    }),
  );

  router.get(
    '/',
    requireRole('ADMIN'),
    handler(async (_req, res) => {
      const reports = await Report.find().sort({ createdAt: -1 }).limit(200);
      res.json(successEnvelope(reports.map(reportDto), getRequestId(res)));
    }),
  );

  router.patch(
    '/:id',
    requireRole('ADMIN'),
    validate({ params: idParamSchema, body: reportUpdateSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const input = req.body as {
        status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
        resolutionNote?: string;
      };
      const report = await Report.findByIdAndUpdate(
        String(req.params.id),
        { status: input.status, resolutionNote: input.resolutionNote, resolvedByUserId: user._id },
        { new: true },
      );
      if (!report) throw new AppError('NOT_FOUND');
      await recordAudit({
        actorUserId: user._id,
        action: 'REPORT_UPDATED',
        entityType: 'Report',
        entityId: report._id,
        httpRequestId: getRequestId(res),
        after: { status: report.status },
      });
      res.json(successEnvelope(reportDto(report), getRequestId(res)));
    }),
  );

  return router;
}

export function createAdminRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(authenticate(config), requireRole('ADMIN'));

  router.get(
    '/users',
    validate({ query: paginationQuerySchema }),
    handler(async (req, res) => {
      const { limit } = req.query as unknown as { limit: number };
      const users = await User.find().sort({ createdAt: -1 }).limit(limit);
      const items = await Promise.all(
        users.map(async (user) =>
          userDto(
            user,
            (await loadProfile(user._id, user.role)) as AnyProfileDoc | null,
            config.defaultSearchRadiusKm,
          ),
        ),
      );
      res.json(successEnvelope(items, getRequestId(res)));
    }),
  );

  router.patch(
    '/users/:id',
    validate({ params: idParamSchema, body: adminUserUpdateSchema }),
    handler(async (req, res) => {
      const admin = getUser(res);
      const { status } = req.body as { status: 'ACTIVE' | 'SUSPENDED' | 'DELETED' };
      const target = await User.findById(String(req.params.id));
      if (!target) throw new AppError('NOT_FOUND');
      if (String(target._id) === String(admin._id)) {
        throw new AppError('FORBIDDEN', { reason: 'SELF_CHANGE' });
      }
      const before = target.status;
      target.status = status;
      await target.save();
      if (status !== 'ACTIVE') await revokeAllRefreshTokens(target._id);
      await recordAudit({
        actorUserId: admin._id,
        action: 'USER_STATUS_CHANGED',
        entityType: 'User',
        entityId: target._id,
        httpRequestId: getRequestId(res),
        before: { status: before },
        after: { status },
      });
      res.json(
        successEnvelope(
          userDto(
            target,
            (await loadProfile(target._id, target.role)) as AnyProfileDoc | null,
            config.defaultSearchRadiusKm,
          ),
          getRequestId(res),
        ),
      );
    }),
  );

  router.get(
    '/requests',
    handler(async (_req, res) => {
      const requests = await WorkRequest.find().sort({ createdAt: -1 }).limit(200);
      res.json(successEnvelope(await buildRequestDtos(requests, config), getRequestId(res)));
    }),
  );

  router.get(
    '/bookings',
    handler(async (_req, res) => {
      const bookings = await Booking.find().sort({ createdAt: -1 }).limit(200);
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
    '/audit',
    validate({ query: paginationQuerySchema }),
    handler(async (req, res) => {
      const { limit } = req.query as unknown as { limit: number };
      const events = await AuditEvent.find().sort({ createdAt: -1 }).limit(limit);
      res.json(successEnvelope(events.map(auditDto), getRequestId(res)));
    }),
  );

  router.get(
    '/taxonomies',
    handler(async (_req, res) => {
      const entries = await Taxonomy.find().sort({ kind: 1, key: 1 });
      res.json(successEnvelope(entries.map(taxonomyDto), getRequestId(res)));
    }),
  );

  router.patch(
    '/taxonomies/:id',
    validate({ params: idParamSchema, body: adminTaxonomyUpdateSchema }),
    handler(async (req, res) => {
      const admin = getUser(res);
      const { active } = req.body as { active: boolean };
      const entry = await Taxonomy.findByIdAndUpdate(
        String(req.params.id),
        { active },
        { new: true },
      );
      if (!entry) throw new AppError('NOT_FOUND');
      await recordAudit({
        actorUserId: admin._id,
        action: 'TAXONOMY_UPDATED',
        entityType: 'Taxonomy',
        entityId: entry._id,
        httpRequestId: getRequestId(res),
        after: { kind: entry.kind, key: entry.key, active },
      });
      res.json(successEnvelope(taxonomyDto(entry), getRequestId(res)));
    }),
  );

  return router;
}
