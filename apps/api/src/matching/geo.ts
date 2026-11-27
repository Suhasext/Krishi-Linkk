const EARTH_RADIUS_KM = 6371;
const DEGREES_TO_RADIANS = Math.PI / 180;

/** Tolerance so a point exactly on the radius (for example 15.0 km) is included despite float error. */
export const RADIUS_EPSILON_KM = 1e-9;

export interface GeoPoint {
  lat: number;
  lng: number;
}

export function hasCoordinates(
  place: { lat?: number | null; lng?: number | null } | null | undefined,
): place is GeoPoint {
  return (
    !!place &&
    typeof place.lat === 'number' &&
    typeof place.lng === 'number' &&
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lng)
  );
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = (b.lat - a.lat) * DEGREES_TO_RADIANS;
  const dLng = (b.lng - a.lng) * DEGREES_TO_RADIANS;
  const lat1 = a.lat * DEGREES_TO_RADIANS;
  const lat2 = b.lat * DEGREES_TO_RADIANS;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Radius is a hard filter: a result is included when distance <= radius. */
export function isWithinRadius(distanceKm: number, radiusKm: number): boolean {
  return distanceKm <= radiusKm + RADIUS_EPSILON_KM;
}

/** Owner-side matches are mutual: the smaller of the request's radius and the worker's radius. */
export function effectiveRadiusKm(requestRadiusKm: number, workerRadiusKm: number): number {
  return Math.min(requestRadiusKm, workerRadiusKm);
}

/** Only a rounded distance (nearest km) is ever returned to clients. */
export function roundDistanceKm(distanceKm: number): number {
  return Math.round(distanceKm);
}

/** A point `northKm` due north of `origin`. Used by seed fixtures and tests. */
export function pointNorthOf(origin: GeoPoint, northKm: number): GeoPoint {
  return { lat: origin.lat + northKm / EARTH_RADIUS_KM / DEGREES_TO_RADIANS, lng: origin.lng };
}
