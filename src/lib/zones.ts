import {
  DEFAULT_ZONES_CONFIG,
  ExtractionBeacon,
  RoomRules,
  StormZonePhase,
  ZonesConfig,
} from '../types/game';

const EARTH_RADIUS_M = 6371000;
export const VALENCIA_CENTER = { lat: 39.4699, lng: -0.3763 } as const;
export const MIN_ZONES_COUNT = 1;
export const MIN_ZONE_RADIUS_M = 1;

export function offsetLatLng(
  lat: number,
  lng: number,
  distanceMeters: number,
  bearingRad: number
): { lat: number; lng: number } {
  if (distanceMeters <= 0) return { lat, lng };
  const latRad = (lat * Math.PI) / 180;
  const lngRad = (lng * Math.PI) / 180;
  const angularDist = distanceMeters / EARTH_RADIUS_M;

  const nextLatRad = Math.asin(
    Math.sin(latRad) * Math.cos(angularDist) +
      Math.cos(latRad) * Math.sin(angularDist) * Math.cos(bearingRad)
  );
  const nextLngRad =
    lngRad +
    Math.atan2(
      Math.sin(bearingRad) * Math.sin(angularDist) * Math.cos(latRad),
      Math.cos(angularDist) - Math.sin(latRad) * Math.sin(nextLatRad)
    );

  return {
    lat: Number(((nextLatRad * 180) / Math.PI).toFixed(6)),
    lng: Number(((nextLngRad * 180) / Math.PI).toFixed(6)),
  };
}

