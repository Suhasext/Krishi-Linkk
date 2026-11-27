import { Router } from 'express';
import type { ZodTypeAny } from 'zod';
import { z } from 'zod';
import {
  consentSchema,
  coordinatorProfileSchema,
  createSearchRadiusSchema,
  farmProfileSchema,
  workerProfileSchema,
  type CoordinatorProfileInput,
  type FarmProfileInput,
  type SettingsDto,
  type WorkerProfileInput,
} from '@krishilink/shared';
import { authenticate, getUser, handler } from '../auth/middleware';
import { revokeAllRefreshTokens } from '../auth/tokens';
import { AppError, successEnvelope } from '../http/envelope';
import { getRequestId } from '../http/request-id';
import { validate } from '../http/validate';
import { CoordinatorProfile, FarmProfile, WorkerProfile } from '../models/profiles';
import { recordAudit } from '../services/audit';
import { resolvePlace } from '../services/location';
import {
  getSearchRadiusKm,
  isWorkerProfileComplete,
  loadProfile,
  saveSearchRadiusKm,
} from '../services/profiles';
import {
  coordinatorProfileDto,
  farmProfileDto,
  userDto,
  workerProfileDto,
  type AnyProfileDoc,
} from '../services/serializers';
import type { AppDeps } from '../types';

