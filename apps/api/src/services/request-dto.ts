import type { Types } from 'mongoose';
import type { WorkRequestDto } from '@krishilink/shared';
import type { AppConfig } from '../config';
import { CoordinatorProfile, FarmProfile } from '../models/profiles';
import type { WorkRequestDoc } from '../models/work-request';
import { ownerNames } from './access';
import { requestDto } from './serializers';

type RequestDoc = WorkRequestDoc & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date };

export interface RequestExtras {
  distanceKm?: number;
  myApplicationStatus?: WorkRequestDto['myApplicationStatus'];
}

/** Builds request DTOs in bulk: owner display names and each request's effective radius. */
export async function buildRequestDtos(
  requests: RequestDoc[],
  config: AppConfig,
  extras: Map<string, RequestExtras> = new Map(),
): Promise<WorkRequestDto[]> {
  const ownerIds = requests.map((request) => request.ownerUserId);
  const [names, farms, orgs] = await Promise.all([
    ownerNames(ownerIds),
    FarmProfile.find({ userId: { $in: ownerIds } }).select('userId searchRadiusKm'),
    CoordinatorProfile.find({ userId: { $in: ownerIds } }).select('userId searchRadiusKm'),
  ]);
  const radiusByOwner = new Map<string, number>();
  for (const profile of [...farms, ...orgs]) {
    radiusByOwner.set(String(profile.userId), profile.searchRadiusKm);
  }

  return requests.map((request) =>
    requestDto(request, {
      ownerName: names.get(String(request.ownerUserId)) ?? '',
      effectiveRadiusKm:
        request.searchRadiusKm ??
        radiusByOwner.get(String(request.ownerUserId)) ??
        config.defaultSearchRadiusKm,
      ...extras.get(String(request._id)),
    }),
  );
}
