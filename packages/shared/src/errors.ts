import type { MessageKey } from './i18n';

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'CAPACITY_FULL',
  'SCHEDULE_CONFLICT',
  'REQUEST_STATE_CHANGED',
  'DUPLICATE_BOOKING',
  'ACCOUNT_SUSPENDED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_MESSAGE_KEYS: Record<ErrorCode, MessageKey> = {
  VALIDATION_ERROR: 'error.validation',
  UNAUTHENTICATED: 'error.unauthenticated',
  FORBIDDEN: 'error.forbidden',
  NOT_FOUND: 'error.notFound',
  RATE_LIMITED: 'error.rateLimited',
  INTERNAL_ERROR: 'error.internal',
  CAPACITY_FULL: 'error.capacityFull',
  SCHEDULE_CONFLICT: 'error.scheduleConflict',
  REQUEST_STATE_CHANGED: 'error.requestStateChanged',
  DUPLICATE_BOOKING: 'error.duplicateBooking',
  ACCOUNT_SUSPENDED: 'error.accountSuspended',
};

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
  CAPACITY_FULL: 409,
  SCHEDULE_CONFLICT: 409,
  REQUEST_STATE_CHANGED: 409,
  DUPLICATE_BOOKING: 409,
  ACCOUNT_SUSPENDED: 403,
};

export interface FieldErrorDetail {
  path: string;
  messageKey: string;
  code: string;
}

export interface ApiErrorBody {
  code: ErrorCode;
  messageKey: MessageKey;
  details: unknown;
}

export interface ApiMeta {
  requestId: string;
}

export interface ApiSuccess<T> {
  data: T;
  error: null;
  meta: ApiMeta;
}

export interface ApiFailure {
  data: null;
  error: ApiErrorBody;
  meta: ApiMeta;
}

export type ApiEnvelope<T> = ApiSuccess<T> | ApiFailure;
