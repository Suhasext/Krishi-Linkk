import { describe, expect, it } from 'vitest';
import {
  RADIUS_EPSILON_KM,
  effectiveRadiusKm,
  haversineKm,
  isWithinRadius,
  pointNorthOf,
  roundDistanceKm,
} from './geo';
import { compareMatches, evaluateCandidate, type MatchRequest, type MatchWorker } from './score';

const mudigere = { lat: 13.133, lng: 75.64 };

const request: MatchRequest = {
  cropId: 'coffee',
  taskId: 'picking',
  startDate: '2026-12-10',
  endDate: '2026-12-12',
  startTime: '08:00',
  endTime: '16:00',
  wage: { amount: 650, unit: 'PER_DAY' },
  location: mudigere,
  searchRadiusKm: 15,
  ownerLocale: 'kn-IN',
};

function worker(overrides: Partial<MatchWorker> = {}): MatchWorker {
  return {
    userId: 'w1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    skills: [{ cropId: 'coffee', taskId: 'picking', proficiency: 'EXPERIENCED' }],
    homeArea: pointNorthOf(mudigere, 2),
    searchRadiusKm: 15,
    languages: ['kn'],
    availability: [
      { startDate: '2026-12-01', endDate: '2026-12-31', startTime: '06:00', endTime: '18:00' },
    ],
    wagePreference: { amount: 600, unit: 'PER_DAY' },
    transport: 'OWN',
    ...overrides,
  };
}

describe('haversineKm', () => {
  it('is zero for identical points and symmetric', () => {
    expect(haversineKm(mudigere, mudigere)).toBe(0);
    const other = { lat: 12.9716, lng: 77.5946 };
    expect(haversineKm(mudigere, other)).toBeCloseTo(haversineKm(other, mudigere), 9);
  });

  it('matches a known distance (Bengaluru to Mysuru is about 126 km great-circle)', () => {
    const bengaluru = { lat: 12.9716, lng: 77.5946 };
    const mysuru = { lat: 12.2958, lng: 76.6394 };
    expect(haversineKm(bengaluru, mysuru)).toBeGreaterThan(122);
    expect(haversineKm(bengaluru, mysuru)).toBeLessThan(130);
  });

  it('measures a due-north offset exactly', () => {
    expect(haversineKm(mudigere, pointNorthOf(mudigere, 15))).toBeCloseTo(15, 6);
  });
});

describe('radius filtering at the 15 km default', () => {
  it.each([
    [14.9, true],
    [15.0, true],
    [15.1, false],
  ])('a worker at %s km is included: %s', (km, included) => {
    const result = evaluateCandidate(request, worker({ homeArea: pointNorthOf(mudigere, km) }));
    expect(result.eligible).toBe(included);
    if (!result.eligible) expect(result.reason).toBe('OUT_OF_RADIUS');
  });

  it('includes exactly 15.0 km despite floating point error', () => {
    const distance = haversineKm(mudigere, pointNorthOf(mudigere, 15));
    expect(isWithinRadius(distance, 15)).toBe(true);
    expect(isWithinRadius(15 + 10 * RADIUS_EPSILON_KM, 15)).toBe(false);
  });

  it('excludes a worker without coordinates', () => {
    const result = evaluateCandidate(request, worker({ homeArea: undefined }));
    expect(result).toEqual({ eligible: false, reason: 'NO_LOCATION' });
    expect(evaluateCandidate(request, worker({ homeArea: { lat: null, lng: 75 } }))).toEqual({
      eligible: false,
      reason: 'NO_LOCATION',
    });
  });
});

describe('mutual radius', () => {
  const at20 = pointNorthOf(mudigere, 20);

  it('uses the smaller of the request and worker radius', () => {
    expect(effectiveRadiusKm(25, 15)).toBe(15);
    expect(effectiveRadiusKm(10, 40)).toBe(10);
  });

  it('excludes a worker at 20 km with a 15 km radius even when the owner searches 25 km', () => {
    const result = evaluateCandidate(
      { ...request, searchRadiusKm: 25 },
      worker({ homeArea: at20, searchRadiusKm: 15 }),
    );
    expect(result.eligible).toBe(false);
  });

  it('includes the worker at 20 km when both radii are 25 km', () => {
    const result = evaluateCandidate(
      { ...request, searchRadiusKm: 25 },
      worker({ homeArea: at20, searchRadiusKm: 25 }),
    );
    expect(result.eligible).toBe(true);
  });

  it('a per-search override applies without changing the request radius', () => {
    const w = worker({ homeArea: at20, searchRadiusKm: 25 });
    expect(evaluateCandidate(request, w).eligible).toBe(false);
    expect(evaluateCandidate(request, w, 25).eligible).toBe(true);
    expect(request.searchRadiusKm).toBe(15);
  });
});

describe('hard filters', () => {
  it('requires a compatible crop or task skill', () => {
    const w = worker({
      skills: [{ cropId: 'paddy', taskId: 'weeding', proficiency: 'EXPERIENCED' }],
    });
    expect(evaluateCandidate(request, w)).toEqual({ eligible: false, reason: 'NO_SKILL' });
  });

  it('requires availability overlapping the request dates', () => {
    const w = worker({
      availability: [
        { startDate: '2026-11-01', endDate: '2026-11-30', startTime: '06:00', endTime: '18:00' },
      ],
    });
    expect(evaluateCandidate(request, w)).toEqual({ eligible: false, reason: 'NO_AVAILABILITY' });
  });
});

