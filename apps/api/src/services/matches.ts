import type { Types } from 'mongoose';
import type { LanguageCode, Locale, MatchDto, Proficiency } from '@krishilink/shared';
import { toWorkInterval } from '@krishilink/shared';
import type { AppConfig } from '../config';
import { hasCoordinates, roundDistanceKm } from '../matching/geo';
import {
  compareMatches,
  evaluateCandidate,
  type Evaluation,
  type MatchRequest,
  type MatchWorker,
  type RankedMatch,
} from '../matching/score';
import { Application, Booking, GroupAssignment } from '../models/booking';
import { WorkerProfile, type WorkerProfileDoc } from '../models/profiles';
import { User } from '../models/user';
import type { WorkRequestDoc } from '../models/work-request';
import { requestRadiusKm } from './access';

type RequestLike = WorkRequestDoc & { _id: Types.ObjectId };

const PROFICIENCY_RANK: Record<Proficiency, number> = {
  BEGINNER: 1,
  INTERMEDIATE: 2,
  EXPERIENCED: 3,
};

export async function toMatchRequest(
  request: RequestLike,
  config: AppConfig,
): Promise<MatchRequest | null> {
  if (
    !request.cropId ||
    !request.taskId ||
    !request.startDate ||
    !request.endDate ||
    !request.startTime ||
    !request.endTime ||
    !request.wage?.amount ||
    !request.wage.unit ||
    !hasCoordinates(request.location)
  ) {
    return null;
  }
  const owner = await User.findById(request.ownerUserId).select('preferredLanguage');
  return {
    cropId: request.cropId,
    taskId: request.taskId,
    startDate: request.startDate,
    endDate: request.endDate,
    startTime: request.startTime,
    endTime: request.endTime,
    wage: { amount: request.wage.amount, unit: request.wage.unit },
    location: { lat: request.location.lat, lng: request.location.lng },
    searchRadiusKm: await requestRadiusKm(request, config),
    ownerLocale: (owner?.preferredLanguage ?? 'kn-IN') as Locale,
  };
}

export function toMatchWorker(
  profile: WorkerProfileDoc & { _id: Types.ObjectId },
  createdAt: Date,
): MatchWorker {
  return {
    userId: String(profile.userId),
    createdAt,
    skills: profile.skills.map((skill) => ({
      cropId: skill.cropId,
      taskId: skill.taskId,
      proficiency: skill.proficiency,
    })),
    homeArea: profile.homeArea,
    searchRadiusKm: profile.searchRadiusKm,
    languages: [...profile.languages] as LanguageCode[],
    availability: profile.availability.map((entry) => ({
      startDate: entry.startDate,
      endDate: entry.endDate,
      startTime: entry.startTime,
      endTime: entry.endTime,
    })),
    wagePreference:
      profile.wagePreference?.amount && profile.wagePreference.unit
        ? { amount: profile.wagePreference.amount, unit: profile.wagePreference.unit }
        : null,
    transport: profile.transport,
  };
}

function bestProficiency(worker: MatchWorker, request: MatchRequest): Proficiency | null {
  let best: Proficiency | null = null;
  for (const skill of worker.skills) {
    if (skill.cropId !== request.cropId && skill.taskId !== request.taskId) continue;
    if (!best || PROFICIENCY_RANK[skill.proficiency] > PROFICIENCY_RANK[best])
      best = skill.proficiency;
  }
  return best;
}

async function hasOverlappingConfirmedBooking(
  workerIds: (Types.ObjectId | string)[],
  request: RequestLike,
): Promise<Set<string>> {
  const interval =
    request.interval?.start && request.interval.end
      ? { start: request.interval.start, end: request.interval.end }
      : toWorkInterval({
          startDate: request.startDate ?? '',
          endDate: request.endDate ?? '',
          startTime: request.startTime ?? '',
          endTime: request.endTime ?? '',
        });
  // existing.start < newEnd AND existing.end > newStart
  const bookings = await Booking.find({
    workerUserId: { $in: workerIds },
    status: 'CONFIRMED',
    'interval.start': { $lt: interval.end },
    'interval.end': { $gt: interval.start },
  }).select('workerUserId');
  return new Set(bookings.map((booking) => String(booking.workerUserId)));
}

export interface MatchResult {
  items: MatchDto[];
  radiusKm: number;
  needsLocation: boolean;
}

/**
 * Owner-side matches. Filters first (active, adult consent, complete profile, skill, availability,
 * mutual radius, no overlapping booking, no existing assignment), then scores and sorts.
 * `radiusOverrideKm` is a per-search override and is never persisted.
 */