export function distanceMeters(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number
): number {
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const lat1 = (aLat * Math.PI) / 180;
  const lat2 = (bLat * Math.PI) / 180;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Calcula el punto más cercano del borde de la zona segura desde la posición del jugador
 * para trazar una línea recta hacia fuera de la tormenta.
 */
export function getClosestSafePoint(
  centerLat: number,
  centerLng: number,
  radiusMeters: number,
  playerLat: number,
  playerLng: number
): { lat: number; lng: number } {
  const lat1 = (centerLat * Math.PI) / 180;
  const lat2 = (playerLat * Math.PI) / 180;
  const dLng = ((playerLng - centerLng) * Math.PI) / 180;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const bearing = Math.atan2(y, x);

  const targetRadius = Math.max(0, radiusMeters - 2);
  return offsetLatLng(centerLat, centerLng, targetRadius, bearing);
}

export function clampChildInsideParent(
  parent: StormZonePhase,
  child: StormZonePhase
): StormZonePhase {
  const safeRadius = Math.min(child.radius, Math.max(MIN_ZONE_RADIUS_M, parent.radius - 10));
  const maxOffset = Math.max(0, parent.radius - safeRadius);
  const dist = distanceMeters(parent.lat, parent.lng, child.lat, child.lng);
  if (dist <= maxOffset || dist === 0) {
    return { ...child, radius: safeRadius };
  }
  const bearing = Math.atan2(
    (child.lng - parent.lng) * Math.cos((parent.lat * Math.PI) / 180),
    child.lat - parent.lat
  );
  const clamped = offsetLatLng(parent.lat, parent.lng, maxOffset * 0.96, bearing);
  return {
    ...child,
    lat: clamped.lat,
    lng: clamped.lng,
    radius: safeRadius,
  };
}

export function generateRandomZones(options: {
  anchorLat: number;
  anchorLng: number;
  count: number;
  initialRadius?: number;
  defaultWaitSec?: number;
  defaultShrinkSec?: number;
}): StormZonePhase[] {
  const count = Math.max(MIN_ZONES_COUNT, Math.round(options.count));
  const initialRadius = Math.max(
    MIN_ZONE_RADIUS_M,
    Math.round(options.initialRadius ?? 900)
  );
  const baseWait = Math.max(1, Math.round(options.defaultWaitSec ?? 90));
  const baseShrink = Math.max(1, Math.round(options.defaultShrinkSec ?? 45));

  const zones: StormZonePhase[] = [
    {
      id: 'z1',
      lat: Number(options.anchorLat.toFixed(6)),
      lng: Number(options.anchorLng.toFixed(6)),
      radius: initialRadius,
      waitTimeSec: baseWait,
      shrinkTimeSec: baseShrink,
    },
  ];

  for (let i = 1; i < count; i++) {
    const prev = zones[i - 1];
    const ratio = 0.48 + Math.random() * 0.14;
    const rawRadius = Math.max(1, Math.round((prev.radius * ratio) / 5) * 5);
    const radius = Math.max(
      MIN_ZONE_RADIUS_M,
      prev.radius > 10 ? Math.min(prev.radius - 1, rawRadius) : prev.radius
    );
    const maxOffset = Math.max(0, prev.radius - radius);
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.sqrt(Math.random()) * maxOffset * 0.84;
    const nextPos = offsetLatLng(prev.lat, prev.lng, dist, angle);

    const waitTimeSec = Math.max(1, Math.round((baseWait * Math.pow(0.85, i)) / 5) * 5);
    const shrinkTimeSec = Math.max(1, Math.round((baseShrink * Math.pow(0.9, i)) / 5) * 5);

    zones.push({
      id: `z${i + 1}`,
      lat: nextPos.lat,
      lng: nextPos.lng,
      radius,
      waitTimeSec,
      shrinkTimeSec,
    });
  }

  return zones;
}

export function appendNextZone(zones: StormZonePhase[]): StormZonePhase[] {
  if (zones.length === 0) {
    return structuredClone(DEFAULT_ZONES_CONFIG.zones.slice(0, 1));
  }
  const prev = zones[zones.length - 1];
  const radius = Math.max(
    MIN_ZONE_RADIUS_M,
    Math.round((prev.radius * 0.55) / 5) * 5 || Math.max(1, Math.floor(prev.radius / 2))
  );
  const maxOffset = Math.max(0, prev.radius - radius);
  const angle = Math.random() * Math.PI * 2;
  const dist = Math.sqrt(Math.random()) * maxOffset * 0.65;
  const pos = offsetLatLng(prev.lat, prev.lng, dist, angle);

  return [
    ...zones,
    {
      id: `z${zones.length + 1}`,
      lat: pos.lat,
      lng: pos.lng,
      radius,
      waitTimeSec: Math.max(5, prev.waitTimeSec - 15),
      shrinkTimeSec: Math.max(5, prev.shrinkTimeSec - 5),
    },
  ];
}

export function removeLastZone(zones: StormZonePhase[]): StormZonePhase[] {
  if (zones.length <= MIN_ZONES_COUNT) return zones;
  return zones.slice(0, zones.length - 1);
}

export function normalizeZonesConfig(rules: RoomRules): ZonesConfig {
  if (
    rules.zonesConfig &&
    Array.isArray(rules.zonesConfig.zones) &&
    rules.zonesConfig.zones.length > 0
  ) {
    return rules.zonesConfig;
  }
  return structuredClone(DEFAULT_ZONES_CONFIG);
}

export function areZonesAtDefaultValencia(zones: StormZonePhase[]): boolean {
  const first = zones[0];
  if (!first) return true;
  return (
    distanceMeters(first.lat, first.lng, VALENCIA_CENTER.lat, VALENCIA_CENTER.lng) <=
    35
  );
}

export function recenterZonesToAnchor(
  zones: StormZonePhase[],
  anchorLat: number,
  anchorLng: number
): StormZonePhase[] {
  if (!Number.isFinite(anchorLat) || !Number.isFinite(anchorLng)) {
    return zones;
  }
  if (zones.length === 0) {
    return generateRandomZones({
      anchorLat,
      anchorLng,
      count: 4,
    });
  }
  const baseLat = zones[0].lat;
  const baseLng = zones[0].lng;
  const dLat = anchorLat - baseLat;
  const dLng = anchorLng - baseLng;
  return zones.map((z) => ({
    ...z,
    lat: Number((z.lat + dLat).toFixed(6)),
    lng: Number((z.lng + dLng).toFixed(6)),
  }));
}

export function applyAnchorToRulesZones(
  rules: RoomRules,
  anchorLat: number,
  anchorLng: number
): RoomRules {
  if (!Number.isFinite(anchorLat) || !Number.isFinite(anchorLng)) {
    return rules;
  }
  const normalized = normalizeZonesConfig(rules);
  if (!areZonesAtDefaultValencia(normalized.zones)) {
    return rules;
  }
  const first = normalized.zones[0];
  const nextZones =
    normalized.mode === 'random'
      ? generateRandomZones({
          anchorLat,
          anchorLng,
          count: normalized.zones.length,
          initialRadius: first?.radius ?? 900,
          defaultWaitSec: first?.waitTimeSec ?? 90,
          defaultShrinkSec: first?.shrinkTimeSec ?? 45,
        })
      : recenterZonesToAnchor(normalized.zones, anchorLat, anchorLng);

  return {
    ...rules,
    zonesConfig: {
      ...normalized,
      zones: nextZones,
    },
  };
}

export function formatDurationSec(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins === 0) return `${rem} s`;
  if (rem === 0) return `${mins} min`;
  return `${mins}m ${rem}s`;
}

