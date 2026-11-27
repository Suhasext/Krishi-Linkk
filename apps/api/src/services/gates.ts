import { AppError } from '../http/envelope';
import { CoordinatorProfile, WorkerProfile } from '../models/profiles';
import type { UserDoc } from '../models/user';
import type { Types } from 'mongoose';
import { isCoordinatorProfileComplete } from './profiles';

type Subject = Pick<UserDoc, 'isAdultConfirmed'> & { _id: Types.ObjectId };

/**
 * Worker work actions need adult confirmation, a complete profile and (for accepting work) the
 * first-use safety acknowledgement. The reason is returned in `details` so the UI can guide the user.
 */
export async function assertWorkerReady(user: Subject, options: { requireSafety: boolean }) {
  if (!user.isAdultConfirmed) throw new AppError('FORBIDDEN', { reason: 'ADULT_CONSENT_REQUIRED' });
  const profile = await WorkerProfile.findOne({ userId: user._id });
  if (!profile?.profileComplete) throw new AppError('FORBIDDEN', { reason: 'PROFILE_INCOMPLETE' });
  if (options.requireSafety && !profile.safetyAcknowledgedAt) {
    throw new AppError('FORBIDDEN', { reason: 'SAFETY_ACK_REQUIRED' });
  }
  return profile;
}

export async function assertCoordinatorReady(user: Subject) {
  if (!user.isAdultConfirmed) throw new AppError('FORBIDDEN', { reason: 'ADULT_CONSENT_REQUIRED' });
  const profile = await CoordinatorProfile.findOne({ userId: user._id });
  if (!profile || !isCoordinatorProfileComplete(profile)) {
    throw new AppError('FORBIDDEN', { reason: 'PROFILE_INCOMPLETE' });
  }
  return profile;
}
