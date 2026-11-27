import type { Types } from 'mongoose';
import type {
  ApplicationDto,
  AuditEventDto,
  BookingDto,
  CoordinatorProfileDto,
  FarmProfileDto,
  NotificationDto,
  ReportDto,
  UserDto,
  WorkRequestDto,
  WorkerProfileDto,
  TaxonomyDto,
  MessageKey,
} from '@krishilink/shared';
import { hasCoordinates } from '../matching/geo';
import type { ApplicationDoc, BookingDoc } from '../models/booking';
import type { AuditEventDoc, NotificationDoc, ReportDoc } from '../models/misc';
import type { CoordinatorProfileDoc, FarmProfileDoc, WorkerProfileDoc } from '../models/profiles';
import type { TaxonomyDoc } from '../models/taxonomy';
import type { UserDoc } from '../models/user';
import type { WorkRequestDoc } from '../models/work-request';
import { publicLocation } from './location';
import { isCoordinatorProfileComplete } from './profiles';

type WithId<T> = T & { _id: Types.ObjectId; createdAt?: Date; updatedAt?: Date };

const iso = (date: Date | null | undefined): string | null => (date ? date.toISOString() : null);
const id = (value: Types.ObjectId | string | null | undefined): string | null =>
  value ? String(value) : null;

export type AnyProfileDoc =
  WithId<WorkerProfileDoc> | WithId<FarmProfileDoc> | WithId<CoordinatorProfileDoc>;

export function userDto(
  user: WithId<UserDoc>,
  profile: AnyProfileDoc | null,
  defaultRadiusKm: number,
): UserDto {
  let profileComplete = user.role === 'ADMIN';
  let hasLocation = false;
  let safetyAcknowledgedAt: Date | null | undefined = null;
  let searchRadiusKm = defaultRadiusKm;

  if (profile) {
    searchRadiusKm = profile.searchRadiusKm;
    if ('skills' in profile) {
      profileComplete = profile.profileComplete;
      hasLocation = hasCoordinates(profile.homeArea);
      safetyAcknowledgedAt = profile.safetyAcknowledgedAt;
    } else if ('organizationName' in profile) {
      profileComplete = isCoordinatorProfileComplete(profile);
      hasLocation = hasCoordinates(profile.baseLocation);
    } else if ('farmName' in profile) {
      profileComplete = !!profile.farmName;
      hasLocation = hasCoordinates(profile.location);
    }
  }

  return {
    id: String(user._id),
    role: user.role,
    name: user.name,
    email: user.email ?? null,
    phone: user.phone ?? null,
    preferredLanguage: user.preferredLanguage,
    status: user.status,
    isAdultConfirmed: user.isAdultConfirmed,
    adultConsentAt: iso(user.adultConsentAt),
    searchRadiusKm,
    profileComplete,
    hasLocation,
    safetyAcknowledgedAt: iso(safetyAcknowledgedAt),
    isDemo: user.isDemo,
  };
}

export function workerProfileDto(profile: WithId<WorkerProfileDoc>): WorkerProfileDto {
  return {
    skills: profile.skills.map((skill) => ({
      cropId: skill.cropId,
      taskId: skill.taskId,
      proficiency: skill.proficiency,
    })),
    homeArea: publicLocation(profile.homeArea),
    searchRadiusKm: profile.searchRadiusKm,
    languages: [...profile.languages],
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
    profileComplete: profile.profileComplete,
    hasLocation: hasCoordinates(profile.homeArea),
    safetyAcknowledgedAt: iso(profile.safetyAcknowledgedAt),
  };
}

export function farmProfileDto(profile: WithId<FarmProfileDoc>): FarmProfileDto {
  return {
    farmName: profile.farmName ?? '',
    crops: [...profile.crops],
    location: publicLocation(profile.location),
    hasLocation: hasCoordinates(profile.location),
    searchRadiusKm: profile.searchRadiusKm,
    preferredContact: profile.preferredContact,
  };
}

export function coordinatorProfileDto(
  profile: WithId<CoordinatorProfileDoc>,
): CoordinatorProfileDto {
  return {
    organizationName: profile.organizationName ?? '',
    baseLocation: publicLocation(profile.baseLocation),
    hasLocation: hasCoordinates(profile.baseLocation),
    searchRadiusKm: profile.searchRadiusKm,
  };
}

interface RequestContext {
  ownerName: string;
  effectiveRadiusKm: number;
  distanceKm?: number;
  myApplicationStatus?: WorkRequestDto['myApplicationStatus'];
}

