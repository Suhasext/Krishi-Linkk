import { z } from 'zod';

/**
 * Zod's default messages are English prose. This map turns the remaining defaults into
 * translatable message keys. Messages set on a schema (for example `validation.radius.range`)
 * take priority over this map.
 */
export const keyedErrorMap: z.ZodErrorMap = (issue, ctx) => {
  if (issue.code === z.ZodIssueCode.invalid_type && issue.received === 'undefined') {
    return { message: 'validation.required' };
  }
  if (issue.code === z.ZodIssueCode.custom && issue.message) return { message: issue.message };
  if (issue.code === z.ZodIssueCode.too_small || issue.code === z.ZodIssueCode.too_big) {
    return { message: 'validation.range' };
  }
  if (ctx.defaultError.startsWith('validation.')) return { message: ctx.defaultError };
  return { message: 'validation.invalid' };
};

export function installKeyedErrorMap(): void {
  z.setErrorMap(keyedErrorMap);
}
