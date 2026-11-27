import { z } from 'zod';
import {
  DEFAULT_TIMEZONE,
  SEARCH_RADIUS_DEFAULT_KM,
  SEARCH_RADIUS_MAX_KM,
  SEARCH_RADIUS_MIN_KM,
} from '@krishilink/shared';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017/krishilink'),
    JWT_SECRET: z.string().min(1, 'JWT_SECRET is required'),
    WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DEFAULT_TIMEZONE: z.string().min(1).default(DEFAULT_TIMEZONE),
    DEFAULT_SEARCH_RADIUS_KM: z.coerce.number().default(SEARCH_RADIUS_DEFAULT_KM),
    MAX_SEARCH_RADIUS_KM: z.coerce.number().default(SEARCH_RADIUS_MAX_KM),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
    BCRYPT_COST: z.coerce.number().int().min(4).max(14).optional(),
    RATE_LIMIT_LOGIN_MAX: z.coerce.number().int().positive().default(10),
    RATE_LIMIT_REPORT_MAX: z.coerce.number().int().positive().default(20),
    RATE_LIMIT_WINDOW_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.JWT_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be at least 32 characters in production',
      });
    }
    if (env.MAX_SEARCH_RADIUS_KM < SEARCH_RADIUS_MIN_KM) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['MAX_SEARCH_RADIUS_KM'],
        message: `MAX_SEARCH_RADIUS_KM must be at least ${SEARCH_RADIUS_MIN_KM}`,
      });
    }
    if (
      env.DEFAULT_SEARCH_RADIUS_KM < SEARCH_RADIUS_MIN_KM ||
      env.DEFAULT_SEARCH_RADIUS_KM > env.MAX_SEARCH_RADIUS_KM
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DEFAULT_SEARCH_RADIUS_KM'],
        message: `DEFAULT_SEARCH_RADIUS_KM must be between ${SEARCH_RADIUS_MIN_KM} and MAX_SEARCH_RADIUS_KM`,
      });
    }
  });

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  mongodbUri: string;
  jwtSecret: string;
  webOrigin: string;
  apiPort: number;
  timezone: string;
  defaultSearchRadiusKm: number;
  maxSearchRadiusKm: number;
  accessTokenTtlSeconds: number;
  refreshTokenTtlDays: number;
  bcryptCost: number;
  rateLimit: { loginMax: number; reportMax: number; windowMs: number };
}

/** Parses environment variables. Pass an explicit object in tests so they stay hermetic. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  const parsed = result.data;
  return {
    nodeEnv: parsed.NODE_ENV,
    mongodbUri: parsed.MONGODB_URI,
    jwtSecret: parsed.JWT_SECRET,
    webOrigin: parsed.WEB_ORIGIN,
    apiPort: parsed.API_PORT,
    timezone: parsed.DEFAULT_TIMEZONE,
    defaultSearchRadiusKm: parsed.DEFAULT_SEARCH_RADIUS_KM,
    maxSearchRadiusKm: parsed.MAX_SEARCH_RADIUS_KM,
    accessTokenTtlSeconds: parsed.ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlDays: parsed.REFRESH_TOKEN_TTL_DAYS,
    bcryptCost: parsed.BCRYPT_COST ?? (parsed.NODE_ENV === 'test' ? 4 : 10),
    rateLimit: {
      loginMax: parsed.RATE_LIMIT_LOGIN_MAX,
      reportMax: parsed.RATE_LIMIT_REPORT_MAX,
      windowMs: parsed.RATE_LIMIT_WINDOW_MS,
    },
  };
}
