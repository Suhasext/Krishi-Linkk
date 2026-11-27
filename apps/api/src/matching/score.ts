import type {
  LanguageCode,
  Locale,
  MessageKey,
  Proficiency,
  Transport,
  WageUnit,
} from '@krishilink/shared';
import {
  RADIUS_EPSILON_KM,
  effectiveRadiusKm,
  haversineKm,
  hasCoordinates,
  isWithinRadius,
  roundDistanceKm,
  type GeoPoint,
} from './geo';

export interface SkillEntry {
  cropId: string;
  taskId: string;
  proficiency: Proficiency;
}

export interface AvailabilityEntry {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
}

export interface MatchRequest {
  cropId: string;
  taskId: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  wage: { amount: number; unit: WageUnit };
  location: GeoPoint;
  searchRadiusKm: number;
  ownerLocale: Locale;
}

export interface MatchWorker {
  userId: string;
  createdAt: Date;
  skills: SkillEntry[];
  homeArea: { lat?: number | null; lng?: number | null } | null | undefined;
  searchRadiusKm: number;
  languages: LanguageCode[];
  availability: AvailabilityEntry[];
  wagePreference: { amount: number; unit: WageUnit } | null | undefined;
  transport: Transport;
}

export type FactorName =
  'skill' | 'distance' | 'availability' | 'wage' | 'language' | 'completeness';

export interface ScoreFactor {
  factor: FactorName;
  points: number;
  max: number;
  detailKey: MessageKey;
  params?: Record<string, number | string>;
}

export type IneligibleReason = 'NO_LOCATION' | 'OUT_OF_RADIUS' | 'NO_SKILL' | 'NO_AVAILABILITY';

export type Evaluation =
  | { eligible: false; reason: IneligibleReason }
  | {
      eligible: true;
      score: number;
      distanceKm: number;
      effectiveRadiusKm: number;
      factors: ScoreFactor[];
    };

const SKILL_EXACT: Record<Proficiency, number> = {
  EXPERIENCED: 35,
  INTERMEDIATE: 30,
  BEGINNER: 22,
};
const SKILL_PARTIAL: Record<Proficiency, number> = {
  EXPERIENCED: 18,
  INTERMEDIATE: 14,
  BEGINNER: 10,
};

export function skillFactor(skills: SkillEntry[], request: MatchRequest): ScoreFactor | null {
  let best: ScoreFactor | null = null;
  for (const skill of skills) {
    const cropMatch = skill.cropId === request.cropId;
    const taskMatch = skill.taskId === request.taskId;
    if (!cropMatch && !taskMatch) continue;
    const exact = cropMatch && taskMatch;
    const candidate: ScoreFactor = {
      factor: 'skill',
      points: exact ? SKILL_EXACT[skill.proficiency] : SKILL_PARTIAL[skill.proficiency],
      max: 35,
      detailKey: exact ? 'match.skill.exact' : 'match.skill.partial',
    };
    if (!best || candidate.points > best.points) best = candidate;
  }
  return best;
}

export function distanceFactor(distanceKm: number, radiusKm: number): ScoreFactor {
  const params = { km: roundDistanceKm(distanceKm), radius: radiusKm };
  // The same tolerance as the radius filter, so a point exactly on a band edge lands in that band.
  if (distanceKm <= radiusKm / 3 + RADIUS_EPSILON_KM) {
    return { factor: 'distance', points: 20, max: 20, detailKey: 'match.distance.near', params };
  }
  if (distanceKm <= (2 * radiusKm) / 3 + RADIUS_EPSILON_KM) {
    return { factor: 'distance', points: 15, max: 20, detailKey: 'match.distance.mid', params };
  }
  return { factor: 'distance', points: 8, max: 20, detailKey: 'match.distance.far', params };
}

