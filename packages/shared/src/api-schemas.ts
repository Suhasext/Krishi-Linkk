import { z } from 'zod';
import { SEARCH_RADIUS_MAX_KM } from './constants';
import {
  APPLICATION_STATUSES,
  CONTACT_METHODS,
  LANGUAGE_CODES,
  LOCALES,
  PROFICIENCIES,
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  REQUEST_KINDS,
  REQUEST_STATUSES,
  TRANSPORTS,
  USER_STATUSES,
  WAGE_UNITS,
} from './enums';
import { isScheduleValid } from './schedule';
import {
  createSearchRadiusQuerySchema,
  createSearchRadiusSchema,
  headcountSchema,
  isoDateSchema,
  objectIdSchema,
  timeOfDaySchema,
  wageSchema,
} from './schemas';
import { CROP_KEYS, PLACE_KEYS, TASK_KEYS } from './taxonomy';
import { requiredText, safeText } from './text';

export const TERMS_VERSION = '2026-11-prototype';

const radiusSchema = createSearchRadiusSchema(SEARCH_RADIUS_MAX_KM);
const cropSchema = z.enum(CROP_KEYS, { errorMap: () => ({ message: 'validation.required' }) });
const taskSchema = z.enum(TASK_KEYS, { errorMap: () => ({ message: 'validation.required' }) });
/**
 * Clients choose a named place. The server resolves it to approximate coordinates, so exact
 * home locations are never collected and coordinates never travel in API responses.
 */
export const homeLocationSchema = z.object({
  place: z.enum(PLACE_KEYS, { errorMap: () => ({ message: 'validation.place.required' }) }),
  village: safeText(80).optional(),
});
export type PlaceSelection = z.infer<typeof homeLocationSchema>;

/* ---------- Auth ---------- */

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{10,13}$/, { message: 'validation.phone.invalid' });

export const passwordSchema = z
  .string({ required_error: 'validation.required' })
  .min(8, { message: 'validation.password.short' })
  .max(128, { message: 'validation.password.long' });

export const registerSchema = z
  .object({
    role: z.enum(['FARMER', 'WORKER', 'COORDINATOR'], {
      errorMap: () => ({ message: 'validation.required' }),
    }),
    name: requiredText(80),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email({ message: 'validation.email.invalid' })
      .optional(),
    phone: phoneSchema.optional(),
    password: passwordSchema,
    preferredLanguage: z.enum(LOCALES).default('kn-IN'),
    adultConfirmed: z.boolean().default(false),
    termsAccepted: z.literal(true, {
      errorMap: () => ({ message: 'validation.consent.required' }),
    }),
    privacyAccepted: z.literal(true, {
      errorMap: () => ({ message: 'validation.consent.required' }),
    }),
  })
  .superRefine((value, ctx) => {
    if (!value.email && !value.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['email'],
        message: 'validation.contact.required',
      });
    }
    if ((value.role === 'WORKER' || value.role === 'COORDINATOR') && !value.adultConfirmed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['adultConfirmed'],
        message: 'validation.consent.adult',
      });
    }
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, { message: 'validation.required' }).max(120),
  password: z.string().min(1, { message: 'validation.required' }).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

/* ---------- Profiles and settings ---------- */

export const availabilitySchema = z
  .object({
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    startTime: timeOfDaySchema,
    endTime: timeOfDaySchema,
  })
  .refine((value) => isScheduleValid(value), { message: 'validation.schedule.order' });

export const workerProfileSchema = z.object({
  skills: z
    .array(z.object({ cropId: cropSchema, taskId: taskSchema, proficiency: z.enum(PROFICIENCIES) }))
    .max(30),
  homeArea: homeLocationSchema.nullable().optional(),
  searchRadiusKm: radiusSchema.optional(),
  languages: z.array(z.enum(LANGUAGE_CODES)).max(LANGUAGE_CODES.length),
  availability: z.array(availabilitySchema).max(30),
  wagePreference: z
    .object({
      amount: z.number().positive({ message: 'validation.wage.positive' }),
      unit: z.enum(WAGE_UNITS),
    })
    .nullable(),
  transport: z.enum(TRANSPORTS),
});
export type WorkerProfileInput = z.infer<typeof workerProfileSchema>;

export const farmProfileSchema = z.object({
  farmName: requiredText(100),
  crops: z.array(cropSchema).max(CROP_KEYS.length),
  location: homeLocationSchema.nullable().optional(),
  searchRadiusKm: radiusSchema.optional(),
  preferredContact: z.enum(CONTACT_METHODS),
});
export type FarmProfileInput = z.infer<typeof farmProfileSchema>;

export const coordinatorProfileSchema = z.object({
  organizationName: requiredText(100),
  baseLocation: homeLocationSchema.nullable().optional(),
  searchRadiusKm: radiusSchema.optional(),
});
export type CoordinatorProfileInput = z.infer<typeof coordinatorProfileSchema>;

export const settingsSchema = z.object({ searchRadiusKm: radiusSchema });
export type SettingsInput = z.infer<typeof settingsSchema>;

