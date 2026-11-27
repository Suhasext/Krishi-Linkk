import { z } from 'zod';

/** Strips HTML tags, angle brackets and control characters (keeps newlines and tabs). */
export function sanitizeText(input: string): string {
  return input
    .replace(/<[^>]*>/g, '')
    .replace(/[<>]/g, '')
    .replace(/[^\P{Cc}\n\t]/gu, '')
    .trim();
}

export const safeText = (max: number) =>
  z
    .string({ required_error: 'validation.required', invalid_type_error: 'validation.required' })
    .transform(sanitizeText)
    .pipe(z.string().max(max, { message: 'validation.text.tooLong' }));

export const requiredText = (max: number) =>
  z
    .string({ required_error: 'validation.required', invalid_type_error: 'validation.required' })
    .transform(sanitizeText)
    .pipe(
      z
        .string()
        .min(1, { message: 'validation.required' })
        .max(max, { message: 'validation.text.tooLong' }),
    );