export function formatRadius(meters: number): string {
  if (meters >= 1000) {
    const km = (meters / 1000).toFixed(meters % 1000 === 0 ? 0 : 1);
    return `${km.replace('.', ',')} km`;
  }
  return `${Math.round(meters)} m`;
}

/**
 * Devuelve los dos anillos [exteriorMundial, agujeroSeguro] para dibujar la tormenta
 * estilo Fortnite en Leaflet: el interior del círculo queda limpio/sin colorear y todo
 * el exterior se tiñe de tormenta.
 */
export function getStormMaskRings(
  centerLat: number,
  centerLng: number,
  radiusMeters: number,
  segments = 72
): [[number, number][], [number, number][]] {
  // Usar una caja local amplia (±1.2°, >130 km) en lugar de ±85°/±180° evita
  // que Leaflet recorte o desincronice el polígono SVG al mover o hacer zoom en ciudad.
  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));
  const boxLat = Math.min(2.5, Math.max(1.2, (radiusMeters / 111320) * 6));
  const boxLng = Math.min(4.5, boxLat / cosLat);
  const south = Math.max(-85, centerLat - boxLat);
  const north = Math.min(85, centerLat + boxLat);
  const west = centerLng - boxLng;
  const east = centerLng + boxLng;
  const outer: [number, number][] = [
    [south, west],
    [south, east],
    [north, east],
    [north, west],
  ];
  const safeRadius = Math.max(5, radiusMeters);
  const hole: [number, number][] = [];
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const pt = offsetLatLng(centerLat, centerLng, safeRadius, angle);
    hole.push([pt.lat, pt.lng]);
  }
  return [outer, hole];
}

export interface StormProgressSnapshot {
  phaseIndex: number;
  stage: 'waiting' | 'shrinking' | 'final';
  remainingSec: number;
  currentLat: number;
  currentLng: number;
  currentRadius: number;
  nextZone: StormZonePhase | null;
}

export function evaluateStormAtElapsed(
  zones: StormZonePhase[],
  elapsedSec: number
): StormProgressSnapshot {
  if (zones.length === 0) {
    return {
      phaseIndex: 0,
      stage: 'final',
      remainingSec: 0,
      currentLat: VALENCIA_CENTER.lat,
      currentLng: VALENCIA_CENTER.lng,
      currentRadius: 500,
      nextZone: null,
    };
  }

  let cursor = Math.max(0, elapsedSec);

  for (let i = 0; i < zones.length; i++) {
    const curr = zones[i];
    const next = zones[i + 1] || null;

    if (cursor < curr.waitTimeSec) {
      return {
        phaseIndex: i,
        stage: next ? 'waiting' : 'final',
        remainingSec: Math.max(0, curr.waitTimeSec - cursor),
        currentLat: curr.lat,
        currentLng: curr.lng,
        currentRadius: curr.radius,
        nextZone: next,
      };
    }
    cursor -= curr.waitTimeSec;

    if (!next) {
      return {
        phaseIndex: i,
        stage: 'final',
        remainingSec: 0,
        currentLat: curr.lat,
        currentLng: curr.lng,
        currentRadius: curr.radius,
        nextZone: null,
      };
    }

    const shrink = Math.max(1, next.shrinkTimeSec);
    if (cursor < shrink) {
      const t = Math.min(1, Math.max(0, cursor / shrink));
      return {
        phaseIndex: i,
        stage: 'shrinking',
        remainingSec: Math.max(0, shrink - cursor),
        currentLat: curr.lat + (next.lat - curr.lat) * t,
        currentLng: curr.lng + (next.lng - curr.lng) * t,
        currentRadius: curr.radius + (next.radius - curr.radius) * t,
        nextZone: next,
      };
    }
    cursor -= shrink;
  }

  const last = zones[zones.length - 1];
  return {
    phaseIndex: zones.length - 1,
    stage: 'final',
    remainingSec: 0,
    currentLat: last.lat,
    currentLng: last.lng,
    currentRadius: last.radius,
    nextZone: null,
  };
}

