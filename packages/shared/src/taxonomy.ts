export const CROP_KEYS = [
  'coffee',
  'paddy',
  'ragi',
  'arecanut',
  'coconut',
  'pepper',
  'banana',
  'sugarcane',
  'vegetables',
] as const;
export type CropKey = (typeof CROP_KEYS)[number];

export const TASK_KEYS = [
  'harvesting',
  'picking',
  'pruning',
  'weeding',
  'planting',
  'transplanting',
  'sprayingSupport',
  'sorting',
  'drying',
  'packing',
  'nurseryWork',
  'estateMaintenance',
] as const;
export type TaskKey = (typeof TASK_KEYS)[number];

export const DISTRICT_KEYS = [
  'chikkamagaluru',
  'kodagu',
  'hassan',
  'shivamogga',
  'dakshinaKannada',
  'udupi',
  'mysuru',
  'mandya',
] as const;
export type DistrictKey = (typeof DISTRICT_KEYS)[number];

export const TAXONOMY_KINDS = ['CROP', 'TASK', 'DISTRICT'] as const;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];

export const TAXONOMY_KEYS: Record<TaxonomyKind, readonly string[]> = {
  CROP: CROP_KEYS,
  TASK: TASK_KEYS,
  DISTRICT: DISTRICT_KEYS,
};

export interface Place {
  key: string;
  district: DistrictKey;
  lat: number;
  lng: number;
}

/** Approximate taluk-centre points. Users pick a place, so exact home addresses are never collected. */
export const PLACES = [
  { key: 'chikkamagaluru', district: 'chikkamagaluru', lat: 13.3161, lng: 75.772 },
  { key: 'mudigere', district: 'chikkamagaluru', lat: 13.133, lng: 75.64 },
  { key: 'koppa', district: 'chikkamagaluru', lat: 13.534, lng: 75.358 },
  { key: 'kadur', district: 'chikkamagaluru', lat: 13.552, lng: 76.01 },
  { key: 'madikeri', district: 'kodagu', lat: 12.4244, lng: 75.7382 },
  { key: 'virajpet', district: 'kodagu', lat: 12.196, lng: 75.804 },
  { key: 'hassan', district: 'hassan', lat: 13.0072, lng: 76.1004 },
  { key: 'sakleshpur', district: 'hassan', lat: 12.944, lng: 75.785 },
  { key: 'shivamoggaTown', district: 'shivamogga', lat: 13.9299, lng: 75.5681 },
  { key: 'thirthahalli', district: 'shivamogga', lat: 13.689, lng: 75.236 },
  { key: 'mangaluru', district: 'dakshinaKannada', lat: 12.9141, lng: 74.856 },
  { key: 'puttur', district: 'dakshinaKannada', lat: 12.76, lng: 75.201 },
  { key: 'udupiTown', district: 'udupi', lat: 13.3409, lng: 74.7421 },
  { key: 'kundapura', district: 'udupi', lat: 13.631, lng: 74.693 },
  { key: 'mysuruCity', district: 'mysuru', lat: 12.2958, lng: 76.6394 },
  { key: 'hunsur', district: 'mysuru', lat: 12.304, lng: 76.29 },
  { key: 'mandyaTown', district: 'mandya', lat: 12.5218, lng: 76.8951 },
  { key: 'maddur', district: 'mandya', lat: 12.584, lng: 77.044 },
  { key: 'srirangapatna', district: 'mandya', lat: 12.418, lng: 76.693 },
] as const satisfies readonly Place[];
export type PlaceKey = (typeof PLACES)[number]['key'];

export const PLACE_KEYS = PLACES.map((place) => place.key) as [PlaceKey, ...PlaceKey[]];

export function findPlace(key: string): Place | undefined {
  return PLACES.find((place) => place.key === key);
}
