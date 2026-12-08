import { ORIGIN, type Point, type TariffZone } from './pricing';

import { zoneFromAddress } from './tariffZones';

export const MAP_BOUNDS: [Point, Point] = [[-99.4, 19.12], [-98.94, 19.61]];

export type PlaceMatch = { label: string; point: Point; approximate: boolean; zone?: TariffZone };

export function isInMapBounds([lng, lat]: Point) {
  const [[west, south], [east, north]] = MAP_BOUNDS;
  return lng >= west && lng <= east && lat >= south && lat <= north;
}

const nomaddicts: PlaceMatch = {
  label: 'Hostal Nomaddicts — Av. Chapultepec 79',
  point: ORIGIN,
  approximate: false,
};

const nonVenueTags = new Set(['place', 'boundary', 'highway', 'natural', 'landuse', 'waterway']);

function placeMatches(payload: unknown, preferPrecise = true): PlaceMatch[] {
  if (!payload || typeof payload !== 'object' || !('features' in payload) || !Array.isArray(payload.features)) {
    throw new Error('Invalid place search response');
  }

  const matches = new Map<string, PlaceMatch>();
  for (const feature of payload.features) {
    const coords = feature?.geometry?.coordinates;
    if (feature?.geometry?.type !== 'Point' || !Array.isArray(coords)) continue;
    const [lng, lat] = coords;
    if (typeof lng !== 'number' || typeof lat !== 'number') continue;
    const point: Point = [lng, lat];
    if (!isInMapBounds(point)) continue;

    const properties = feature.properties;
    const field = (key: string) => typeof properties?.[key] === 'string' ? properties[key].trim() as string : '';
    const name = field('name');
    const layer = field('type');
    const tag = field('osm_key');
    const street = field('street') || (layer === 'street' || tag === 'highway' ? name : '');
    // Photon indexes named establishments in both its house and other layers.
    const venue = (!layer || layer === 'house' || layer === 'other')
      && (layer || tag) && !nonVenueTags.has(tag) && name !== street ? name : '';
    if (!street && !venue) continue;

    const number = field('housenumber');
    const address = street ? [street, number].filter(Boolean).join(' ') : '';
    const locality = field('district') || field('locality');
    const label = [venue, address, locality, field('postcode'), field('city')]
      .filter((part, index, parts) => part && parts.indexOf(part) === index).join(', ');
    // Keep branches with the same name when the provider gives different locations.
    const key = venue ? `${label}:${point.join(',')}` : label;
    const zone = zoneFromAddress(field('locality'), field('district'), field('neighbourhood'), field('suburb'));
    if (!matches.has(key)) matches.set(key, { point, label, zone, approximate: !venue && !number });
  }
  const places = [...matches.values()];
  if (preferPrecise) places.sort((a, b) => Number(a.approximate) - Number(b.approximate));
  return places.slice(0, 6);
}

export async function searchPlaces(query: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const term = query.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // Resolve the known address to the same point the calculator uses as its origin.
  const isNomaddicts = /\bnomaddicts\b|\bchapultepec (?:no |num |numero )?79\b|\b79 (?:av |avenida )?chapultepec\b/.test(term);
  if (isNomaddicts && isInMapBounds(nomaddicts.point)) return [nomaddicts];

  const url = new URL('https://photon.komoot.io/api/');
  url.search = new URLSearchParams({
    q: query,
    bbox: MAP_BOUNDS.flat().join(','),
    countrycode: 'MX',
    limit: '12',
  }).toString();
  url.searchParams.append('layer', 'house');
  url.searchParams.append('layer', 'street');
  url.searchParams.append('layer', 'other');
  const response = await fetch(url, { signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Place search unavailable');
  return placeMatches(await response.json());
}

export async function findPlaceNearPin([lng, lat]: Point, signal: AbortSignal) {
  const url = new URL('https://photon.komoot.io/reverse');
  url.search = new URLSearchParams({ lon: String(lng), lat: String(lat), radius: '0.12', limit: '5' }).toString();
  url.searchParams.append('layer', 'house');
  url.searchParams.append('layer', 'street');
  url.searchParams.append('layer', 'other');
  const response = await fetch(url, { signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Pin address lookup unavailable');
  return placeMatches(await response.json(), false)[0];
}
