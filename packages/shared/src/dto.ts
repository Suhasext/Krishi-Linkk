import type {
  ApplicationSource,
  ApplicationStatus,
  BookingStatus,
  ContactMethod,
  GroupAssignmentStatus,
  LanguageCode,
  Locale,
  NotificationType,
  Proficiency,
  ReportCategory,
  ReportStatus,
  RequestKind,
  RequestStatus,
  Role,
  Transport,
  UserStatus,
  WageUnit,
} from './enums';
import type { MessageKey } from './i18n';

/** Locations returned to clients never include latitude or longitude. */
export interface PublicLocation {
  district: string;
  place: string | null;
  village: string | null;
}

export interface UserDto {
  id: string;
  role: Role;
  name: string;
  email: string | null;
  phone: string | null;
  preferredLanguage: Locale;
  status: UserStatus;
  isAdultConfirmed: boolean;
  adultConsentAt: string | null;
  searchRadiusKm: number;
  profileComplete: boolean;
  hasLocation: boolean;
  safetyAcknowledgedAt: string | null;
  isDemo: boolean;
}

export interface WorkerProfileDto {
  skills: { cropId: string; taskId: string; proficiency: Proficiency }[];
  homeArea: PublicLocation | null;
  searchRadiusKm: number;
  languages: LanguageCode[];
  availability: { startDate: string; endDate: string; startTime: string; endTime: string }[];
  wagePreference: { amount: number; unit: WageUnit } | null;
  transport: Transport;
  profileComplete: boolean;
  hasLocation: boolean;
  safetyAcknowledgedAt: string | null;
}

export interface FarmProfileDto {
  farmName: string;
  crops: string[];
  location: PublicLocation | null;
  hasLocation: boolean;
  searchRadiusKm: number;
  preferredContact: ContactMethod;
}

export interface CoordinatorProfileDto {
  organizationName: string;
  baseLocation: PublicLocation | null;
  hasLocation: boolean;
  searchRadiusKm: number;
}

export type ProfileDto = WorkerProfileDto | FarmProfileDto | CoordinatorProfileDto;

export interface WorkRequestDto {
  id: string;
  ownerUserId: string;
  ownerName: string;
  coordinatorUserId: string | null;
  kind: RequestKind;
  status: RequestStatus;
  cropId: string | null;
  taskId: string | null;
  title: string;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
  timezone: string;
  location: PublicLocation | null;
  hasLocation: boolean;
  searchRadiusKm: number | null;
  effectiveRadiusKm: number;
  headcountRequired: number | null;
  filledCount: number;
  openSlots: number;
  wage: { amount: number; currency: string; unit: WageUnit } | null;
  siteNotes: string | null;
  safetyNotes: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  /** Rounded to the nearest km. Present on worker-side results only. */
  distanceKm?: number;
  /** The caller's own application state, when they have one. */
  myApplicationStatus?: ApplicationStatus | null;
}

export interface RequestListDto {
  items: WorkRequestDto[];
  /** True when the caller has no usable location, so radius results cannot be computed. */
  needsLocation: boolean;
  radiusKm: number | null;
}

export interface ScoreFactorDto {
  factor: 'skill' | 'distance' | 'availability' | 'wage' | 'language' | 'completeness';
  points: number;
  max: number;
  detailKey: MessageKey;
  params?: Record<string, string | number>;
}

export interface MatchDto {
  workerUserId: string;
  name: string;
  score: number;
  distanceKm: number;
  effectiveRadiusKm: number;
  factors: ScoreFactorDto[];
  languages: LanguageCode[];
  transport: Transport;
  proficiency: Proficiency | null;
  /** Set when this worker already has an application or invitation for the request. */
  applicationId: string | null;
  applicationStatus: ApplicationStatus | null;
}

export interface MatchListDto {
  items: MatchDto[];
  radiusKm: number;
  needsLocation: boolean;
}

export interface ApplicationDto {
  id: string;
  requestId: string;
  workerUserId: string;
  workerName: string | null;
  source: ApplicationSource;
  status: ApplicationStatus;
  message: string | null;
  respondedAt: string | null;
  createdAt: string;
  request?: Pick<
    WorkRequestDto,
    | 'id'
    | 'title'
    | 'cropId'
    | 'taskId'
    | 'startDate'
    | 'endDate'
    | 'startTime'
    | 'endTime'
    | 'location'
    | 'wage'
    | 'status'
    | 'ownerName'
  >;
  languages?: LanguageCode[];
  distanceKm?: number;
  bookingId?: string | null;
}

export interface BookingDto {
  id: string;
  requestId: string;
  workerUserId: string;
  workerName: string | null;
  applicationId: string;
  status: BookingStatus;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  title: string;
  cropId: string;
  taskId: string;
  location: PublicLocation | null;
  wage: { amount: number; currency: string; unit: WageUnit } | null;
  cancellationReason: string | null;
  createdAt: string;
  /** True when this response replays an earlier call with the same idempotency key. */
  replayed?: boolean;
}

export interface GroupAssignmentDto {
  id: string;
  requestId: string;
  workerUserId: string;
  workerName: string | null;
  status: GroupAssignmentStatus;
  consentAt: string | null;
  conflictReason: string | null;
  replacedByUserId: string | null;
  bookingId: string | null;
  request?: Pick<
    WorkRequestDto,
    'id' | 'title' | 'startDate' | 'endDate' | 'startTime' | 'endTime' | 'location' | 'wage'
  >;
}

export interface GroupCountsDto {
  required: number;
  proposed: number;
  accepted: number;
  confirmed: number;
  conflict: number;
}

export interface GroupRequestDto {
  request: WorkRequestDto;
  counts: GroupCountsDto;
  assignments: GroupAssignmentDto[];
}

export interface NotificationDto {
  id: string;
  type: NotificationType;
  messageKey: MessageKey;
  data: Record<string, string | number> | null;
  relatedRequestId: string | null;
  relatedBookingId: string | null;
  read: boolean;
  createdAt: string;
}

export interface ReportDto {
  id: string;
  reporterUserId: string;
  category: ReportCategory;
  description: string;
  relatedRequestId: string | null;
  status: ReportStatus;
  resolutionNote: string | null;
  createdAt: string;
}

export interface AuditEventDto {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  createdAt: string;
}

export interface TaxonomyDto {
  id: string;
  kind: 'CROP' | 'TASK' | 'DISTRICT';
  key: string;
  active: boolean;
}

export interface AuthResultDto {
  accessToken: string;
  user: UserDto;
}

export interface SettingsDto {
  searchRadiusKm: number;
  defaultSearchRadiusKm: number;
  maxSearchRadiusKm: number;
}