export function createUsersRouter({ config }: AppDeps): Router {
  const router = Router();
  router.use(authenticate(config));

  const radiusSchema = createSearchRadiusSchema(config.maxSearchRadiusKm);
  const settingsBody = z.object({ searchRadiusKm: radiusSchema });

  function checkRadius(value: number | null | undefined): void {
    if (value === null || value === undefined) return;
    const result = radiusSchema.safeParse(value);
    if (!result.success) {
      throw new AppError('VALIDATION_ERROR', [
        {
          path: 'body.searchRadiusKm',
          messageKey: 'validation.radius.range',
          code: 'out_of_range',
        },
      ]);
    }
  }

  function profileDtoFor(profile: AnyProfileDoc | null, role: string) {
    if (!profile) return null;
    if (role === 'WORKER')
      return workerProfileDto(profile as Parameters<typeof workerProfileDto>[0]);
    if (role === 'FARMER') return farmProfileDto(profile as Parameters<typeof farmProfileDto>[0]);
    return coordinatorProfileDto(profile as Parameters<typeof coordinatorProfileDto>[0]);
  }

  router.get(
    '/me/profile',
    handler(async (_req, res) => {
      const user = getUser(res);
      const profile = (await loadProfile(user._id, user.role)) as AnyProfileDoc | null;
      res.json(successEnvelope(profileDtoFor(profile, user.role), getRequestId(res)));
    }),
  );

  router.put(
    '/me/profile',
    handler(async (req, res) => {
      const user = getUser(res);
      const schemaByRole: Partial<Record<string, ZodTypeAny>> = {
        WORKER: workerProfileSchema,
        FARMER: farmProfileSchema,
        COORDINATOR: coordinatorProfileSchema,
      };
      const schema = schemaByRole[user.role];
      if (!schema) throw new AppError('FORBIDDEN', { reason: 'ROLE' });
      const body = schema.parse(req.body) as
        WorkerProfileInput | FarmProfileInput | CoordinatorProfileInput;
      checkRadius(body.searchRadiusKm);

      if (user.role === 'WORKER') {
        const input = body as WorkerProfileInput;
        const profile = await WorkerProfile.findOne({ userId: user._id });
        if (!profile) throw new AppError('NOT_FOUND');
        profile.skills.splice(0, profile.skills.length, ...input.skills);
        profile.languages.splice(0, profile.languages.length, ...input.languages);
        profile.availability.splice(0, profile.availability.length, ...input.availability);
        profile.transport = input.transport;
        if (input.wagePreference !== undefined) {
          profile.wagePreference = input.wagePreference ?? undefined;
        }
        if (input.homeArea !== undefined) {
          profile.homeArea = input.homeArea
            ? resolvePlace(input.homeArea, 'body.homeArea.place')
            : undefined;
        }
        if (input.searchRadiusKm) profile.searchRadiusKm = input.searchRadiusKm;
        profile.profileComplete = isWorkerProfileComplete(profile);
        await profile.save();
        await recordAudit({
          actorUserId: user._id,
          action: 'PROFILE_UPDATED',
          entityType: 'WorkerProfile',
          entityId: profile._id,
          httpRequestId: getRequestId(res),
          after: {
            profileComplete: profile.profileComplete,
            searchRadiusKm: profile.searchRadiusKm,
          },
        });
        res.json(successEnvelope(workerProfileDto(profile), getRequestId(res)));
        return;
      }

      if (user.role === 'FARMER') {
        const input = body as FarmProfileInput;
        const profile = await FarmProfile.findOne({ userId: user._id });
        if (!profile) throw new AppError('NOT_FOUND');
        profile.farmName = input.farmName;
        profile.crops.splice(0, profile.crops.length, ...input.crops);
        profile.preferredContact = input.preferredContact;
        if (input.location !== undefined) {
          profile.location = input.location
            ? resolvePlace(input.location, 'body.location.place')
            : undefined;
        }
        if (input.searchRadiusKm) profile.searchRadiusKm = input.searchRadiusKm;
        await profile.save();
        res.json(successEnvelope(farmProfileDto(profile), getRequestId(res)));
        return;
      }

      const input = body as CoordinatorProfileInput;
      const profile = await CoordinatorProfile.findOne({ userId: user._id });
      if (!profile) throw new AppError('NOT_FOUND');
      profile.organizationName = input.organizationName;
      if (input.baseLocation !== undefined) {
        profile.baseLocation = input.baseLocation
          ? resolvePlace(input.baseLocation, 'body.baseLocation.place')
          : undefined;
      }
      if (input.searchRadiusKm) profile.searchRadiusKm = input.searchRadiusKm;
      await profile.save();
      res.json(successEnvelope(coordinatorProfileDto(profile), getRequestId(res)));
    }),
  );

  const settingsDto = async (
    userId: Parameters<typeof getSearchRadiusKm>[0],
  ): Promise<SettingsDto> => ({
    searchRadiusKm: await getSearchRadiusKm(userId, config),
    defaultSearchRadiusKm: config.defaultSearchRadiusKm,
    maxSearchRadiusKm: config.maxSearchRadiusKm,
  });

  router.get(
    '/me/settings',
    handler(async (_req, res) => {
      res.json(successEnvelope(await settingsDto(getUser(res)), getRequestId(res)));
    }),
  );

  router.put(
    '/me/settings',
    validate({ body: settingsBody }),
    handler(async (req, res) => {
      const user = getUser(res);
      if (user.role === 'ADMIN') throw new AppError('FORBIDDEN', { reason: 'ROLE' });
      const { searchRadiusKm } = req.body as z.infer<typeof settingsBody>;
      await saveSearchRadiusKm(user, { searchRadiusKm });
      await recordAudit({
        actorUserId: user._id,
        action: 'SETTINGS_UPDATED',
        entityType: 'User',
        entityId: user._id,
        httpRequestId: getRequestId(res),
        after: { searchRadiusKm },
      });
      res.json(successEnvelope(await settingsDto(user), getRequestId(res)));
    }),
  );

  router.post(
    '/me/consents',
    validate({ body: consentSchema }),
    handler(async (req, res) => {
      const user = getUser(res);
      const input = req.body as z.infer<typeof consentSchema>;
      const now = new Date();

      if (input.adultConfirmed) {
        if (!user.isAdultConfirmed) {
          user.isAdultConfirmed = true;
          user.adultConsentAt = now;
          await user.save();
        }
      }
      if (input.safetyAcknowledged) {
        if (user.role !== 'WORKER') throw new AppError('FORBIDDEN', { reason: 'ROLE' });
        await WorkerProfile.updateOne(
          { userId: user._id, safetyAcknowledgedAt: null },
          { safetyAcknowledgedAt: now },
        );
      }
      await recordAudit({
        actorUserId: user._id,
        action: 'CONSENT_RECORDED',
        entityType: 'User',
        entityId: user._id,
        httpRequestId: getRequestId(res),
        after: {
          adultConfirmed: !!input.adultConfirmed,
          safetyAcknowledged: !!input.safetyAcknowledged,
        },
      });

      const profile = (await loadProfile(user._id, user.role)) as AnyProfileDoc | null;
      res.json(
        successEnvelope(userDto(user, profile, config.defaultSearchRadiusKm), getRequestId(res)),
      );
    }),
  );

  router.delete(
    '/me',
    handler(async (_req, res) => {
      const user = getUser(res);
      user.status = 'DELETED';
      user.deletionRequestedAt = new Date();
      user.name = 'Deleted user';
      user.email = undefined;
      user.phone = undefined;
      user.passwordHash = undefined;
      await user.save();
      await revokeAllRefreshTokens(user._id);
      await recordAudit({
        actorUserId: user._id,
        action: 'ACCOUNT_DELETED',
        entityType: 'User',
        entityId: user._id,
        httpRequestId: getRequestId(res),
      });
      res.json(successEnvelope({ ok: true }, getRequestId(res)));
    }),
  );

  return router;
}