/**
 * Genera una Baliza de Extracción dentro de la zona segura final para que los fugitivos
 * puedan ganar si llegan a ella cuando se desbloquee (además de sobrevivir al tiempo límite).
 */
export function generateExtractionBeacon(
  zones: StormZonePhase[],
  roundDurationMin: number,
  radiusM = 25
): ExtractionBeacon {
  const targetZone = zones[zones.length - 1] ?? {
    lat: VALENCIA_CENTER.lat,
    lng: VALENCIA_CENTER.lng,
    radius: 250,
    waitTimeSec: 60,
    shrinkTimeSec: 30,
  };

  const maxOffset = Math.max(0, targetZone.radius - 30) * 0.55;
  const dist = Math.sqrt(Math.random()) * maxOffset;
  const angle = Math.random() * Math.PI * 2;
  const pos = offsetLatLng(targetZone.lat, targetZone.lng, dist, angle);

  const totalStormSec = zones.reduce((acc, z, idx) => {
    if (idx === 0) return acc + z.waitTimeSec;
    return acc + z.shrinkTimeSec + z.waitTimeSec;
  }, 0);

  const totalRoundSec = Math.max(30, roundDurationMin * 60);
  const targetUnlock = Math.min(
    Math.round(totalRoundSec * 0.45),
    Math.max(20, Math.round(totalStormSec * 0.65))
  );
  const unlockAtSec = Math.max(
    15,
    Math.min(targetUnlock, Math.max(15, totalRoundSec - 20))
  );

  return {
    lat: pos.lat,
    lng: pos.lng,
    radiusM,
    unlockAtSec,
  };
}

/**
 * Busca en OpenStreetMap (Overpass API) una calle peatonal, plaza, parque o vía pública
 * caminable dentro de la zona segura final (evitando edificios privados o inaccesibles)
 * para colocar la Baliza de Extracción. Si no hay conexión o tarda > 2.5 s, usa fallback seguro.
 */
