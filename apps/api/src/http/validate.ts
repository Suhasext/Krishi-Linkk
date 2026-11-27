import type { RequestHandler } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import type { FieldErrorDetail } from '@krishilink/shared';
import { AppError } from './envelope';

interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function toFieldErrors(error: ZodError, prefix: string): FieldErrorDetail[] {
  return error.issues.map((issue) => ({
    path: [prefix, ...issue.path].join('.'),
    messageKey: issue.message,
    code: issue.code,
  }));
}

/** Validates body, query and params with Zod and replaces them with the parsed values. */
export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    const details: FieldErrorDetail[] = [];

    for (const part of ['body', 'query', 'params'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part]);
      if (result.success) {
        // Parsed output replaces the raw input so handlers only see validated data.
        (req as unknown as Record<string, unknown>)[part] = result.data;
      } else {
        details.push(...toFieldErrors(result.error, part));
      }
    }

    if (details.length > 0) return next(new AppError('VALIDATION_ERROR', details));
    next();
  };
}
