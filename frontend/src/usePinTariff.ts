import { useEffect, useState } from 'react';
import { findPlaceNearPin } from './mapSearch';
import { ORIGIN, type Point, type TariffZone } from './pricing';
import { zoneAtPoint } from './tariffZones';

export type PinLocation = { point: Point; label: string; zone?: TariffZone };
type ResolvedPin = { location: PinLocation; zone: TariffZone; label: string };

export function usePinTariff(location: PinLocation) {
  const [result, setResult] = useState<ResolvedPin | null>(null);
  const isOrigin = location.point[0] === ORIGIN[0] && location.point[1] === ORIGIN[1];
  const knownZone = isOrigin ? 'chapultepec' : location.zone;

  useEffect(() => {
    if (knownZone) return;
    const controller = new AbortController();
    const fallback = () => ({ location, zone: zoneAtPoint(location.point), label: location.label });
    const timeout = window.setTimeout(() => {
      controller.abort();
      setResult(fallback());
    }, 3500);
    // Coalesce quick successive taps. Drags only submit a position on release.
    const start = window.setTimeout(async () => {
      try {
        const address = await findPlaceNearPin(location.point, controller.signal);
        if (!controller.signal.aborted) setResult({
          location, zone: address?.zone ?? zoneAtPoint(location.point),
          label: location.label || (address ? 'Cerca de ' + address.label : ''),
        });
      } catch {
        if (!controller.signal.aborted) setResult(fallback());
      } finally {
        window.clearTimeout(timeout);
      }
    }, 250);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [location, knownZone]);

  if (knownZone) return { zone: knownZone, label: location.label };
  return result?.location === location ? result : null;
}
