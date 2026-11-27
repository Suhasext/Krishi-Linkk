import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

const base = { JWT_SECRET: 'test-secret' };

describe('loadConfig', () => {
  it('applies the PRD defaults, including the 15 km default and 100 km maximum radius', () => {
    const config = loadConfig(base);
    expect(config.defaultSearchRadiusKm).toBe(15);
    expect(config.maxSearchRadiusKm).toBe(100);
    expect(config.timezone).toBe('Asia/Kolkata');
    expect(config.apiPort).toBe(4000);
  });

  it('reads radius settings from the environment', () => {
    const config = loadConfig({
      ...base,
      DEFAULT_SEARCH_RADIUS_KM: '20',
      MAX_SEARCH_RADIUS_KM: '60',
    });
    expect(config.defaultSearchRadiusKm).toBe(20);
    expect(config.maxSearchRadiusKm).toBe(60);
  });

  it('requires JWT_SECRET', () => {
    expect(() => loadConfig({})).toThrow(/JWT_SECRET/);
  });

  it('rejects a default radius outside the allowed range', () => {
    expect(() => loadConfig({ ...base, DEFAULT_SEARCH_RADIUS_KM: '0' })).toThrow(
      /DEFAULT_SEARCH_RADIUS_KM/,
    );
    expect(() =>
      loadConfig({ ...base, DEFAULT_SEARCH_RADIUS_KM: '80', MAX_SEARCH_RADIUS_KM: '50' }),
    ).toThrow(/DEFAULT_SEARCH_RADIUS_KM/);
  });

  it('requires a long secret in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32) })).not.toThrow();
  });
});