export const consentSchema = z
  .object({
    adultConfirmed: z.literal(true).optional(),
    safetyAcknowledged: z.literal(true).optional(),
  })
  .refine((value) => value.adultConfirmed || value.safetyAcknowledged, {
    message: 'validation.required',
  });
export type ConsentInput = z.infer<typeof consentSchema>;

/* ---------- Work requests ---------- */

const requestFields = z.object({
  cropId: cropSchema,
  taskId: taskSchema,
  title: requiredText(120),
  description: safeText(1000).optional(),
  startDate: isoDateSchema,
  endDate: isoDateSchema,
  startTime: timeOfDaySchema,
  endTime: timeOfDaySchema,
  location: homeLocationSchema,
  searchRadiusKm: radiusSchema.nullable().optional(),
  headcountRequired: headcountSchema,
  wage: wageSchema,
  siteNotes: requiredText(1000),
  safetyNotes: requiredText(1000),
});

/** Full request. Used to publish, and to create a request in one step. */
export const workRequestSchema = requestFields.refine((value) => isScheduleValid(value), {
  message: 'validation.schedule.order',
  path: ['endTime'],
});
export type WorkRequestInput = z.infer<typeof workRequestSchema>;

/** Drafts may be saved incomplete. Only the fields that are present are validated. */
export const workRequestDraftSchema = requestFields
  .partial()
  .extend({ title: requiredText(120) })
  .superRefine((value, ctx) => {
    const { startDate, endDate, startTime, endTime } = value;
    if (startDate && endDate && startTime && endTime) {
      if (!isScheduleValid({ startDate, endDate, startTime, endTime })) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['endTime'],
          message: 'validation.schedule.order',
        });
      }
    }
  });
export type WorkRequestDraftInput = z.infer<typeof workRequestDraftSchema>;

export const workRequestUpdateSchema = requestFields.partial();
export type WorkRequestUpdateInput = z.infer<typeof workRequestUpdateSchema>;

export const idParamSchema = z.object({ id: objectIdSchema });

const optionalDate = isoDateSchema.optional();

export const requestListQuerySchema = z.object({
  cropId: cropSchema.optional(),
  taskId: taskSchema.optional(),
  status: z.enum(REQUEST_STATUSES).optional(),
  kind: z.enum(REQUEST_KINDS).optional(),
  from: optionalDate,
  to: optionalDate,
  maxDistanceKm: createSearchRadiusQuerySchema(SEARCH_RADIUS_MAX_KM).optional(),
  minWage: z.coerce.number().positive().optional(),
  wageUnit: z.enum(WAGE_UNITS).optional(),
  language: z.enum(LOCALES).optional(),
  minHeadcount: z.coerce.number().int().min(1).max(500).optional(),
});
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;

export const matchesQuerySchema = z.object({
  maxDistanceKm: createSearchRadiusQuerySchema(SEARCH_RADIUS_MAX_KM).optional(),
});

/* ---------- Applications and bookings ---------- */

export const applyBodySchema = z.object({ message: safeText(300).optional() });

export const inviteBodySchema = z.object({
  workerUserId: objectIdSchema,
  message: safeText(300).optional(),
});

export const applicationActionSchema = z.object({
  action: z.enum(['ACCEPT', 'REJECT', 'WITHDRAW']),
});

export const applicationListQuerySchema = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
});

export const bookingCreateSchema = z.object({
  applicationId: objectIdSchema,
  idempotencyKey: z
    .string({ required_error: 'validation.required' })
    .min(8, { message: 'validation.idempotency.short' })
    .max(128)
    .regex(/^[A-Za-z0-9_.:-]+$/, { message: 'validation.idempotency.short' }),
});
export type BookingCreateInput = z.infer<typeof bookingCreateSchema>;

export const bookingCancelSchema = z.object({ reason: safeText(300).optional() });

/* ---------- Groups ---------- */

export const groupRequestSchema = workRequestSchema;
export const groupRequestDraftSchema = workRequestDraftSchema;

export const assignmentProposeSchema = z.object({ workerUserId: objectIdSchema });

export const assignmentActionSchema = z
  .object({
    action: z.enum(['ACCEPT', 'DECLINE', 'REPLACE']),
    replacementWorkerUserId: objectIdSchema.optional(),
  })
  .refine((value) => value.action !== 'REPLACE' || value.replacementWorkerUserId, {
    message: 'validation.required',
    path: ['replacementWorkerUserId'],
  });

/* ---------- Reports, notifications, admin ---------- */

export const reportCreateSchema = z.object({
  category: z.enum(REPORT_CATEGORIES, { errorMap: () => ({ message: 'validation.required' }) }),
  description: requiredText(1000),
  relatedRequestId: objectIdSchema.optional(),
});

export const reportUpdateSchema = z.object({
  status: z.enum(REPORT_STATUSES),
  resolutionNote: safeText(500).optional(),
});

export const adminUserUpdateSchema = z.object({ status: z.enum(USER_STATUSES) });
export const adminTaxonomyUpdateSchema = z.object({ active: z.boolean() });

export const paginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const groupConfirmSchema = z.object({
  assignmentIds: z.array(objectIdSchema).max(500).optional(),
});
