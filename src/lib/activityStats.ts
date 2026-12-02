export interface MatchActivityStats {
  meters: number;
  km: number;
  activeSec: number;
  caloriesKcal: number;
  estimatedSteps: number;
  avgSpeedKmh: number;
  paceMinPerKm: number | null;
}

const REFERENCE_WEIGHT_KG = 70;
const STEPS_PER_METER = 1.32;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

function estimateMetForSpeedMs(speedMs: number): number {
  if (speedMs < 0.35) return 1.7;
  if (speedMs < 1.35) {
    return lerp(2.4, 3.8, (speedMs - 0.35) / 1.0);
  }
  if (speedMs < 2.2) {
    return lerp(3.8, 6.8, (speedMs - 1.35) / 0.85);
  }
  if (speedMs < 3.4) {
    return lerp(6.8, 9.8, (speedMs - 2.2) / 1.2);
  }
  return lerp(9.8, 12.2, Math.min(1, (speedMs - 3.4) / 1.6));
}

/**
 * Calcula métricas de actividad física de una partida a partir de los metros
 * recorridos por GPS y los segundos activos de juego.
 */
export function computeMatchActivityStats(input: {
  metersWalked: number;
  activeSec: number;
}): MatchActivityStats {
  const meters = Number.isFinite(input.metersWalked)
    ? Math.max(0, Math.round(input.metersWalked))
    : 0;
  const activeSec = Number.isFinite(input.activeSec)
    ? Math.max(0, Math.round(input.activeSec))
    : 0;

  const km = meters / 1000;
  const estimatedSteps = Math.round(meters * STEPS_PER_METER);

  const rawSpeedKmh =
    activeSec > 0 ? km / (activeSec / 3600) : 0;
  const avgSpeedKmh = Math.min(28, Math.max(0, rawSpeedKmh));

  const paceMinPerKm =
    meters >= 50 && activeSec > 0
      ? Math.min(60, activeSec / 60 / km)
      : null;

  let caloriesKcal = 0;
  if (activeSec > 0) {
    const speedMs = Math.min(6.5, meters / activeSec);
    const met = estimateMetForSpeedMs(speedMs);
    caloriesKcal = Math.round(met * REFERENCE_WEIGHT_KG * (activeSec / 3600));
    if (meters >= 15 && caloriesKcal < 1) {
      caloriesKcal = 1;
    }
  } else if (meters > 0) {
    caloriesKcal = Math.max(meters >= 15 ? 1 : 0, Math.round(meters * 0.065));
  }

  return {
    meters,
    km,
    activeSec,
    caloriesKcal,
    estimatedSteps,
    avgSpeedKmh,
    paceMinPerKm,
  };
}

export function formatActivityDistance(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(2)} km`;
  }
  return `${safe.toLocaleString('es-ES')} m`;
}

export function formatActivityCalories(kcal: number): string {
  return `${Math.max(0, Math.round(kcal)).toLocaleString('es-ES')} kcal`;
}

export function formatActivitySteps(steps: number): string {
  return `${Math.max(0, Math.round(steps)).toLocaleString('es-ES')} pasos`;
}

export function formatActivityDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  if (safe < 60) return `${safe} s`;
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const remSec = safe % 60;
  if (hours > 0) {
    return `${hours} h ${mins} min`;
  }
  return `${mins}m ${String(remSec).padStart(2, '0')}s`;
}

export function formatActivityPace(paceMinPerKm: number | null): string {
  if (paceMinPerKm === null || !Number.isFinite(paceMinPerKm)) return '—';
  const wholeMin = Math.floor(paceMinPerKm);
  const secs = Math.round((paceMinPerKm - wholeMin) * 60);
  const adjMin = secs === 60 ? wholeMin + 1 : wholeMin;
  const adjSec = secs === 60 ? 0 : secs;
  return `${adjMin}:${String(adjSec).padStart(2, '0')} min/km`;
}
