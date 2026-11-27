import { describe, expect, it } from 'vitest';
import { createSearchRadiusQuerySchema, createSearchRadiusSchema } from './schemas';
import { ERROR_CODES, ERROR_HTTP_STATUS, ERROR_MESSAGE_KEYS } from './errors';
import { isMessageKey } from './i18n';

describe('search radius schema', () => {
  const schema = createSearchRadiusSchema(100);

  it.each([1, 15, 25, 100])('accepts %s km', (value) => {
    expect(schema.safeParse(value).success).toBe(true);
  });

  it.each([0, 0.5, -3, 100.1, 101])('rejects %s km with a range key', (value) => {
    const result = schema.safeParse(value);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe('validation.radius.range');
  });

  it('rejects non-numeric input with a type key', () => {
    const result = schema.safeParse('abc');
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.message).toBe('validation.radius.type');
  });

  it('honours a configured maximum', () => {
    expect(createSearchRadiusSchema(50).safeParse(60).success).toBe(false);
  });

  it('coerces numeric query strings but rejects empty and non-numeric ones', () => {
    const query = createSearchRadiusQuerySchema(100);
    expect(query.parse('25')).toBe(25);
    expect(query.safeParse('').success).toBe(false);
    expect(query.safeParse('abc').success).toBe(false);
    expect(query.safeParse('101').success).toBe(false);
  });
});

describe('error codes', () => {
  it('includes the stable codes from the PRD', () => {
    for (const code of [
      'CAPACITY_FULL',
      'SCHEDULE_CONFLICT',
      'REQUEST_STATE_CHANGED',
      'DUPLICATE_BOOKING',
      'ACCOUNT_SUSPENDED',
    ]) {
      expect(ERROR_CODES).toContain(code);
    }
  });

  it('maps every code to a real message key and an HTTP status', () => {
    for (const code of ERROR_CODES) {
      expect(isMessageKey(ERROR_MESSAGE_KEYS[code])).toBe(true);
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });
});
