import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { Logger } from 'pino';
import { AppError, errorEnvelope } from './envelope';
import { getRequestId } from './request-id';
import { toFieldErrors } from './validate';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json(errorEnvelope('NOT_FOUND', null, getRequestId(res)));
};

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  // Express identifies error middleware by its four-argument signature.
  return (err, _req, res, next) => {
    if (res.headersSent) return next(err);
    const requestId = getRequestId(res);

    if (err instanceof AppError) {
      return res.status(err.status).json(errorEnvelope(err.code, err.details, requestId));
    }
    if (err instanceof ZodError) {
      const details = toFieldErrors(err, 'body');
      return res.status(400).json(errorEnvelope('VALIDATION_ERROR', details, requestId));
    }
    if (isMalformedJson(err)) {
      const details = [{ path: 'body', messageKey: 'validation.required', code: 'invalid_json' }];
      return res.status(400).json(errorEnvelope('VALIDATION_ERROR', details, requestId));
    }

    logger.error({ err, requestId }, 'Unhandled error');
    return res.status(500).json(errorEnvelope('INTERNAL_ERROR', null, requestId));
  };
}

function isMalformedJson(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type: unknown }).type === 'entity.parse.failed'
  );
}
