import {
  buildSyntheticStreetGrid,
  pickAccessibleStreetPointInZone,
  StreetGraph,
} from './botStreetGraph';
import { distanceMeters } from './zones';

export type RedLightPhase = 'green' | 'warning' | 'red';

export interface RedLightSnapshot {
  phase: RedLightPhase;
  cycleIndex: number;
  phaseElapsedSec: number;
  phaseRemainingSec: number;
  cycleStartSec: number;
  redStartSec: number | null;
}

function seededUnit(seedA: number, seedB: number): number {
  const x = Math.sin(seedA * 12.9898 + seedB * 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Calcula de forma 100% determinista el estado de Luz Verde / Ámbar / Luz Roja
 * sincronizado entre todos los móviles a partir del reloj de la partida.
 */
export function evaluateRedLightGreenLight(params: {
  huntElapsedSec: number;
  startedAtMs: number;
  greenSec?: number;
  redSec?: number;
}): RedLightSnapshot {
  const elapsed = Math.max(0, params.huntElapsedSec);
  const baseGreen = Math.max(4, Math.min(120, params.greenSec ?? 14));
  const baseRed = Math.max(2, Math.min(60, params.redSec ?? 7));
  const seedBase = Math.floor((params.startedAtMs || 1) / 1000) % 100000;

  let cursor = 0;
  for (let cycleIndex = 0; cycleIndex < 600; cycleIndex++) {
    const jitterGreen = 0.8 + seededUnit(seedBase, cycleIndex * 2 + 1) * 0.4; // 0.80 .. 1.20
    const jitterRed = 0.8 + seededUnit(seedBase, cycleIndex * 2 + 2) * 0.4;
    const gDur = Math.max(4, Number((baseGreen * jitterGreen).toFixed(1)));
    const rDur = Math.max(2, Number((baseRed * jitterRed).toFixed(1)));
    const warnDur = Math.min(2.6, Math.max(1.4, Number((gDur * 0.24).toFixed(1))));
    const cycleTotal = gDur + rDur;

    if (elapsed < cursor + cycleTotal || cycleIndex === 599) {
      const local = Math.max(0, elapsed - cursor);
      if (local < gDur - warnDur) {
        return {
          phase: 'green',
          cycleIndex,
          phaseElapsedSec: local,
          phaseRemainingSec: Math.max(0, gDur - warnDur - local),
          cycleStartSec: cursor,
          redStartSec: null,
        };
      }
      if (local < gDur) {
        return {
          phase: 'warning',
          cycleIndex,
          phaseElapsedSec: local - (gDur - warnDur),
          phaseRemainingSec: Math.max(0, gDur - local),
          cycleStartSec: cursor,
          redStartSec: null,
        };
      }
      return {
        phase: 'red',
        cycleIndex,
        phaseElapsedSec: local - gDur,
        phaseRemainingSec: Math.max(0, cycleTotal - local),
        cycleStartSec: cursor,
        redStartSec: cursor + gDur,
      };
    }

    cursor += cycleTotal;
  }

  return {
    phase: 'green',
    cycleIndex: 0,
    phaseElapsedSec: 0,
    phaseRemainingSec: baseGreen,
    cycleStartSec: 0,
    redStartSec: null,
  };
}

/**
 * Elige un punto accesible dentro de la zona segura para hacer caer un Drop táctico.
 * Prioriza calles/plazas reales del grafo OSM; si aún no llegó, usa una malla urbana segura.
 */
export function computeDropSpawnPoint(params: {
  streetGraph?: StreetGraph | null;
  safeCenter: { lat: number; lng: number };
  safeRadiusM: number;
  existingDrops?: Array<{ lat: number; lng: number }>;
}): { lat: number; lng: number } {
  const { streetGraph, safeCenter, safeRadiusM, existingDrops = [] } = params;
  const targetMaxR = Math.max(16, Math.min(safeRadiusM * 0.72, safeRadiusM - 15));

  const graphMatchesZone =
    streetGraph &&
    streetGraph.nodeIds.length > 0 &&
    distanceMeters(
      streetGraph.centerLat,
      streetGraph.centerLng,
      safeCenter.lat,
      safeCenter.lng
    ) <= Math.max(2500, streetGraph.radiusM + safeRadiusM + 600);

  if (graphMatchesZone && streetGraph) {
    const picked = pickAccessibleStreetPointInZone(
      streetGraph,
      safeCenter,
      targetMaxR,
      existingDrops
    );
    if (picked) return picked;
  }

  const fallbackGrid = buildSyntheticStreetGrid(
    safeCenter.lat,
    safeCenter.lng,
    Math.max(140, safeRadiusM)
  );
  const gridPicked = pickAccessibleStreetPointInZone(
    fallbackGrid,
    safeCenter,
    targetMaxR,
    existingDrops
  );
  if (gridPicked) return gridPicked;

  const angle = Math.random() * Math.PI * 2;
  const dist = Math.min(targetMaxR, Math.max(12, targetMaxR * (0.25 + Math.random() * 0.5)));
  const metersPerDegLng = Math.max(
    20000,
    111320 * Math.cos((safeCenter.lat * Math.PI) / 180)
  );
  return {
    lat: safeCenter.lat + (Math.sin(angle) * dist) / 111320,
    lng: safeCenter.lng + (Math.cos(angle) * dist) / metersPerDegLng,
  };
}
