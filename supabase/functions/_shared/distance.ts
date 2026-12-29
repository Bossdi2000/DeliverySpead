import { geocodeLookup, locationNotFoundHint } from "./geocode.ts";

const USER_AGENT = "DeliverySPEED-Logistics/1.0 (quotation service)";

type GeoPoint = { lat: number; lon: number; displayName: string };

async function resolvePoint(address: string): Promise<GeoPoint> {
  const hit = await geocodeLookup(address);
  if (!hit) {
    throw new Error(`Could not find location "${address}". ${locationNotFoundHint()}`);
  }
  return { lat: hit.lat, lon: hit.lng, displayName: hit.address };
}

function haversineKm(aLat: number, aLon: number, bLat: number, bLon: number) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export async function computeRoute(originAddress: string, destinationAddress: string) {
  const origin = await resolvePoint(originAddress);
  const destination = await resolvePoint(destinationAddress);

  const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}?overview=false`;
  try {
    const resp = await fetch(osrmUrl, { headers: { "User-Agent": USER_AGENT } });
    if (resp.ok) {
      const data = await resp.json();
      const route = data.routes?.[0];
      if (route && Number.isFinite(route.distance)) {
        return {
          distanceKm: Number(route.distance) / 1000,
          durationMin: route.duration != null ? Math.round(Number(route.duration) / 60) : null,
          geocodedOrigin: origin.displayName,
          geocodedDestination: destination.displayName,
          distanceSource: "OSRM road route"
        };
      }
    }
  } catch (_) { /* fall back */ }

  const straightKm = haversineKm(origin.lat, origin.lon, destination.lat, destination.lon);
  return {
    distanceKm: straightKm * 1.3,
    durationMin: Math.round((straightKm * 1.3) / 60 * 60),
    geocodedOrigin: origin.displayName,
    geocodedDestination: destination.displayName,
    distanceSource: "Estimated distance (no drivable route)"
  };
}
