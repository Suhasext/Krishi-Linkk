import type { ClientSession, HydratedDocument, Types } from 'mongoose';
import { AppError } from '../http/envelope';
import type { UserDoc } from '../models/user';
import { WorkRequest, type WorkRequestDoc } from '../models/work-request';
import { FarmProfile, CoordinatorProfile } from '../models/profiles';
import { User } from '../models/user';
import type { AppConfig } from '../config';

export type RequestDocument = HydratedDocument<WorkRequestDoc>;
type Actor = Pick<UserDoc, 'role'> & { _id: Types.ObjectId };

export async function loadRequest(id: string, session?: ClientSession): Promise<RequestDocument> {
  const request = await WorkRequest.findById(id).session(session ?? null);
  if (!request) throw new AppError('NOT_FOUND');
  return request;
}

export function isManager(
  actor: Actor,
  request: Pick<WorkRequestDoc, 'ownerUserId' | 'coordinatorUserId'>,
): boolean {
  const actorId = String(actor._id);
  return (
    String(request.ownerUserId) === actorId ||
    (!!request.coordinatorUserId && String(request.coordinatorUserId) === actorId)
  );
}

/** Ownership check. Only the owner or the coordinator of the request may manage it. */
export function assertManager(
  actor: Actor,
  request: Pick<WorkRequestDoc, 'ownerUserId' | 'coordinatorUserId'>,
): void {
  if (!isManager(actor, request)) throw new AppError('FORBIDDEN', { reason: 'NOT_OWNER' });
}

/** Display names for request owners: farm or organization name when set, else the user's name. */
export async function ownerNames(
  ownerIds: (Types.ObjectId | string)[],
): Promise<Map<string, string>> {
  const ids = [...new Set(ownerIds.map(String))];
  const [users, farms, orgs] = await Promise.all([
    User.find({ _id: { $in: ids } }).select('name'),
    FarmProfile.find({ userId: { $in: ids } }).select('userId farmName'),
    CoordinatorProfile.find({ userId: { $in: ids } }).select('userId organizationName'),
  ]);
  const names = new Map<string, string>();
  for (const user of users) names.set(String(user._id), user.name);
  for (const farm of farms) if (farm.farmName) names.set(String(farm.userId), farm.farmName);
  for (const org of orgs)
    if (org.organizationName) names.set(String(org.userId), org.organizationName);
  return names;
}

/** The radius a request searches with: its own override, else its owner's saved radius. */
export async function requestRadiusKm(request: WorkRequestDoc, config: AppConfig): Promise<number> {
  if (request.searchRadiusKm) return request.searchRadiusKm;
  const [farm, org] = await Promise.all([
    FarmProfile.findOne({ userId: request.ownerUserId }).select('searchRadiusKm'),
    CoordinatorProfile.findOne({ userId: request.ownerUserId }).select('searchRadiusKm'),
  ]);
  return farm?.searchRadiusKm ?? org?.searchRadiusKm ?? config.defaultSearchRadiusKm;
}
