import type { Types } from 'mongoose';
import type { GroupAssignmentDto, GroupCountsDto } from '@krishilink/shared';
import type { AppConfig } from '../config';
import { AppError } from '../http/envelope';
import { Application, GroupAssignment } from '../models/booking';
import type { UserDoc } from '../models/user';
import { User } from '../models/user';
import { assertManager, loadRequest, type RequestDocument } from './access';
import { notify, recordAudit } from './audit';
import { confirmBooking } from './bookings';
import { assertCoordinatorReady, assertWorkerReady } from './gates';
import { checkWorkerEligibility } from './matches';

type Actor = Pick<UserDoc, 'role' | 'name' | 'isAdultConfirmed'> & { _id: Types.ObjectId };

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

function assertGroupRequest(request: RequestDocument): void {
  if (request.kind !== 'GROUP') throw new AppError('NOT_FOUND');
}

export async function proposeAssignment(
  request: RequestDocument,
  coordinator: Actor,
  workerUserId: string,
  config: AppConfig,
  httpRequestId: string,
) {
  assertGroupRequest(request);
  assertManager(coordinator, request);
  await assertCoordinatorReady(coordinator);
  if (request.status !== 'PUBLISHED') {
    throw new AppError('REQUEST_STATE_CHANGED', { requestStatus: request.status });
  }

  const check = await checkWorkerEligibility(request, workerUserId, config);
  // A schedule clash is recorded as a visible CONFLICT. Any other failure blocks the proposal.
  if (!check.eligible && check.reason !== 'SCHEDULE_CONFLICT') {
    throw new AppError('FORBIDDEN', { reason: 'NOT_ELIGIBLE', detail: check.reason });
  }
  const conflict = !check.eligible;

  let assignment;
  try {
    assignment = await GroupAssignment.create({
      requestId: request._id,
      workerUserId,
      coordinatorUserId: coordinator._id,
      status: conflict ? 'CONFLICT' : 'PROPOSED',
      conflictReason: conflict ? 'SCHEDULE_CONFLICT' : undefined,
    });
  } catch (error) {
    if (isDuplicateKey(error))
      throw new AppError('DUPLICATE_BOOKING', { reason: 'ASSIGNMENT_EXISTS' });
    throw error;
  }

  await notify({
    recipientUserId: conflict ? coordinator._id : workerUserId,
    type: conflict ? 'ASSIGNMENT_CONFLICT' : 'INVITATION_RECEIVED',
    messageKey: conflict ? 'notify.assignmentConflict' : 'notify.assignmentProposed',
    data: { title: request.title },
    relatedRequestId: request._id,
  });
  await recordAudit({
    actorUserId: coordinator._id,
    action: conflict ? 'ASSIGNMENT_CONFLICT' : 'ASSIGNMENT_PROPOSED',
    entityType: 'GroupAssignment',
    entityId: assignment._id,
    httpRequestId,
    after: { requestId: request._id, workerUserId, status: assignment.status },
  });
  return assignment;
}

/** The worker answers a proposal. Accepting records consent and creates the accepted application. */
export async function respondToAssignment(
  assignmentId: string,
  worker: Actor,
  action: 'ACCEPT' | 'DECLINE',
  httpRequestId: string,
) {
  const assignment = await GroupAssignment.findById(assignmentId);
  if (!assignment) throw new AppError('NOT_FOUND');
  if (String(assignment.workerUserId) !== String(worker._id)) {
    throw new AppError('FORBIDDEN', { reason: 'NOT_OWNER' });
  }

  if (action === 'ACCEPT') await assertWorkerReady(worker, { requireSafety: true });

  const nextStatus = action === 'ACCEPT' ? 'WORKER_ACCEPTED' : 'DECLINED';
  const updated = await GroupAssignment.findOneAndUpdate(
    { _id: assignment._id, status: 'PROPOSED' },
    { status: nextStatus, ...(action === 'ACCEPT' ? { consentAt: new Date() } : {}) },
    { new: true },
  );
  if (!updated)
    throw new AppError('REQUEST_STATE_CHANGED', { assignmentStatus: assignment.status });

  if (action === 'ACCEPT') {
    const application = await Application.findOneAndUpdate(
      { requestId: assignment.requestId, workerUserId: worker._id },
      {
        $setOnInsert: {
          source: 'COORDINATOR_PROPOSED',
          invitedByUserId: assignment.coordinatorUserId,
        },
        status: 'ACCEPTED',
        respondedAt: new Date(),
      },
      { upsert: true, new: true },
    );
    updated.applicationId = application._id;
    await updated.save();
  }

  await notify({
    recipientUserId: assignment.coordinatorUserId,
    type: action === 'ACCEPT' ? 'INVITATION_ACCEPTED' : 'INVITATION_DECLINED',
    messageKey: action === 'ACCEPT' ? 'notify.invitationAccepted' : 'notify.invitationDeclined',
    data: { title: '', worker: worker.name },
    relatedRequestId: assignment.requestId,
  });
  await recordAudit({
    actorUserId: worker._id,
    action: `ASSIGNMENT_${nextStatus}`,
    entityType: 'GroupAssignment',
    entityId: assignment._id,
    httpRequestId,
    before: { status: 'PROPOSED' },
    after: { status: nextStatus },
  });
  return updated;
}