export function availabilityFactor(
  availability: AvailabilityEntry[],
  request: MatchRequest,
): ScoreFactor | null {
  let best: ScoreFactor | null = null;
  for (const entry of availability) {
    const overlapsDates = entry.startDate <= request.endDate && entry.endDate >= request.startDate;
    if (!overlapsDates) continue;
    const coversDates = entry.startDate <= request.startDate && entry.endDate >= request.endDate;
    const coversTimes = entry.startTime <= request.startTime && entry.endTime >= request.endTime;
    let candidate: ScoreFactor;
    if (coversDates && coversTimes) {
      candidate = {
        factor: 'availability',
        points: 20,
        max: 20,
        detailKey: 'match.availability.full',
      };
    } else if (coversDates) {
      candidate = {
        factor: 'availability',
        points: 12,
        max: 20,
        detailKey: 'match.availability.date',
      };
    } else {
      candidate = {
        factor: 'availability',
        points: 0,
        max: 20,
        detailKey: 'match.availability.partial',
      };
    }
    if (!best || candidate.points > best.points) best = candidate;
  }
  return best;
}

export function wageFactor(
  preference: MatchWorker['wagePreference'],
  wage: MatchRequest['wage'],
): ScoreFactor {
  if (!preference) {
    return { factor: 'wage', points: 6, max: 10, detailKey: 'match.wage.none' };
  }
  const within = preference.unit === wage.unit && wage.amount >= preference.amount;
  return within
    ? { factor: 'wage', points: 10, max: 10, detailKey: 'match.wage.within' }
    : { factor: 'wage', points: 2, max: 10, detailKey: 'match.wage.outside' };
}

const LOCALE_LANGUAGE: Record<Locale, LanguageCode> = { 'kn-IN': 'kn', 'en-IN': 'en' };

export function languageFactor(languages: LanguageCode[], ownerLocale: Locale): ScoreFactor {
  if (languages.includes('kn')) {
    return { factor: 'language', points: 10, max: 10, detailKey: 'match.language.kannada' };
  }
  if (languages.includes(LOCALE_LANGUAGE[ownerLocale])) {
    return { factor: 'language', points: 6, max: 10, detailKey: 'match.language.other' };
  }
  return { factor: 'language', points: 2, max: 10, detailKey: 'match.language.none' };
}

export function completenessFactor(worker: MatchWorker): ScoreFactor {
  const extras = (worker.wagePreference ? 1 : 0) + (worker.transport !== 'NONE' ? 1 : 0);
  return {
    factor: 'completeness',
    points: 3 + extras,
    max: 5,
    detailKey: extras === 2 ? 'match.completeness.full' : 'match.completeness.basic',
  };
}

/**
 * Applies the hard filters first (location, radius, skill, availability), then scores 0-100.
 * `radiusOverrideKm` replaces the request's own radius for this evaluation only.
 */
export function evaluateCandidate(
  request: MatchRequest,
  worker: MatchWorker,
  radiusOverrideKm?: number,
): Evaluation {
  if (!hasCoordinates(worker.homeArea)) return { eligible: false, reason: 'NO_LOCATION' };

  const distanceKm = haversineKm(request.location, worker.homeArea);
  const radius = effectiveRadiusKm(
    radiusOverrideKm ?? request.searchRadiusKm,
    worker.searchRadiusKm,
  );
  if (!isWithinRadius(distanceKm, radius)) return { eligible: false, reason: 'OUT_OF_RADIUS' };

  const skill = skillFactor(worker.skills, request);
  if (!skill) return { eligible: false, reason: 'NO_SKILL' };

  const availability = availabilityFactor(worker.availability, request);
  if (!availability) return { eligible: false, reason: 'NO_AVAILABILITY' };

  const factors = [
    skill,
    distanceFactor(distanceKm, radius),
    availability,
    wageFactor(worker.wagePreference, request.wage),
    languageFactor(worker.languages, request.ownerLocale),
    completenessFactor(worker),
  ];
  const score = factors.reduce((sum, factor) => sum + factor.points, 0);
  return { eligible: true, score, distanceKm, effectiveRadiusKm: radius, factors };
}

export interface RankedMatch {
  worker: MatchWorker;
  score: number;
  distanceKm: number;
}

/** Score descending, distance ascending, profile creation ascending, worker ID ascending. */
export function compareMatches(a: RankedMatch, b: RankedMatch): number {
  if (b.score !== a.score) return b.score - a.score;
  if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
  const created = a.worker.createdAt.getTime() - b.worker.createdAt.getTime();
  if (created !== 0) return created;
  return a.worker.userId < b.worker.userId ? -1 : a.worker.userId > b.worker.userId ? 1 : 0;
}