describe('scoring', () => {
  const points = (result: ReturnType<typeof evaluateCandidate>) => {
    if (!result.eligible) throw new Error('expected eligible');
    return Object.fromEntries(result.factors.map((factor) => [factor.factor, factor.points]));
  };

  it('awards the maximum for an ideal worker', () => {
    const result = evaluateCandidate(request, worker());
    expect(result.eligible && result.score).toBe(100);
    expect(points(result)).toEqual({
      skill: 35,
      distance: 20,
      availability: 20,
      wage: 10,
      language: 10,
      completeness: 5,
    });
  });

  it.each([
    ['EXPERIENCED', 35],
    ['INTERMEDIATE', 30],
    ['BEGINNER', 22],
  ] as const)('exact skill at %s scores %i', (proficiency, expected) => {
    const result = evaluateCandidate(
      request,
      worker({ skills: [{ cropId: 'coffee', taskId: 'picking', proficiency }] }),
    );
    expect(points(result).skill).toBe(expected);
  });

  it('scores partial skill matches between 10 and 18', () => {
    const cropOnly = evaluateCandidate(
      request,
      worker({ skills: [{ cropId: 'coffee', taskId: 'weeding', proficiency: 'EXPERIENCED' }] }),
    );
    const taskOnly = evaluateCandidate(
      request,
      worker({ skills: [{ cropId: 'paddy', taskId: 'picking', proficiency: 'BEGINNER' }] }),
    );
    expect(points(cropOnly).skill).toBe(18);
    expect(points(taskOnly).skill).toBe(10);
  });

  it('scales distance points to the effective radius (15 km: 5, 10, 15)', () => {
    const score = (km: number) =>
      points(evaluateCandidate(request, worker({ homeArea: pointNorthOf(mudigere, km) }))).distance;
    expect(score(5)).toBe(20);
    expect(score(5.1)).toBe(15);
    expect(score(10)).toBe(15);
    expect(score(10.1)).toBe(8);
    expect(score(15)).toBe(8);
  });

  it('scales distance bands to a 30 km radius', () => {
    const wide = { ...request, searchRadiusKm: 30 };
    const score = (km: number) =>
      points(
        evaluateCandidate(
          wide,
          worker({ homeArea: pointNorthOf(mudigere, km), searchRadiusKm: 30 }),
        ),
      ).distance;
    expect(score(10)).toBe(20);
    expect(score(20)).toBe(15);
    expect(score(25)).toBe(8);
  });

  it('scores availability: full 20, dates only 12, partial overlap 0', () => {
    const full = worker();
    const datesOnly = worker({
      availability: [
        { startDate: '2026-12-01', endDate: '2026-12-31', startTime: '09:00', endTime: '12:00' },
      ],
    });
    const partial = worker({
      availability: [
        { startDate: '2026-12-11', endDate: '2026-12-31', startTime: '06:00', endTime: '18:00' },
      ],
    });
    expect(points(evaluateCandidate(request, full)).availability).toBe(20);
    expect(points(evaluateCandidate(request, datesOnly)).availability).toBe(12);
    expect(points(evaluateCandidate(request, partial)).availability).toBe(0);
  });

  it('scores wage fit: within 10, no preference 6, outside 2', () => {
    expect(points(evaluateCandidate(request, worker())).wage).toBe(10);
    expect(points(evaluateCandidate(request, worker({ wagePreference: null }))).wage).toBe(6);
    expect(
      points(
        evaluateCandidate(request, worker({ wagePreference: { amount: 900, unit: 'PER_DAY' } })),
      ).wage,
    ).toBe(2);
    expect(
      points(
        evaluateCandidate(request, worker({ wagePreference: { amount: 100, unit: 'PER_HOUR' } })),
      ).wage,
    ).toBe(2);
  });

  it('scores language: Kannada 10, another declared match 6, none 2', () => {
    expect(points(evaluateCandidate(request, worker())).language).toBe(10);
    const english = { ...request, ownerLocale: 'en-IN' as const };
    expect(points(evaluateCandidate(english, worker({ languages: ['en'] }))).language).toBe(6);
    expect(points(evaluateCandidate(english, worker({ languages: ['hi'] }))).language).toBe(2);
  });

  it('adds explanation keys and the rounded distance to each factor', () => {
    const result = evaluateCandidate(request, worker({ homeArea: pointNorthOf(mudigere, 7.6) }));
    if (!result.eligible) throw new Error('expected eligible');
    const distance = result.factors.find((factor) => factor.factor === 'distance');
    expect(distance?.detailKey).toBe('match.distance.mid');
    expect(distance?.params).toEqual({ km: 8, radius: 15 });
    expect(roundDistanceKm(7.6)).toBe(8);
  });

  it('never exposes coordinates in the evaluation result', () => {
    const result = evaluateCandidate(request, worker());
    expect(JSON.stringify(result)).not.toMatch(/"lat"|"lng"|homeArea/);
  });
});

describe('compareMatches', () => {
  const ranked = (id: string, score: number, distanceKm: number, createdAt: string) => ({
    worker: worker({ userId: id, createdAt: new Date(createdAt) }),
    score,
    distanceKm,
  });

  it('sorts by score, then distance, then profile creation, then worker ID', () => {
    const list = [
      ranked('d', 80, 5, '2026-01-02'),
      ranked('c', 80, 5, '2026-01-01'),
      ranked('b', 80, 3, '2026-03-01'),
      ranked('a', 90, 9, '2026-03-01'),
      ranked('e', 80, 5, '2026-01-01'),
    ];
    expect(list.sort(compareMatches).map((entry) => entry.worker.userId)).toEqual([
      'a',
      'b',
      'c',
      'e',
      'd',
    ]);
  });
});
