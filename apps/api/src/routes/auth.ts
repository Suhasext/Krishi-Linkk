import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { loginSchema, registerSchema, TERMS_VERSION, type AuthResultDto } from '@krishilink/shared';
import { handler, authenticate, getUser } from '../auth/middleware';
import { hashPassword, verifyPassword } from '../auth/password';
import {
  REFRESH_COOKIE,
  clearRefreshCookie,
  issueRefreshToken,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
} from '../auth/tokens';
import { AppError, errorEnvelope, successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { validate } from '../http/validate';
import { User } from '../models/user';
import { recordAudit } from '../services/audit';
import { createDefaultProfile, loadProfile } from '../services/profiles';
import { userDto, type AnyProfileDoc } from '../services/serializers';
import type { AppDeps } from '../types';

function isDuplicateKey(
  error: unknown,
): error is { code: number; keyPattern?: Record<string, unknown> } {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

export function createAuthRouter({ config }: AppDeps): Router {
  const router = Router();
  const auth = authenticate(config);

  const loginLimiter = rateLimit({
    windowMs: config.rateLimit.windowMs,
    limit: config.rateLimit.loginMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // Only failed attempts count towards the limit.
    skipSuccessfulRequests: true,
    handler: (_req, res) => {
      res.status(429).json(errorEnvelope('RATE_LIMITED', null, getRequestId(res)));
    },
  });

  // A fixed hash lets unknown accounts take the same time as wrong passwords.
  const dummyHashPromise = hashPassword('not-a-real-password', config.bcryptCost);

  async function authResult(
    userId: Parameters<typeof loadProfile>[0],
    role: Parameters<typeof loadProfile>[1],
  ) {
    const user = await User.findById(userId);
    if (!user) throw new AppError('UNAUTHENTICATED');
    const profile = (await loadProfile(user._id, role)) as AnyProfileDoc | null;
    const result: AuthResultDto = {
      accessToken: signAccessToken(config, user),
      user: userDto(user, profile, config.defaultSearchRadiusKm),
    };
    return result;
  }

  router.post(
    '/register',
    validate({ body: registerSchema }),
    handler(async (req, res) => {
      const input = registerSchema.parse(req.body);
      const now = new Date();
      const adult = input.adultConfirmed === true;

      try {
        const user = await User.create({
          role: input.role,
          name: input.name,
          email: input.email,
          phone: input.phone,
          passwordHash: await hashPassword(input.password, config.bcryptCost),
          preferredLanguage: input.preferredLanguage,
          isAdultConfirmed: adult,
          adultConsentAt: adult ? now : undefined,
          termsVersion: TERMS_VERSION,
          privacyConsentAt: now,
        });
        await createDefaultProfile(user._id, user.role, config);
        await recordAudit({
          actorUserId: user._id,
          action: 'USER_REGISTERED',
          entityType: 'User',
          entityId: user._id,
          httpRequestId: getRequestId(res),
          after: { role: user.role },
        });
        await issueRefreshToken(config, res, user._id);
        res
          .status(201)
          .json(successEnvelope(await authResult(user._id, user.role), getRequestId(res)));
      } catch (error) {
        if (isDuplicateKey(error)) {
          const field = error.keyPattern && 'phone' in error.keyPattern ? 'phone' : 'email';
          throw new AppError('VALIDATION_ERROR', [
            { path: `body.${field}`, messageKey: 'validation.account.taken', code: 'duplicate' },
          ]);
        }
        throw error;
      }
    }),
  );

  router.post(
    '/login',
    loginLimiter,
    validate({ body: loginSchema }),
    handler(async (req, res) => {
      const input = loginSchema.parse(req.body);
      const identifier = input.identifier.toLowerCase();
      const user = await User.findOne(
        identifier.includes('@') ? { email: identifier } : { phone: input.identifier },
      );

      const hash = user?.passwordHash ?? (await dummyHashPromise);
      const passwordOk = await verifyPassword(input.password, hash);
      if (!user || !passwordOk || user.status === 'DELETED') throw new AppError('UNAUTHENTICATED');
      if (user.status === 'SUSPENDED') throw new AppError('ACCOUNT_SUSPENDED');

      await issueRefreshToken(config, res, user._id);
      res.json(successEnvelope(await authResult(user._id, user.role), getRequestId(res)));
    }),
  );

  router.post(
    '/refresh',
    handler(async (req, res) => {
      const cookies = req.cookies as Record<string, string | undefined> | undefined;
      const rotation = await rotateRefreshToken(config, res, cookies?.[REFRESH_COOKIE]);
      if (!rotation.ok) {
        clearRefreshCookie(config, res);
        throw new AppError('UNAUTHENTICATED');
      }
      const user = await User.findById(rotation.userId);
      if (!user || user.status === 'DELETED') throw new AppError('UNAUTHENTICATED');
      if (user.status === 'SUSPENDED') throw new AppError('ACCOUNT_SUSPENDED');
      res.json(successEnvelope(await authResult(user._id, user.role), getRequestId(res)));
    }),
  );

  router.post(
    '/logout',
    handler(async (req, res) => {
      const cookies = req.cookies as Record<string, string | undefined> | undefined;
      await revokeRefreshToken(cookies?.[REFRESH_COOKIE]);
      clearRefreshCookie(config, res);
      res.json(successEnvelope({ ok: true }, getRequestId(res)));
    }),
  );

  router.get(
    '/me',
    auth,
    handler(async (_req, res) => {
      const user = getUser(res);
      const profile = (await loadProfile(user._id, user.role)) as AnyProfileDoc | null;
      res.json(
        successEnvelope(userDto(user, profile, config.defaultSearchRadiusKm), getRequestId(res)),
      );
    }),
  );

  return router;
}