export async function findMatches(
  request: RequestLike,
  config: AppConfig,
  radiusOverrideKm?: number,
): Promise<MatchResult> {
  const matchRequest = await toMatchRequest(request, config);
  const radiusKm = radiusOverrideKm ?? (await requestRadiusKm(request, config));
  if (!matchRequest) return { items: [], radiusKm, needsLocation: true };

  const profiles = await WorkerProfile.find({ profileComplete: true });
  const users = await User.find({
    _id: { $in: profiles.map((profile) => profile.userId) },
    role: 'WORKER',
    status: 'ACTIVE',
    isAdultConfirmed: true,
  }).select('name createdAt');
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const candidates = profiles.filter((profile) => userById.has(String(profile.userId)));
  const candidateIds = candidates.map((profile) => profile.userId);

  const [busy, bookedHere, applications, assignments] = await Promise.all([
    hasOverlappingConfirmedBooking(candidateIds, request),
    Booking.find({ requestId: request._id, status: { $in: ['CONFIRMED', 'OFFERED'] } }).select(
      'workerUserId',
    ),
    Application.find({ requestId: request._id, workerUserId: { $in: candidateIds } }),
    GroupAssignment.find({
      requestId: request._id,
      status: { $in: ['PROPOSED', 'WORKER_ACCEPTED', 'CONFIRMED'] },
    }).select('workerUserId'),
  ]);

  const excluded = new Set<string>([
    ...busy,
    ...bookedHere.map((booking) => String(booking.workerUserId)),
    ...assignments.map((assignment) => String(assignment.workerUserId)),
    ...applications
      .filter((application) => application.status === 'ACCEPTED')
      .map((application) => String(application.workerUserId)),
  ]);
  const applicationByWorker = new Map(applications.map((a) => [String(a.workerUserId), a]));

  const ranked: (RankedMatch & { evaluation: Extract<Evaluation, { eligible: true }> })[] = [];
  for (const profile of candidates) {
    const workerId = String(profile.userId);
    if (excluded.has(workerId)) continue;
    const user = userById.get(workerId);
    if (!user) continue;
    const worker = toMatchWorker(profile, user.createdAt);
    const evaluation = evaluateCandidate(matchRequest, worker, radiusOverrideKm);
    if (!evaluation.eligible) continue;
    ranked.push({ worker, score: evaluation.score, distanceKm: evaluation.distanceKm, evaluation });
  }
  ranked.sort(compareMatches);

  const items: MatchDto[] = ranked.map(({ worker, evaluation }) => {
    const application = applicationByWorker.get(worker.userId);
    return {
      workerUserId: worker.userId,
      name: userById.get(worker.userId)?.name ?? '',
      score: evaluation.score,
      distanceKm: roundDistanceKm(evaluation.distanceKm),
      effectiveRadiusKm: evaluation.effectiveRadiusKm,
      factors: evaluation.factors,
      languages: worker.languages,
      transport: worker.transport,
      proficiency: bestProficiency(worker, matchRequest),
      applicationId: application ? String(application._id) : null,
      applicationStatus: application?.status ?? null,
    };
  });
  return { items, radiusKm, needsLocation: false };
}

export type WorkerCheck =
  | { eligible: true; evaluation: Extract<Evaluation, { eligible: true }> }
  | { eligible: false; reason: string };

/** Server-side eligibility for one worker: used before inviting or proposing. */
export async function checkWorkerEligibility(
  request: RequestLike,
  workerUserId: string,
  config: AppConfig,
): Promise<WorkerCheck> {
  const [user, profile] = await Promise.all([
    User.findById(workerUserId),
    WorkerProfile.findOne({ userId: workerUserId }),
  ]);
  if (!user || user.role !== 'WORKER' || user.status !== 'ACTIVE') {
    return { eligible: false, reason: 'NOT_ACTIVE' };
  }
  if (!user.isAdultConfirmed) return { eligible: false, reason: 'NO_ADULT_CONSENT' };
  if (!profile?.profileComplete) return { eligible: false, reason: 'PROFILE_INCOMPLETE' };

  const matchRequest = await toMatchRequest(request, config);
  if (!matchRequest) return { eligible: false, reason: 'REQUEST_INCOMPLETE' };

  const evaluation = evaluateCandidate(matchRequest, toMatchWorker(profile, user.createdAt));
  if (!evaluation.eligible) return { eligible: false, reason: evaluation.reason };

  const busy = await hasOverlappingConfirmedBooking([user._id], request);
  if (busy.has(String(user._id))) return { eligible: false, reason: 'SCHEDULE_CONFLICT' };
  return { eligible: true, evaluation };
}