/** Coordinator replaces a declined, conflicting, cancelled or still-pending worker with another. */
export async function replaceAssignment(
  assignmentId: string,
  coordinator: Actor,
  replacementWorkerUserId: string,
  config: AppConfig,
  httpRequestId: string,
) {
  const old = await GroupAssignment.findById(assignmentId);
  if (!old) throw new AppError('NOT_FOUND');
  const request = await loadRequest(String(old.requestId));
  assertManager(coordinator, request);

  const replaceable = ['PROPOSED', 'DECLINED', 'CONFLICT', 'CANCELLED'];
  if (!replaceable.includes(old.status)) {
    throw new AppError('REQUEST_STATE_CHANGED', { assignmentStatus: old.status });
  }

  const created = await proposeAssignment(
    request,
    coordinator,
    replacementWorkerUserId,
    config,
    httpRequestId,
  );
  if (old.status === 'PROPOSED') old.status = 'DECLINED';
  old.replacedByUserId = created.workerUserId;
  await old.save();
  await recordAudit({
    actorUserId: coordinator._id,
    action: 'ASSIGNMENT_REPLACED',
    entityType: 'GroupAssignment',
    entityId: old._id,
    httpRequestId,
    after: { replacedBy: created.workerUserId },
  });
  return created;
}

export interface ConfirmOutcome {
  assignmentId: string;
  workerUserId: string;
  outcome: 'CONFIRMED' | 'CONFLICT' | 'CAPACITY_FULL' | 'SKIPPED';
  code?: string;
}

/**
 * Confirms worker-accepted assignments through the same transactional booking path as individual
 * requests. The idempotency key makes repeating the call safe.
 */
export async function confirmGroup(
  request: RequestDocument,
  coordinator: Actor,
  assignmentIds: string[] | undefined,
  httpRequestId: string,
): Promise<ConfirmOutcome[]> {
  assertGroupRequest(request);
  assertManager(coordinator, request);
  await assertCoordinatorReady(coordinator);

  const assignments = await GroupAssignment.find({
    requestId: request._id,
    status: { $in: ['WORKER_ACCEPTED', 'CONFIRMED'] },
    ...(assignmentIds ? { _id: { $in: assignmentIds } } : {}),
  }).sort({ createdAt: 1 });

  const outcomes: ConfirmOutcome[] = [];
  let capacityFull = false;

  for (const assignment of assignments) {
    const base = {
      assignmentId: String(assignment._id),
      workerUserId: String(assignment.workerUserId),
    };
    if (!assignment.applicationId) {
      outcomes.push({ ...base, outcome: 'SKIPPED', code: 'NO_APPLICATION' });
      continue;
    }
    if (capacityFull) {
      outcomes.push({ ...base, outcome: 'CAPACITY_FULL', code: 'CAPACITY_FULL' });
      continue;
    }
    try {
      const { booking } = await confirmBooking({
        requestId: String(request._id),
        applicationId: String(assignment.applicationId),
        idempotencyKey: `group-${assignment._id}`,
        actor: coordinator,
        httpRequestId,
      });
      assignment.status = 'CONFIRMED';
      assignment.bookingId = booking._id;
      await assignment.save();
      outcomes.push({ ...base, outcome: 'CONFIRMED' });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      if (error.code === 'SCHEDULE_CONFLICT' || error.code === 'DUPLICATE_BOOKING') {
        assignment.status = 'CONFLICT';
        assignment.conflictReason = error.code;
        await assignment.save();
        await notify({
          recipientUserId: coordinator._id,
          type: 'ASSIGNMENT_CONFLICT',
          messageKey: 'notify.assignmentConflict',
          data: { title: request.title },
          relatedRequestId: request._id,
        });
        outcomes.push({ ...base, outcome: 'CONFLICT', code: error.code });
      } else if (error.code === 'CAPACITY_FULL') {
        capacityFull = true;
        outcomes.push({ ...base, outcome: 'CAPACITY_FULL', code: error.code });
      } else {
        throw error;
      }
    }
  }
  return outcomes;
}

export async function groupSummary(request: RequestDocument): Promise<{
  counts: GroupCountsDto;
  assignments: GroupAssignmentDto[];
}> {
  const assignments = await GroupAssignment.find({ requestId: request._id }).sort({ createdAt: 1 });
  const users = await User.find({ _id: { $in: assignments.map((a) => a.workerUserId) } }).select(
    'name',
  );
  const nameById = new Map(users.map((user) => [String(user._id), user.name]));
  const count = (status: string) => assignments.filter((a) => a.status === status).length;

  return {
    counts: {
      required: request.headcountRequired ?? 0,
      proposed: count('PROPOSED'),
      accepted: count('WORKER_ACCEPTED'),
      confirmed: count('CONFIRMED'),
      conflict: count('CONFLICT'),
    },
    assignments: assignments.map((assignment) => ({
      id: String(assignment._id),
      requestId: String(assignment.requestId),
      workerUserId: String(assignment.workerUserId),
      workerName: nameById.get(String(assignment.workerUserId)) ?? null,
      status: assignment.status,
      consentAt: assignment.consentAt ? assignment.consentAt.toISOString() : null,
      conflictReason: assignment.conflictReason ?? null,
      replacedByUserId: assignment.replacedByUserId ? String(assignment.replacedByUserId) : null,
      bookingId: assignment.bookingId ? String(assignment.bookingId) : null,
    })),
  };
}
