import type { ZodError } from 'zod';
import {
  isMessageKey,
  SEARCH_RADIUS_MAX_KM,
  SEARCH_RADIUS_MIN_KM,
  type MessageKey,
  type Translator,
} from '@krishilink/shared';
import { ApiError } from '../api/client';

/** Translates a message key coming from the API or a Zod schema. Unknown keys get a generic message. */
export function translateKey(
  t: Translator,
  key: string,
  params: Record<string, string | number> = {},
): string {
  if (!isMessageKey(key)) return t('validation.invalid');
  const defaults = { min: SEARCH_RADIUS_MIN_KM, max: SEARCH_RADIUS_MAX_KM };
  return t(key as MessageKey, { ...defaults, ...params });
}

const FIELD_PREFIX = /^(body|query|params)\./;

/** Field path (without the body/query prefix) -> first message key, from an API error. */
export function fieldErrorsFromApi(error: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!(error instanceof ApiError) || error.code !== 'VALIDATION_ERROR') return result;
  if (!Array.isArray(error.details)) return result;
  for (const detail of error.details as { path?: string; messageKey?: string }[]) {
    if (!detail.path || !detail.messageKey) continue;
    const path = detail.path.replace(FIELD_PREFIX, '');
    result[path] ??= detail.messageKey;
  }
  return result;
}

/** Field path -> first message key, from a client-side Zod validation. */
export function fieldErrorsFromZod(error: ZodError): Record<string, string> {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.');
    result[path] ??= issue.message;
  }
  return result;
}

const REASON_KEYS: Record<string, MessageKey> = {
  ADULT_CONSENT_REQUIRED: 'reason.adultConsent',
  PROFILE_INCOMPLETE: 'reason.profileIncomplete',
  SAFETY_ACK_REQUIRED: 'reason.safetyAck',
  NOT_ELIGIBLE: 'reason.notEligible',
  CONFIRMED_BOOKINGS_EXIST: 'reason.bookingsExist',
  USE_GROUP_ASSIGNMENT: 'reason.useGroupAssignment',
  NOT_OWNER: 'error.forbidden',
  NOT_PARTICIPANT: 'error.forbidden',
  ROLE: 'error.forbidden',
  APPLICATION_EXISTS: 'reason.applicationExists',
  ASSIGNMENT_EXISTS: 'reason.applicationExists',
  ALREADY_BOOKED: 'error.duplicateBooking',
};

/** A user-facing message for any failed action. Prefers a specific reason over the generic code. */
export function describeError(t: Translator, error: unknown): string {
  if (!(error instanceof ApiError)) return t('error.internal');
  const details = error.details as { reason?: string } | null;
  const reason = details && typeof details === 'object' ? details.reason : undefined;
  const reasonKey = reason ? REASON_KEYS[reason] : undefined;
  if (reasonKey) return t(reasonKey);
  return translateKey(t, error.messageKey);
}

export const isValidationError = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'VALIDATION_ERROR';

/** Human label for an audit action such as REQUEST_PUBLISHED. Unknown actions show as-is. */
export function auditLabel(t: Translator, action: string): string {
  const key = `audit.${action}`;
  return isMessageKey(key) ? t(key) : action;
}
