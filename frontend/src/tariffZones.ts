import boundaries from './tariffBoundaries.json';
import type { Point, TariffZone } from './pricing';

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(?:colonia|col) /, '');

const namedZones = new Map<string, TariffZone>([
  ['polanco', 'polanco'], ['la condesa', 'condesa'], ['santa fe', 'santa-fe'],
]);
for (const area of boundaries) namedZones.set(normalize(area.name), area.zone as TariffZone);

// Only pass address hierarchy fields here. A street or venue can be named after another colonia.
export function zoneFromAddress(...fields: string[]): TariffZone | undefined {
  for (const field of fields) {
    const name = normalize(field);
    const zone = namedZones.get(name);
    if (zone) return zone;
    if (/^polanco (?:seccion )?(?:i{1,3}|iv|v|[1-5]|primera|segunda|tercera|cuarta|quinta)(?: seccion)?$/.test(name)) return 'polanco';
  }
}

function inRing([x, y]: Point, ring: number[][]) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
  }
  return inside;
}

// Geographic fallback when OSM has no recognizable colonia for the pin.
// Source and precision of the polygon extract are documented in docs/yoexisto-tarifas.md.
export function zoneAtPoint(point: Point): TariffZone {
  for (const { rings, zone } of boundaries) {
    if (inRing(point, rings[0]) && !rings.slice(1).some(hole => inRing(point, hole))) return zone as TariffZone;
  }
  return 'chapultepec';
}
