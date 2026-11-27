import type { HydratedDocument, Types } from 'mongoose';
import type { Role, SettingsInput } from '@krishilink/shared';
import { hasCoordinates } from '../matching/geo';
import {
  CoordinatorProfile,
  FarmProfile,
  WorkerProfile,
  type CoordinatorProfileDoc,
  type FarmProfileDoc,
  type WorkerProfileDoc,
} from '../models/profiles';
import type { AppConfig } from '../config';
import type { UserDoc } from '../models/user';

export type AnyProfile =
  | HydratedDocument<WorkerProfileDoc>
  | HydratedDocument<FarmProfileDoc>
  | HydratedDocument<CoordinatorProfileDoc>;

export function isWorkerProfileComplete(
  profile: Pick<WorkerProfileDoc, 'skills' | 'languages' | 'homeArea'>,
): boolean {
  return (
    profile.skills.length > 0 && profile.languages.length > 0 && hasCoordinates(profile.homeArea)
  );
}

export function isCoordinatorProfileComplete(
  profile: Pick<CoordinatorProfileDoc, 'organizationName' | 'baseLocation'>,
): boolean {
  return !!profile.organizationName && hasCoordinates(profile.baseLocation);
}

/** Every new account starts with the default search radius (15 km unless configured). */
export async function createDefaultProfile(
  userId: Types.ObjectId,
  role: Role,
  config: AppConfig,
): Promise<void> {
  const searchRadiusKm = config.defaultSearchRadiusKm;
  if (role === 'WORKER') await WorkerProfile.create({ userId, searchRadiusKm });
  if (role === 'FARMER') await FarmProfile.create({ userId, searchRadiusKm });
  if (role === 'COORDINATOR') await CoordinatorProfile.create({ userId, searchRadiusKm });
}

export async function loadProfile(userId: Types.ObjectId, role: Role): Promise<AnyProfile | null> {
  if (role === 'WORKER') return WorkerProfile.findOne({ userId });
  if (role === 'FARMER') return FarmProfile.findOne({ userId });
  if (role === 'COORDINATOR') return CoordinatorProfile.findOne({ userId });
  return null;
}

export async function getSearchRadiusKm(
  user: Pick<UserDoc, 'role'> & { _id: Types.ObjectId },
  config: AppConfig,
): Promise<number> {
  const profile = await loadProfile(user._id, user.role);
  return profile && 'searchRadiusKm' in profile
    ? profile.searchRadiusKm
    : config.defaultSearchRadiusKm;
}

export async function saveSearchRadiusKm(
  user: Pick<UserDoc, 'role'> & { _id: Types.ObjectId },
  input: SettingsInput,
): Promise<void> {
  const update = { searchRadiusKm: input.searchRadiusKm };
  if (user.role === 'WORKER') await WorkerProfile.updateOne({ userId: user._id }, update);
  if (user.role === 'FARMER') await FarmProfile.updateOne({ userId: user._id }, update);
  if (user.role === 'COORDINATOR') await CoordinatorProfile.updateOne({ userId: user._id }, update);
}
