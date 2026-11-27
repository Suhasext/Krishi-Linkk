import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createSearchRadiusSchema } from '@krishilink/shared';
import { createApp } from './app';
import { loadConfig } from './config';
import { AppError } from './http/envelope';
import { buildOpenApi } from './openapi';
import { createErrorHandler } from './http/errors';
import { requestId } from './http/request-id';
import { validate } from './http/validate';
import { createLogger } from './logger';

const config = loadConfig({ NODE_ENV: 'test', JWT_SECRET: 'test-secret' });
const logger = createLogger(config);

describe('GET /api/v1/health', () => {
  const app = createApp({ config, logger });

  it('returns the standard envelope with a request ID', async () => {
    const res = await request(app).get('/api/v1/health').expect(200);
    expect(res.body.error).toBeNull();
    expect(res.body.data).toEqual({ status: 'ok', timezone: 'Asia/Kolkata' });
    expect(res.body.meta.requestId).toEqual(res.headers['x-request-id']);
  });

  it('reuses a well-formed incoming request ID and ignores a malformed one', async () => {
    const ok = await request(app).get('/api/v1/health').set('X-Request-Id', 'abc12345-test');
    expect(ok.body.meta.requestId).toBe('abc12345-test');

    const bad = await request(app).get('/api/v1/health').set('X-Request-Id', 'bad id\twith space');
    expect(bad.body.meta.requestId).not.toBe('bad id\twith space');
  });

  it('returns a NOT_FOUND envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/nope').expect(404);
    expect(res.body.data).toBeNull();
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND', messageKey: 'error.notFound' });
  });

  it('returns a VALIDATION_ERROR envelope for malformed JSON', async () => {
    const res = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{bad json')
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('OpenAPI document', () => {
  const app = createApp({ config, logger });

  it('is served and lists the PRD endpoints', async () => {
    const res = await request(app).get('/api/v1/openapi.json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    for (const path of [
      '/auth/register',
      '/requests/{id}/matches',
      '/requests/{id}/bookings',
      '/group-requests/{id}/confirm',
      '/users/me/settings',
    ]) {
      expect(res.body.paths[path], path).toBeDefined();
    }
    expect(res.body.components.schemas.ErrorEnvelope.properties.error.properties.code.enum).toEqual(
      expect.arrayContaining([
        'CAPACITY_FULL',
        'SCHEDULE_CONFLICT',
        'REQUEST_STATE_CHANGED',
        'DUPLICATE_BOOKING',
        'ACCOUNT_SUSPENDED',
      ]),
    );
  });

  it('documents only routes that exist (no documented endpoint answers 404)', async () => {
    const document = buildOpenApi() as { paths: Record<string, Record<string, unknown>> };
    const verbs = ['get', 'post', 'put', 'patch', 'delete'] as const;
    for (const [path, operations] of Object.entries(document.paths)) {
      // The taxonomy route reads MongoDB, which these database-free tests do not start.
      if (path === '/taxonomies') continue;
      for (const verb of verbs) {
        if (!operations[verb]) continue;
        const concrete = path.replace(/\{id\}/g, '64b7f0f0f0f0f0f0f0f0f0f0');
        const res = await request(app)[verb](`/api/v1${concrete}`).send({});
        expect(res.status, `${verb.toUpperCase()} ${path}`).not.toBe(404);
      }
    }
  });
});

describe('error handling and validation middleware', () => {
  function buildApp() {
    const app = express();
    app.use(requestId);
    app.use(express.json());
    app.post(
      '/radius',
      validate({ body: z.object({ searchRadiusKm: createSearchRadiusSchema(100) }) }),
      (req, res) => {
        res.json({ data: req.body, error: null, meta: { requestId: 'x' } });
      },
    );
    app.get('/suspended', () => {
      throw new AppError('ACCOUNT_SUSPENDED');
    });
    app.get('/boom', () => {
      throw new Error('secret internal detail');
    });
    app.use(createErrorHandler(logger));
    return app;
  }

  it('accepts a radius at the bounds', async () => {
    await request(buildApp()).post('/radius').send({ searchRadiusKm: 100 }).expect(200);
    await request(buildApp()).post('/radius').send({ searchRadiusKm: 1 }).expect(200);
  });

  it.each([0, 101, 'abc'])('returns a field error for radius %s', async (value) => {
    const res = await request(buildApp())
      .post('/radius')
      .send({ searchRadiusKm: value })
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details[0]).toMatchObject({ path: 'body.searchRadiusKm' });
    expect(res.body.error.details[0].messageKey).toMatch(/^validation\.radius\./);
  });

  it('maps ACCOUNT_SUSPENDED to 403 with its message key', async () => {
    const res = await request(buildApp()).get('/suspended').expect(403);
    expect(res.body.error).toMatchObject({
      code: 'ACCOUNT_SUSPENDED',
      messageKey: 'error.accountSuspended',
    });
  });

  it('hides internal error details from clients', async () => {
    const res = await request(buildApp()).get('/boom').expect(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });
});
