import {
  ERROR_HTTP_STATUS,
  ERROR_MESSAGE_KEYS,
  type ApiFailure,
  type ApiSuccess,
  type ErrorCode,
} from '@krishilink/shared';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details: unknown;

  constructor(code: ErrorCode, details: unknown = null) {
    super(code);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_HTTP_STATUS[code];
    this.details = details;
  }
}

export function successEnvelope<T>(data: T, requestId: string): ApiSuccess<T> {
  return { data, error: null, meta: { requestId } };
}

export function errorEnvelope(code: ErrorCode, details: unknown, requestId: string): ApiFailure {
  return {
    data: null,
    error: { code, messageKey: ERROR_MESSAGE_KEYS[code], details },
    meta: { requestId },
  };
}