export async function generateReachableExtractionBeacon(
  zones: StormZonePhase[],
  roundDurationMin: number,
  radiusM = 25
): Promise<ExtractionBeacon> {
  const fallback = generateExtractionBeacon(zones, roundDurationMin, radiusM);
  if (typeof fetch !== 'function' || typeof window === 'undefined') {
    return fallback;
  }

  const targetZone = zones[zones.length - 1];
  if (!targetZone) return fallback;

  const queryRadius = Math.max(40, Math.round(targetZone.radius * 0.78));
  const query = `[out:json][timeout:3];(
    way["highway"~"footway|pedestrian|living_street|residential|path|cycleway|service|unclassified|tertiary|secondary"](around:${queryRadius},${targetZone.lat},${targetZone.lng});
    way["leisure"~"park|playground|pitch|garden|square"](around:${queryRadius},${targetZone.lat},${targetZone.lng});
    way["building"](around:${queryRadius},${targetZone.lat},${targetZone.lng});
  );out center 80;`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2400);

  try {
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(query)}`,
      signal: controller.signal,
    });
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      elements?: Array<{
        tags?: Record<string, string>;
        center?: { lat: number; lon: number };
        lat?: number;
        lon?: number;
      }>;
    };
    const elements = json.elements || [];
    const walkable: Array<{ lat: number; lng: number }> = [];
    const buildings: Array<{ lat: number; lng: number }> = [];

    for (const el of elements) {
      const lat = el.center?.lat ?? el.lat;
      const lng = el.center?.lon ?? el.lon;
      if (typeof lat !== 'number' || typeof lng !== 'number') continue;
      if (el.tags?.building) {
        buildings.push({ lat, lng });
      } else if (el.tags?.highway || el.tags?.leisure) {
        walkable.push({ lat, lng });
      }
    }

    const maxSafeDist = Math.max(25, targetZone.radius - Math.max(12, radiusM * 0.6));
    const safeCandidates = walkable.filter((pt) => {
      const distFromCenter = distanceMeters(
        targetZone.lat,
        targetZone.lng,
        pt.lat,
        pt.lng
      );
      if (distFromCenter > maxSafeDist) return false;
      const insideBuilding = buildings.some(
        (b) => distanceMeters(pt.lat, pt.lng, b.lat, b.lng) < 12
      );
      return !insideBuilding;
    });

    if (safeCandidates.length === 0) return fallback;
    const chosen =
      safeCandidates[Math.floor(Math.random() * safeCandidates.length)];
    return {
      ...fallback,
      lat: Number(chosen.lat.toFixed(6)),
      lng: Number(chosen.lng.toFixed(6)),
    };
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface ZoneEdgeIndicatorState {
  x: number;
  y: number;
  angleDeg: number;
  distanceM: number;
}

export function computeZoneEdgeIndicator(params: {
  bounds: { north: number; south: number; east: number; west: number };
  viewportWidth: number;
  viewportHeight: number;
  zoneLat: number;
  zoneLng: number;
  zoneRadiusM: number;
  zoneScreenPoint: { x: number; y: number };
  padding?: { top: number; right: number; bottom: number; left: number };
}): ZoneEdgeIndicatorState | null {
  const {
    bounds,
    viewportWidth,
    viewportHeight,
    zoneLat,
    zoneLng,
    zoneRadiusM,
    zoneScreenPoint,
  } = params;
  if (viewportWidth <= 0 || viewportHeight <= 0) return null;

  const clampedLat = Math.max(bounds.south, Math.min(bounds.north, zoneLat));
  const clampedLng = Math.max(bounds.west, Math.min(bounds.east, zoneLng));
  const distToViewportM = distanceMeters(clampedLat, clampedLng, zoneLat, zoneLng);

  if (distToViewportM <= zoneRadiusM) {
    return null;
  }

  const pad = params.padding ?? { top: 68, right: 36, bottom: 54, left: 36 };
  const cx = viewportWidth / 2;
  const cy = viewportHeight / 2;
  const dx = zoneScreenPoint.x - cx;
  const dy = zoneScreenPoint.y - cy;

  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return null;
  }

  const minX = Math.min(cx, pad.left);
  const maxX = Math.max(cx, viewportWidth - pad.right);
  const minY = Math.min(cy, pad.top);
  const maxY = Math.max(cy, viewportHeight - pad.bottom);

  let t = Infinity;
  if (dx > 0.0001) t = Math.min(t, (maxX - cx) / dx);
  else if (dx < -0.0001) t = Math.min(t, (minX - cx) / dx);
  if (dy > 0.0001) t = Math.min(t, (maxY - cy) / dy);
  else if (dy < -0.0001) t = Math.min(t, (minY - cy) / dy);

  const clampedT = Number.isFinite(t) ? Math.max(0, t) : 0;
  const x = Math.round(cx + dx * clampedT);
  const y = Math.round(cy + dy * clampedT);
  const angleDeg = Math.round((Math.atan2(dy, dx) * 180) / Math.PI + 90);

  return {
    x,
    y,
    angleDeg,
    distanceM: Math.max(0, Math.round(distToViewportM - zoneRadiusM)),
  };
}
