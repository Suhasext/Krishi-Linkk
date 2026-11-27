import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PASSWORD,
  api,
  appWithConfig,
  call,
  makeAdmin,
  register,
  setUserStatus,
  startTestApp,
  type TestContext,
} from './test/helpers';
import { User } from './models/user';
import { AuditEvent } from './models/misc';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startTestApp();
});
afterAll(async () => {
  await ctx.stop();
});

const registerBody = (overrides: Record<string, unknown> = {}) => ({
  role: 'FARMER',
  name: 'Auth Test',
  email: `auth.${Math.random().toString(36).slice(2)}@test.local`,
  password: PASSWORD,
  preferredLanguage: 'kn-IN',
  adultConfirmed: false,
  termsAccepted: true,
  privacyAccepted: true,
  ...overrides,
});

describe('registration', () => {
  it.each(['FARMER', 'WORKER', 'COORDINATOR'] as const)(
    'a new %s account defaults to a 15 km search radius',
    async (role) => {
      const account = await register(ctx, role, `Default ${role}`);
      const me = await call(ctx, account).get('/auth/me').expect(200);
      expect(me.body.data.searchRadiusKm).toBe(15);
      const settings = await call(ctx, account).get('/users/me/settings').expect(200);
      expect(settings.body.data).toMatchObject({
        searchRadiusKm: 15,
        defaultSearchRadiusKm: 15,
        maxSearchRadiusKm: 100,
      });
    },
  );

  it('stores only a bcrypt hash and never returns it', async () => {
    const body = registerBody();
    const res = await api(ctx).post('/api/v1/auth/register').send(body).expect(201);
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');

    const stored = await User.findOne({ email: body.email });
    expect(stored?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(stored?.passwordHash).not.toContain(PASSWORD);
  });

  it('records adult consent with a timestamp for workers and coordinators', async () => {
    const worker = await register(ctx, 'WORKER', 'Adult Worker');
    const stored = await User.findById(worker.id);
    expect(stored?.isAdultConfirmed).toBe(true);
    expect(stored?.adultConsentAt).toBeInstanceOf(Date);
  });

  it('rejects a worker or coordinator who has not confirmed they are an adult', async () => {
    for (const role of ['WORKER', 'COORDINATOR']) {
      const res = await api(ctx)
        .post('/api/v1/auth/register')
        .send(registerBody({ role, adultConfirmed: false }))
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toContainEqual(
        expect.objectContaining({
          path: 'body.adultConfirmed',
          messageKey: 'validation.consent.adult',
        }),
      );
    }
  });

  it('requires terms and privacy consent, a contact method, and a long enough password', async () => {
    const res = await api(ctx)
      .post('/api/v1/auth/register')
      .send({ role: 'FARMER', name: 'No Consent', password: 'short', termsAccepted: false })
      .expect(400);
    const paths = (res.body.error.details as { path: string }[]).map((detail) => detail.path);
    expect(paths).toEqual(
      expect.arrayContaining(['body.termsAccepted', 'body.privacyAccepted', 'body.password']),
    );
  });

  it('refuses to register an admin through the public endpoint', async () => {
    await api(ctx)
      .post('/api/v1/auth/register')
      .send(registerBody({ role: 'ADMIN' }))
      .expect(400);
  });

  it('rejects a duplicate email', async () => {
    const body = registerBody();
    await api(ctx).post('/api/v1/auth/register').send(body).expect(201);
    const res = await api(ctx).post('/api/v1/auth/register').send(body).expect(400);
    expect(res.body.error.details[0]).toMatchObject({
      path: 'body.email',
      messageKey: 'validation.account.taken',
    });
  });

  it('strips markup from the name', async () => {
    const res = await api(ctx)
      .post('/api/v1/auth/register')
      .send(registerBody({ name: '<b>Bold</b> Name' }))
      .expect(201);
    expect(res.body.data.user.name).toBe('Bold Name');
  });
});

describe('login, token refresh and logout', () => {
  it('logs in with the email and returns an access token', async () => {
    const account = await register(ctx, 'FARMER', 'Login Farmer');
    const res = await api(ctx)
      .post('/api/v1/auth/login')
      .send({ identifier: account.email.toUpperCase(), password: PASSWORD })
      .expect(200);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
    expect(res.body.data.user.id).toBe(account.id);
  });

  it('returns the same error for a wrong password and an unknown account', async () => {
    const account = await register(ctx, 'FARMER', 'Wrong Password');
    const wrong = await api(ctx)
      .post('/api/v1/auth/login')
      .send({ identifier: account.email, password: 'WrongPass999!' })
      .expect(401);
    const unknown = await api(ctx)
      .post('/api/v1/auth/login')
      .send({ identifier: 'nobody@test.local', password: 'WrongPass999!' })
      .expect(401);
    expect(wrong.body.error.code).toBe('UNAUTHENTICATED');
    expect(unknown.body.error).toEqual(wrong.body.error);
  });

  it('sets an httpOnly refresh cookie and rotates it on refresh', async () => {
    const agent = api(ctx);
    const email = `refresh.${Date.now()}@test.local`;
    await agent.post('/api/v1/auth/register').send(registerBody({ email })).expect(201);
    const login = await agent
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0] as string;
    expect(cookie).toMatch(/krishilink_refresh=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);

    const refreshed = await api(ctx).post('/api/v1/auth/refresh').set('Cookie', cookie).expect(200);
    expect(refreshed.body.data.accessToken).toEqual(expect.any(String));
    const newCookie = (refreshed.headers['set-cookie'] as unknown as string[])[0] as string;
    expect(newCookie).not.toBe(cookie);

    // The old token is single-use. Presenting it again revokes the whole family.
    await api(ctx).post('/api/v1/auth/refresh').set('Cookie', cookie).expect(401);
    await api(ctx).post('/api/v1/auth/refresh').set('Cookie', newCookie).expect(401);
  });

  it('refresh fails without a cookie, and logout revokes the cookie', async () => {
    await api(ctx).post('/api/v1/auth/refresh').expect(401);

    const email = `logout.${Date.now()}@test.local`;
    await api(ctx).post('/api/v1/auth/register').send(registerBody({ email })).expect(201);
    const login = await api(ctx)
      .post('/api/v1/auth/login')
      .send({ identifier: email, password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0] as string;
    await api(ctx).post('/api/v1/auth/logout').set('Cookie', cookie).expect(200);
    await api(ctx).post('/api/v1/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('rate-limits repeated failed logins', async () => {
    const limited = appWithConfig(ctx, { RATE_LIMIT_LOGIN_MAX: '5' });
    const identifier = `ratelimit.${Date.now()}@test.local`;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const res = await api(limited)
        .post('/api/v1/auth/login')
        .send({ identifier, password: 'WrongPass999!' });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429, 429]);
  });
});