export function requestDto(
  request: WithId<WorkRequestDoc>,
  context: RequestContext,
): WorkRequestDto {
  const wage =
    request.wage?.amount && request.wage.unit
      ? { amount: request.wage.amount, currency: request.wage.currency, unit: request.wage.unit }
      : null;
  const headcount = request.headcountRequired ?? null;
  return {
    id: String(request._id),
    ownerUserId: String(request.ownerUserId),
    ownerName: context.ownerName,
    coordinatorUserId: id(request.coordinatorUserId),
    kind: request.kind,
    status: request.status,
    cropId: request.cropId ?? null,
    taskId: request.taskId ?? null,
    title: request.title,
    description: request.description ?? null,
    startDate: request.startDate ?? null,
    endDate: request.endDate ?? null,
    startTime: request.startTime ?? null,
    endTime: request.endTime ?? null,
    timezone: request.timezone,
    location: publicLocation(request.location),
    hasLocation: hasCoordinates(request.location),
    searchRadiusKm: request.searchRadiusKm ?? null,
    effectiveRadiusKm: context.effectiveRadiusKm,
    headcountRequired: headcount,
    filledCount: request.filledCount,
    openSlots: headcount === null ? 0 : Math.max(0, headcount - request.filledCount),
    wage,
    siteNotes: request.siteNotes ?? null,
    safetyNotes: request.safetyNotes ?? null,
    version: request.version,
    createdAt: iso(request.createdAt) ?? '',
    updatedAt: iso(request.updatedAt) ?? '',
    ...(context.distanceKm !== undefined ? { distanceKm: context.distanceKm } : {}),
    ...(context.myApplicationStatus !== undefined
      ? { myApplicationStatus: context.myApplicationStatus }
      : {}),
  };
}

export function applicationDto(
  application: WithId<ApplicationDoc>,
  extras: Partial<
    Pick<ApplicationDto, 'workerName' | 'request' | 'languages' | 'distanceKm' | 'bookingId'>
  > = {},
): ApplicationDto {
  return {
    id: String(application._id),
    requestId: String(application.requestId),
    workerUserId: String(application.workerUserId),
    workerName: extras.workerName ?? null,
    source: application.source,
    status: application.status,
    message: application.message ?? null,
    respondedAt: iso(application.respondedAt),
    createdAt: iso(application.createdAt) ?? '',
    ...(extras.request ? { request: extras.request } : {}),
    ...(extras.languages ? { languages: extras.languages } : {}),
    ...(extras.distanceKm !== undefined ? { distanceKm: extras.distanceKm } : {}),
    ...(extras.bookingId !== undefined ? { bookingId: extras.bookingId } : {}),
  };
}

export function bookingDto(
  booking: WithId<BookingDoc>,
  workerName: string | null = null,
): BookingDto {
  const { snapshot } = booking;
  return {
    id: String(booking._id),
    requestId: String(booking.requestId),
    workerUserId: String(booking.workerUserId),
    workerName,
    applicationId: String(booking.applicationId),
    status: booking.status,
    startDate: snapshot.startDate ?? '',
    endDate: snapshot.endDate ?? '',
    startTime: snapshot.startTime ?? '',
    endTime: snapshot.endTime ?? '',
    title: snapshot.title ?? '',
    cropId: snapshot.cropId ?? '',
    taskId: snapshot.taskId ?? '',
    location: publicLocation(snapshot.location),
    wage:
      snapshot.wage?.amount && snapshot.wage.unit
        ? {
            amount: snapshot.wage.amount,
            currency: snapshot.wage.currency ?? 'INR',
            unit: snapshot.wage.unit as NonNullable<BookingDto['wage']>['unit'],
          }
        : null,
    cancellationReason: booking.cancellationReason ?? null,
    createdAt: iso(booking.createdAt) ?? '',
  };
}

export function notificationDto(notification: WithId<NotificationDoc>): NotificationDto {
  return {
    id: String(notification._id),
    type: notification.type,
    messageKey: notification.messageKey as MessageKey,
    data: (notification.data as Record<string, string | number> | undefined) ?? null,
    relatedRequestId: id(notification.relatedRequestId),
    relatedBookingId: id(notification.relatedBookingId),
    read: notification.read,
    createdAt: iso(notification.createdAt) ?? '',
  };
}

export function reportDto(report: WithId<ReportDoc>): ReportDto {
  return {
    id: String(report._id),
    reporterUserId: String(report.reporterUserId),
    category: report.category,
    description: report.description,
    relatedRequestId: id(report.relatedRequestId),
    status: report.status,
    resolutionNote: report.resolutionNote ?? null,
    createdAt: iso(report.createdAt) ?? '',
  };
}

export function auditDto(event: WithId<AuditEventDoc>): AuditEventDto {
  return {
    id: String(event._id),
    actorUserId: id(event.actorUserId),
    action: event.action,
    entityType: event.entityType,
    entityId: event.entityId,
    before: event.before ?? null,
    after: event.after ?? null,
    createdAt: iso(event.createdAt) ?? '',
  };
}

export function taxonomyDto(entry: WithId<TaxonomyDoc>): TaxonomyDto {
  return { id: String(entry._id), kind: entry.kind, key: entry.key, active: entry.active };
}
