export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_METERS = 6371000;

/**
 * Generates a closed GeoJSON Polygon approximating a circle in meters around (lat, lng).
 */
export function buildCircleFeatureCollection(
  centerLat: number,
  centerLng: number,
  radiusMeters: number,
  id = 'circle',
  steps = 64
): GeoJSON.FeatureCollection {
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0) {
    return { type: 'FeatureCollection', features: [] };
  }

  const latRad = (centerLat * Math.PI) / 180;
  const angularDistance = radiusMeters / EARTH_RADIUS_METERS;
  const ring: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const bearing = (i * 2 * Math.PI) / steps;
    const sinLat =
      Math.sin(latRad) * Math.cos(angularDistance) +
      Math.cos(latRad) * Math.sin(angularDistance) * Math.cos(bearing);
    const destLatRad = Math.asin(Math.max(-1, Math.min(1, sinLat)));
    const destLngRad =
      ((centerLng * Math.PI) / 180) +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latRad),
        Math.cos(angularDistance) - Math.sin(latRad) * Math.sin(destLatRad)
      );

    ring.push([
      (destLngRad * 180) / Math.PI,
      (destLatRad * 180) / Math.PI,
    ]);
  }

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id,
        properties: { id, radiusMeters },
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
      },
    ],
  };
}

/**
 * Converts routeSegments (`LatLngPoint[][]`) into GeoJSON LineStrings for MapLibre.
 */
export function buildRouteFeatureCollection(
  segments: LatLngPoint[][]
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];

  segments.forEach((segment, idx) => {
    if (!Array.isArray(segment) || segment.length < 2) return;
    features.push({
      type: 'Feature',
      id: `seg-${idx}`,
      properties: { segmentIndex: idx },
      geometry: {
        type: 'LineString',
        coordinates: segment.map((pt) => [pt.longitude, pt.latitude]),
      },
    });
  });

  return {
    type: 'FeatureCollection',
    features,
  };
}

/**
 * Computes [west, south, east, north] bounds for fitting a recorded route on screen.
 */
export function calculateBoundsFromSegments(
  segments: LatLngPoint[][]
): [number, number, number, number] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  let count = 0;

  for (const seg of segments) {
    for (const pt of seg) {
      if (pt.longitude < west) west = pt.longitude;
      if (pt.longitude > east) east = pt.longitude;
      if (pt.latitude < south) south = pt.latitude;
      if (pt.latitude > north) north = pt.latitude;
      count++;
    }
  }

  if (count === 0) return null;
  return [west, south, east, north];
}