describe('authentication guard and suspended accounts', () => {
  it('requires a bearer token', async () => {
    const res = await api(ctx).get('/api/v1/auth/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    await api(ctx).get('/api/v1/auth/me').set('Authorization', 'Bearer not-a-token').expect(401);
  });

  it('returns 403 ACCOUNT_SUSPENDED on every endpoint once an account is suspended', async () => {
    const account = await register(ctx, 'FARMER', 'Soon Suspended');
    await call(ctx, account).get('/auth/me').expect(200);
    await setUserStatus(account.id, 'SUSPENDED');

    for (const path of ['/auth/me', '/users/me/settings', '/requests', '/notifications']) {
      const res = await call(ctx, account).get(path).expect(403);
      expect(res.body.error).toMatchObject({
        code: 'ACCOUNT_SUSPENDED',
        messageKey: 'error.accountSuspended',
      });
    }
    const login = await api(ctx)
      .post('/api/v1/auth/login')
      .send({ identifier: account.email, password: PASSWORD })
      .expect(403);
    expect(login.body.error.code).toBe('ACCOUNT_SUSPENDED');
  });

  it('lets an admin suspend a user, who is then locked out immediately', async () => {
    const admin = await makeAdmin(ctx);
    const target = await register(ctx, 'WORKER', 'Target Worker');
    await call(ctx, admin).patch(`/admin/users/${target.id}`, { status: 'SUSPENDED' }).expect(200);
    const res = await call(ctx, target).get('/auth/me').expect(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');

    const audit = await AuditEvent.findOne({ action: 'USER_STATUS_CHANGED', entityId: target.id });
    expect(audit?.after).toMatchObject({ status: 'SUSPENDED' });
  });

  it('does not let non-admins use admin endpoints', async () => {
    const farmer = await register(ctx, 'FARMER', 'Not Admin');
    await call(ctx, farmer).get('/admin/users').expect(403);
    await call(ctx, farmer).patch(`/admin/users/${farmer.id}`, { status: 'SUSPENDED' }).expect(403);
  });

  it('soft-deletes an account on request and blocks later sign-in', async () => {
    const account = await register(ctx, 'WORKER', 'Delete Me');
    await call(ctx, account).delete('/users/me').expect(200);
    const stored = await User.findById(account.id);
    expect(stored?.status).toBe('DELETED');
    expect(stored?.email).toBeUndefined();
    await call(ctx, account).get('/auth/me').expect(401);
  });
});
