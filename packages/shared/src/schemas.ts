import { z } from 'zod';
import {
  HEADCOUNT_MAX,
  HEADCOUNT_MIN,
  SEARCH_RADIUS_MAX_KM,
  SEARCH_RADIUS_MIN_KM,
} from './constants';
import { WAGE_UNITS } from './enums';

/** Search radius in km for JSON bodies. `max` comes from MAX_SEARCH_RADIUS_KM on the server. */
export function createSearchRadiusSchema(max: number = SEARCH_RADIUS_MAX_KM) {
  return z
    .number({ invalid_type_error: 'validation.radius.type', required_error: 'validation.required' })
    .finite({ message: 'validation.radius.type' })
    .min(SEARCH_RADIUS_MIN_KM, { message: 'validation.radius.range' })
    .max(max, { message: 'validation.radius.range' });
}

/** Same rule for query strings, where values arrive as text. Empty or non-numeric input is rejected. */
export function createSearchRadiusQuerySchema(max: number = SEARCH_RADIUS_MAX_KM) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() !== '' ? Number(value) : value),
    createSearchRadiusSchema(max),
  );
}

export const latitudeSchema = z
  .number({ invalid_type_error: 'validation.location.latitude' })
  .min(-90, { message: 'validation.location.latitude' })
  .max(90, { message: 'validation.location.latitude' });

export const longitudeSchema = z
  .number({ invalid_type_error: 'validation.location.longitude' })
  .min(-180, { message: 'validation.location.longitude' })
  .max(180, { message: 'validation.location.longitude' });

export const locationSchema = z.object({
  district: z.string().trim().min(1, { message: 'validation.required' }).max(80),
  taluk: z.string().trim().max(80).optional(),
  village: z.string().trim().max(80).optional(),
  lat: latitudeSchema,
  lng: longitudeSchema,
});
export type Location = z.infer<typeof locationSchema>;

export const wageSchema = z.object({
  amount: z
    .number({ invalid_type_error: 'validation.wage.positive' })
    .positive({ message: 'validation.wage.positive' }),
  currency: z.literal('INR').default('INR'),
  unit: z.enum(WAGE_UNITS),
});
export type Wage = z.infer<typeof wageSchema>;

export const headcountSchema = z
  .number({ invalid_type_error: 'validation.headcount.range' })
  .int({ message: 'validation.headcount.range' })
  .min(HEADCOUNT_MIN, { message: 'validation.headcount.range' })
  .max(HEADCOUNT_MAX, { message: 'validation.headcount.range' });

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'validation.date.invalid' })
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), {
    message: 'validation.date.invalid',
  });

export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'validation.time.invalid' });

export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);
