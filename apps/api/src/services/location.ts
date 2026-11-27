import { findPlace, type PlaceSelection, type PublicLocation } from '@krishilink/shared';
import { AppError } from '../http/envelope';
import { hasCoordinates, type GeoPoint } from '../matching/geo';

export interface StoredLocation {
  district: string;
  taluk: string;
  village?: string;
  lat: number;
  lng: number;
}

/** Resolves a chosen place to approximate stored coordinates (taluk centre). */
export function resolvePlace(selection: PlaceSelection, field: string): StoredLocation {
  const place = findPlace(selection.place);
  if (!place) {
    throw new AppError('VALIDATION_ERROR', [
      { path: field, messageKey: 'validation.place.required', code: 'invalid_enum_value' },
    ]);
  }
  return {
    district: place.district,
    taluk: place.key,
    ...(selection.village ? { village: selection.village } : {}),
    lat: place.lat,
    lng: place.lng,
  };
}

interface LocationLike {
  district?: string | null;
  taluk?: string | null;
  village?: string | null;
  lat?: number | null;
  lng?: number | null;
}

/** The only location shape that leaves the server: no latitude or longitude. */
export function publicLocation(location: LocationLike | null | undefined): PublicLocation | null {
  if (!location?.district) return null;
  return {
    district: location.district,
    place: location.taluk ?? null,
    village: location.village ?? null,
  };
}

export function pointOf(location: LocationLike | null | undefined): GeoPoint | null {
  return hasCoordinates(location) ? { lat: location.lat, lng: location.lng } : null;
}
