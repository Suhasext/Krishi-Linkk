import { Router } from 'express';
import {
  assignmentActionSchema,
  assignmentProposeSchema,
  groupConfirmSchema,
  groupRequestDraftSchema,
  idParamSchema,
  type GroupAssignmentDto,
  type GroupRequestDto,
} from '@krishilink/shared';
import { authenticate, getUser, handler, requireRole } from '../auth/middleware';
import { AppError, successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { validate } from '../http/validate';
import { GroupAssignment } from '../models/booking';
import { WorkRequest } from '../models/work-request';
import { assertManager, isManager, loadRequest } from '../services/access';
import {
  confirmGroup,
  groupSummary,
  proposeAssignment,
  replaceAssignment,
  respondToAssignment,
} from '../services/groups';
import { buildRequestDtos } from '../services/request-dto';
import { createRequest } from '../services/requests';
import type { WorkRequestDto } from '@krishilink/shared';
import type { AppDeps } from '../types';

export function createGroupsRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(['/group-requests', '/group-assignments'], authenticate(config));

  const oneDto = async (request: Parameters<typeof buildRequestDtos>[0][number]) => {
    const [dto] = await buildRequestDtos([request], config);
    return dto as WorkRequestDto;
  };

  router.post(
    '/group-requests',
    requireRole('COORDINATOR'),
    handler(async (req, res) => {
      const user = getUser(res);
      const input = groupRequestDraftSchema.parse(req.body);
      const request = await createRequest(user, input, 'GROUP', config, getRequestId(res));
      res.status(201).json(successEnvelope(await oneDto(request), getRequestId(res)));
    }),
  );

  router.get(
    '/group-requests/:id',
    validate({ params: idParamSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      if (request.kind !== 'GROUP' || (!isManager(user, request) && user.role !== 'ADMIN')) {
        throw new AppError('NOT_FOUND');
      }
      const summary = await groupSummary(request);
      const body: GroupRequestDto = { request: await oneDto(request), ...summary };
      res.json(successEnvelope(body, getRequestId(res)));
    }),
  );

  router.post(
    '/group-requests/:id/assignments',
    requireRole('COORDINATOR'),
    validate({ params: idParamSchema, body: assignmentProposeSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      const { workerUserId } = req.body as { workerUserId: string };
      const assignment = await proposeAssignment(
        request,
        user,
        workerUserId,
        config,
        getRequestId(res),
      );
      const summary = await groupSummary(request);
      const dto = summary.assignments.find((entry) => entry.id === String(assignment._id));
      res.status(201).json(successEnvelope(dto, getRequestId(res)));
    }),
  );

  router.patch(
    '/group-assignments/:id',
    validate({ params: idParamSchema, body: assignmentActionSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const { action, replacementWorkerUserId } = req.body as {
        action: 'ACCEPT' | 'DECLINE' | 'REPLACE';
        replacementWorkerUserId?: string;
      };
      let assignment;
      if (action === 'REPLACE') {
        if (user.role !== 'COORDINATOR') throw new AppError('FORBIDDEN', { reason: 'ROLE' });
        assignment = await replaceAssignment(
          String(req.params.id),
          user,
          replacementWorkerUserId as string,
          config,
          getRequestId(res),
        );
      } else {
        if (user.role !== 'WORKER') throw new AppError('FORBIDDEN', { reason: 'ROLE' });
        assignment = await respondToAssignment(
          String(req.params.id),
          user,
          action,
          getRequestId(res),
        );
      }
      const request = await loadRequest(String(assignment.requestId));
      const summary = await groupSummary(request);
      const dto = summary.assignments.find((entry) => entry.id === String(assignment._id));
      res.json(successEnvelope(dto, getRequestId(res)));
    }),
  );

  router.post(
    '/group-requests/:id/confirm',
    requireRole('COORDINATOR'),
    validate({ params: idParamSchema, body: groupConfirmSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const request = await loadRequest(String(req.params.id));
      assertManager(user, request);
      const { assignmentIds } = req.body as { assignmentIds?: string[] };
      const results = await confirmGroup(request, user, assignmentIds, getRequestId(res));
      const fresh = await loadRequest(String(request._id));
      const summary = await groupSummary(fresh);
      res.json(
        successEnvelope(
          {
            results,
            request: await oneDto(fresh),
            counts: summary.counts,
            assignments: summary.assignments,
          },
          getRequestId(res),
        ),
      );
    }),
  );

  router.get(
    '/group-assignments/mine',
    requireRole('WORKER'),
    handler(async (_req, res) => {
      const user = getUser(res);
      const assignments = await GroupAssignment.find({ workerUserId: user._id }).sort({
        createdAt: -1,
      });
      const requests = await WorkRequest.find({
        _id: { $in: assignments.map((a) => a.requestId) },
      });
      const dtos = await buildRequestDtos(requests, config);
      const byId = new Map(dtos.map((dto) => [dto.id, dto]));
      const items: GroupAssignmentDto[] = assignments.flatMap((assignment) => {
        const request = byId.get(String(assignment.requestId));
        if (!request) return [];
        return [
          {
            id: String(assignment._id),
            requestId: String(assignment.requestId),
            workerUserId: String(assignment.workerUserId),
            workerName: user.name,
            status: assignment.status,
            consentAt: assignment.consentAt ? assignment.consentAt.toISOString() : null,
            conflictReason: assignment.conflictReason ?? null,
            replacedByUserId: assignment.replacedByUserId
              ? String(assignment.replacedByUserId)
              : null,
            bookingId: assignment.bookingId ? String(assignment.bookingId) : null,
            request: {
              id: request.id,
              title: request.title,
              startDate: request.startDate,
              endDate: request.endDate,
              startTime: request.startTime,
              endTime: request.endTime,
              location: request.location,
              wage: request.wage,
            },
          },
        ];
      });
      res.json(successEnvelope(items, getRequestId(res)));
    }),
  );

  return router;
}
