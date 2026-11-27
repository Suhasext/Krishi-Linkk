export const ROLES = ['FARMER', 'WORKER', 'COORDINATOR', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED', 'DELETED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LOCALES = ['kn-IN', 'en-IN'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'kn-IN';
export const FALLBACK_LOCALE: Locale = 'en-IN';

export const REQUEST_KINDS = ['INDIVIDUAL', 'GROUP'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const REQUEST_STATUSES = [
  'DRAFT',
  'PUBLISHED',
  'PAUSED',
  'FILLED',
  'CANCELLED',
  'COMPLETED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const APPLICATION_SOURCES = [
  'WORKER_APPLIED',
  'OWNER_INVITED',
  'COORDINATOR_PROPOSED',
] as const;
export type ApplicationSource = (typeof APPLICATION_SOURCES)[number];

export const APPLICATION_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'CANCELLED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const BOOKING_STATUSES = [
  'OFFERED',
  'CONFIRMED',
  'DECLINED',
  'CANCELLED',
  'COMPLETED',
  'NO_SHOW',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const GROUP_ASSIGNMENT_STATUSES = [
  'PROPOSED',
  'WORKER_ACCEPTED',
  'DECLINED',
  'CONFLICT',
  'CONFIRMED',
  'CANCELLED',
] as const;
export type GroupAssignmentStatus = (typeof GROUP_ASSIGNMENT_STATUSES)[number];

export const WAGE_UNITS = ['PER_DAY', 'PER_HOUR', 'PER_TASK'] as const;
export type WageUnit = (typeof WAGE_UNITS)[number];

export const PROFICIENCIES = ['BEGINNER', 'INTERMEDIATE', 'EXPERIENCED'] as const;
export type Proficiency = (typeof PROFICIENCIES)[number];

export const LANGUAGE_CODES = ['kn', 'en', 'hi', 'te', 'ta'] as const;
export type LanguageCode = (typeof LANGUAGE_CODES)[number];

export const TRANSPORTS = ['NONE', 'OWN', 'SHARED'] as const;
export type Transport = (typeof TRANSPORTS)[number];

export const CONTACT_METHODS = ['PHONE', 'EMAIL', 'IN_APP'] as const;
export type ContactMethod = (typeof CONTACT_METHODS)[number];

export const REPORT_CATEGORIES = [
  'UNSAFE_CONDITIONS',
  'HARASSMENT',
  'WAGE_MISMATCH',
  'IMPERSONATION',
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  'APPLICATION_RECEIVED',
  'INVITATION_RECEIVED',
  'APPLICATION_ACCEPTED',
  'APPLICATION_REJECTED',
  'INVITATION_ACCEPTED',
  'INVITATION_DECLINED',
  'BOOKING_CONFIRMED',
  'BOOKING_CANCELLED',
  'ASSIGNMENT_CONFLICT',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
