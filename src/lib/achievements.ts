import { MatchWinReason } from '../types/game';
import { computeMatchActivityStats } from './activityStats';
import { safeLocalGet, safeLocalRemove, safeLocalSet } from './safeStorage';

export type AchievementCategory =
  | 'presets'
  | 'infection'
  | 'objectives'
  | 'tactics'
  | 'career';

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  presets: 'Presets y Modos Extremos',
  infection: 'Modo Infección',
  objectives: 'Baliza, Contratos y Caos',
  tactics: 'Habilidades, Brújula y Ritmo',
  career: 'Carrera Legendaria, Actividad y Platino',
};

export interface PlayerStats {
  matchesPlayed: number;
  wins: number;
  hiderWins: number;
  seekerWins: number;
  totalMeters: number;
  totalCaloriesKcal: number;
  totalSteps: number;
  totalActiveSec: number;
  bestMatchMeters: number;
  bestMatchCaloriesKcal: number;
  marathonMatchHits: number;
  calorieBurnMatchHits: number;
  totalCatches: number;
  totalInfections: number;
  beaconExtractions: number;
  contractsCompleted: number;
  abilitiesUsed: number;
  winStreak: number;
  bestWinStreak: number;
  noStopWins: number;
  blackoutWins: number;
  photoCloseWins: number;
  stormEdgeWins: number;
  patientZeroSoloWins: number;
  lastHumanWins: number;
  fastDoubleInfections: number;
  clutchBeacons: number;
  tripleContractMatches: number;
  panicLastCatches: number;
  untouchableWins: number;
  urbanGhostWins: number;
  techHunterCatches: number;
  pocketPureWins: number;
  bloodhoundCatches: number;
  radioWins: number;
  recordedMatchKeys: string[];
}

export interface AchievementDef {
  id: string;
  category: AchievementCategory;
  title: string;
  description: string;
  icon: string;
  target: number;
  getValue: (stats: PlayerStats, unlockedAt: Record<string, string>) => number;
}

export interface AchievementProgress extends AchievementDef {
  current: number;
  unlocked: boolean;
  unlockedAt: string | null;
}

export interface MatchOutcomeInput {
  matchKey: string;
  didWin: boolean;
  myRole: 'seeker' | 'hider';
  winReason?: MatchWinReason;
  metersWalked: number;
  activeSec?: number;
  catchesByMe: number;
  infectionsByMe: number;
  activatedBeaconByMe: boolean;
  contractsCompletedByMe: number;
  wasEliminated?: boolean;
  antiCampEliminate?: boolean;
  hadAntiCampWarning?: boolean;
  fogEnabled?: boolean;
  fogRadiusM?: number;
  radarEnabled?: boolean;
  photoCompletedByMe?: boolean;
  nearestSeekerDistAtEndM?: number | null;
  reachedFinalZone?: boolean;
  stormOutsideTotalSec?: number;
  infectionModeEnabled?: boolean;
  isInitialSeeker?: boolean;
  initialSeekersCount?: number;
  aliveHidersAtEnd?: number;
  totalSeekersAtEnd?: number;
  hadFastDoubleInfection?: boolean;
  timeRemainingAtEndSec?: number | null;
  panicEndgameEnabled?: boolean;
  caughtLastHiderByMe?: boolean;
  myAbilityUses?: number;
  usedDecoy?: boolean;
  usedCloak?: boolean;
  hadTechHunterCatch?: boolean;
  pocketCompassRatio?: number;
  trailEnabled?: boolean;
  hotColdEnabled?: boolean;
  radioModeEnabled?: boolean;
  usedVoiceCall?: boolean;
  isDebugMode?: boolean;
}

interface StoredAchievementsData {
  stats: PlayerStats;
  unlockedAt: Record<string, string>;
}

const LEGACY_STORAGE_KEY = 'baliza_achievements_v1';
const ACHIEVEMENTS_STORAGE_KEY = 'baliza_achievements_v2';
const achievementListeners = new Set<() => void>();

function notifyAchievementListeners(): void {
  achievementListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

export function subscribeAchievements(listener: () => void): () => void {
  achievementListeners.add(listener);
  return () => {
    achievementListeners.delete(listener);
  };
}

const DEFAULT_STATS: PlayerStats = {
  matchesPlayed: 0,
  wins: 0,
  hiderWins: 0,
  seekerWins: 0,
  totalMeters: 0,
  totalCaloriesKcal: 0,
  totalSteps: 0,
  totalActiveSec: 0,
  bestMatchMeters: 0,
  bestMatchCaloriesKcal: 0,
  marathonMatchHits: 0,
  calorieBurnMatchHits: 0,
  totalCatches: 0,
  totalInfections: 0,
  beaconExtractions: 0,
  contractsCompleted: 0,
  abilitiesUsed: 0,
  winStreak: 0,
  bestWinStreak: 0,
  noStopWins: 0,
  blackoutWins: 0,
  photoCloseWins: 0,
  stormEdgeWins: 0,
  patientZeroSoloWins: 0,
  lastHumanWins: 0,
  fastDoubleInfections: 0,
  clutchBeacons: 0,
  tripleContractMatches: 0,
  panicLastCatches: 0,
  untouchableWins: 0,
  urbanGhostWins: 0,
  techHunterCatches: 0,
  pocketPureWins: 0,
  bloodhoundCatches: 0,
  radioWins: 0,
  recordedMatchKeys: [],
};

export const NON_PLATINUM_IDS = [
  'no_stop_win',
  'blackout_win',
  'photo_close_win',
  'storm_edge_win',
  'radio_operator',
  'patient_zero_solo',
  'last_human_win',
  'double_infection_fast',
  'clutch_beacon',
  'contract_triple',
  'panic_last_catch',
  'untouchable_time',
  'urban_ghost',
  'tech_hunter',
  'pocket_pure_win',
  'bloodhound_5',
  'single_match_2500m',
  'infernal_streak_5',
  'dual_legend_10',
  'ultramarathon_25k',
  'supreme_reaper_50',
  'calorie_burst_200',
  'calories_3000',
  'steps_60k',
];

export const ACHIEVEMENT_CATALOG: AchievementDef[] = [
  // Presets y Modos Extremos
  {
    id: 'no_stop_win',
    category: 'presets',
    title: 'Sin Frenos',
    description:
      'Gana 2 partidas en Sin Frenos (anti-camper mortal) sin avisos de quietud y recorriendo >= 1.800 m.',
    icon: '🏃',
    target: 2,
    getValue: (s) => s.noStopWins,
  },
  {
    id: 'blackout_win',
    category: 'presets',
    title: 'Pulso Fantasma',
    description:
      'Gana 2 partidas en Pulso Fantasma (sensor <= 45 m y sin radar) burlando la detección.',
    icon: '⚡',
    target: 2,
    getValue: (s) => s.blackoutWins,
  },
  {
    id: 'photo_close_win',
    category: 'presets',
    title: 'Blitz Fotográfico',
    description:
      'Completa el reto Foto y gana como fugitivo con un buscador a < 18 m y >= 600 m recorridos.',
    icon: '📸',
    target: 1,
    getValue: (s) => s.photoCloseWins,
  },
  {
    id: 'storm_edge_win',
    category: 'presets',
    title: 'Bailando en el Borde',
    description:
      'Llega a la última zona y aguanta >= 15 s fuera de tormenta antes de ganar en 2 partidas.',
    icon: '🌪️',
    target: 2,
    getValue: (s) => s.stormEdgeWins,
  },
  {
    id: 'radio_operator',
    category: 'presets',
    title: 'Frecuencia Limpia',
    description:
      'Gana 2 partidas con el Modo Radio activo comunicándote por llamada.',
    icon: '📻',
    target: 2,
    getValue: (s) => s.radioWins,
  },

  // Modo Infección
  {
    id: 'patient_zero_solo',
    category: 'infection',
    title: 'Paciente Cero Absoluto',
    description:
      'Empieza como único infectado inicial, infecta a >= 4 rivales y gana en solitario.',
    icon: '☣️',
    target: 1,
    getValue: (s) => s.patientZeroSoloWins,
  },
  {
    id: 'last_human_win',
    category: 'infection',
    title: 'Último Humano en Pie',
    description:
      'Gana como fugitivo en Infección siendo el último vivo contra >= 4 infectados.',
    icon: '🧬',
    target: 1,
    getValue: (s) => s.lastHumanWins,
  },
  {
    id: 'double_infection_fast',
    category: 'infection',
    title: 'Brotes en Cadena',
    description:
      'Infecta a 2 fugitivos en menos de 35 s en una misma partida en 2 ocasiones.',
    icon: '⚡',
    target: 2,
    getValue: (s) => s.fastDoubleInfections,
  },

  // Baliza, Contratos y Caos
  {
    id: 'clutch_beacon',
    category: 'objectives',
    title: 'Extracción en el Último Suspiro',
    description:
      'Activa la Baliza verde quedando < 15 s o con un buscador a < 20 m en 2 partidas.',
    icon: '🚩',
    target: 2,
    getValue: (s) => s.clutchBeacons,
  },
  {
    id: 'contract_triple',
    category: 'objectives',
    title: 'Sicario Implacable',
    description:
      'Completa >= 3 contratos asignados en una sola partida en 2 ocasiones.',
    icon: '🎯',
    target: 2,
    getValue: (s) => s.tripleContractMatches,
  },
  {
    id: 'panic_last_catch',
    category: 'objectives',
    title: 'Al Límite del Caos',
    description:
      'Atrapa al último fugitivo en los últimos 20 s con Recta Final Frenética en 2 partidas.',
    icon: '⏱️',
    target: 2,
    getValue: (s) => s.panicLastCatches,
  },

  // Habilidades, Brújula y Ritmo
  {
    id: 'untouchable_time',
    category: 'tactics',
    title: 'Intocable',
    description:
      'Gana 2 partidas como fugitivo por tiempo sin usar habilidades (0), sin baliza y recorriendo >= 800 m.',
    icon: '🛡️',
    target: 2,
    getValue: (s) => s.untouchableWins,
  },
  {
    id: 'urban_ghost',
    category: 'tactics',
    title: 'Fantasma Urbano',
    description:
      'Gana 2 partidas como fugitivo tras usar Señuelo y Silencio en la misma ronda.',
    icon: '🎭',
    target: 2,
    getValue: (s) => s.urbanGhostWins,
  },
  {
    id: 'tech_hunter',
    category: 'tactics',
    title: 'Cazador Tecnológico',
    description:
      'Atrapa o infecta a un fugitivo en < 20 s tras usar Sonar o Rastreo Rápido 3 veces.',
    icon: '📡',
    target: 3,
    getValue: (s) => s.techHunterCatches,
  },
  {
    id: 'pocket_pure_win',
    category: 'tactics',
    title: 'Modo Bolsillo Puro',
    description:
      'Gana 2 partidas usando la Brújula táctil durante >= 80 % de la cacería.',
    icon: '🧭',
    target: 2,
    getValue: (s) => s.pocketPureWins,
  },
  {
    id: 'bloodhound_5',
    category: 'tactics',
    title: 'Sabueso Implacable',
    description:
      'Consigue 15 capturas o infecciones con Modo Rastro o Frío/Caliente activos.',
    icon: '👣',
    target: 15,
    getValue: (s) => s.bloodhoundCatches,
  },
  {
    id: 'single_match_2500m',
    category: 'tactics',
    title: 'Corredor de Fondo',
    description:
      'Recorre al menos 2.500 metros (2,5 km) en una sola partida real.',
    icon: '💨',
    target: 1,
    getValue: (s) => s.marathonMatchHits,
  },

  // Carrera Legendaria, Actividad y Platino
  {
    id: 'infernal_streak_5',
    category: 'career',
    title: 'Racha Infernal x7',
    description: 'Gana 7 partidas seguidas sin perder ni ser eliminado.',
    icon: '🔥',
    target: 7,
    getValue: (s) => s.bestWinStreak,
  },
  {
    id: 'dual_legend_10',
    category: 'career',
    title: 'Leyenda Dual x15',
    description: 'Gana 15 partidas como Fugitivo y 15 como Buscador.',
    icon: '👑',
    target: 30,
    getValue: (s) => Math.min(15, s.hiderWins) + Math.min(15, s.seekerWins),
  },
  {
    id: 'ultramarathon_25k',
    category: 'career',
    title: 'Ultramaratón 75 km',
    description: 'Recorre 75.000 metros (75 km) acumulados en partidas reales.',
    icon: '🥾',
    target: 75000,
    getValue: (s) => Math.round(s.totalMeters),
  },
  {
    id: 'supreme_reaper_50',
    category: 'career',
    title: 'Segador Supremo x100',
    description: 'Acumula 100 capturas o infecciones totales.',
    icon: '💀',
    target: 100,
    getValue: (s) => s.totalCatches + s.totalInfections,
  },
  {
    id: 'calorie_burst_200',
    category: 'career',
    title: 'Sesión Explosiva',
    description: 'Quema al menos 200 kcal en una sola partida real.',
    icon: '☄️',
    target: 1,
    getValue: (s) => s.calorieBurnMatchHits,
  },
  {
    id: 'calories_3000',
    category: 'career',
    title: 'Horno Urbano',
    description: 'Quema 3.000 kcal acumuladas jugando partidas reales.',
    icon: '🌋',
    target: 3000,
    getValue: (s) => Math.round(s.totalCaloriesKcal),
  },
  {
    id: 'steps_60k',
    category: 'career',
    title: '60.000 Pasos de Caza',
    description: 'Acumula 60.000 pasos estimados corriendo y escondiéndote.',
    icon: '👟',
    target: 60000,
    getValue: (s) => Math.round(s.totalSteps),
  },
  {
    id: 'platinum_master',
    category: 'career',
    title: '100 % Platino: Señor de la Baliza',
    description: `Desbloquea los otros ${NON_PLATINUM_IDS.length} logros tryhard y consigue texto e icono 100 % personalizables.`,
    icon: '🏆',
    target: NON_PLATINUM_IDS.length,
    getValue: (_s, unlockedAt) =>
      NON_PLATINUM_IDS.filter((id) => Boolean(unlockedAt[id])).length,
  },
];

function sanitizeUnlockedMap(
  rawMap: Record<string, string> | undefined
): Record<string, string> {
  if (!rawMap || typeof rawMap !== 'object') return {};
  const validIds = new Set(ACHIEVEMENT_CATALOG.map((a) => a.id));
  const clean: Record<string, string> = {};
  Object.entries(rawMap).forEach(([k, v]) => {
    if (validIds.has(k) && typeof v === 'string') {
      clean[k] = v;
    }
  });
  return clean;
}

function readStored(): StoredAchievementsData {
  try {
    safeLocalRemove(LEGACY_STORAGE_KEY);
    const raw = safeLocalGet(ACHIEVEMENTS_STORAGE_KEY);
    if (!raw) {
      return { stats: { ...DEFAULT_STATS }, unlockedAt: {} };
    }
    const parsed = JSON.parse(raw) as Partial<StoredAchievementsData>;
    return {
      stats: {
        ...DEFAULT_STATS,
        ...(parsed.stats || {}),
        recordedMatchKeys: Array.isArray(parsed.stats?.recordedMatchKeys)
          ? parsed.stats!.recordedMatchKeys.slice(-40)
          : [],
      },
      unlockedAt: sanitizeUnlockedMap(parsed.unlockedAt),
    };
  } catch {
    return { stats: { ...DEFAULT_STATS }, unlockedAt: {} };
  }
}

function writeStored(data: StoredAchievementsData): void {
  safeLocalSet(ACHIEVEMENTS_STORAGE_KEY, JSON.stringify(data));
}

function evaluateUnlocked(data: StoredAchievementsData): AchievementDef[] {
  const newlyUnlocked: AchievementDef[] = [];
  const nowIso = new Date().toISOString();

  // Primero evaluar todos los logros principales
  for (const def of ACHIEVEMENT_CATALOG) {
    if (def.id === 'platinum_master') continue;
    if (!data.unlockedAt[def.id] && def.getValue(data.stats, data.unlockedAt) >= def.target) {
      data.unlockedAt[def.id] = nowIso;
      newlyUnlocked.push(def);
    }
  }

  // Luego evaluar el Platino en base a los logros principales completados
  const platinum = ACHIEVEMENT_CATALOG.find((d) => d.id === 'platinum_master');
  if (
    platinum &&
    !data.unlockedAt[platinum.id] &&
    platinum.getValue(data.stats, data.unlockedAt) >= platinum.target
  ) {
    data.unlockedAt[platinum.id] = nowIso;
    newlyUnlocked.push(platinum);
  }

  return newlyUnlocked;
}

export function loadStatsAndAchievements(): {
  stats: PlayerStats;
  achievements: AchievementProgress[];
} {
  const data = readStored();
  return {
    stats: data.stats,
    achievements: ACHIEVEMENT_CATALOG.map((def) => {
      const current = def.getValue(data.stats, data.unlockedAt);
      const unlockedAt = data.unlockedAt[def.id] ?? null;
      return {
        ...def,
        current,
        unlocked: Boolean(unlockedAt) || current >= def.target,
        unlockedAt,
      };
    }),
  };
}

export function resetAllAchievements(): void {
  safeLocalRemove(LEGACY_STORAGE_KEY);
  safeLocalRemove(ACHIEVEMENTS_STORAGE_KEY);
  notifyAchievementListeners();
}

export function exportAchievementsSnapshot(): StoredAchievementsData {
  return readStored();
}

export function importAchievementsSnapshot(raw: unknown): void {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Datos de logros no válidos.');
  }
  const parsed = raw as Partial<StoredAchievementsData>;
  const rawStats = (
    parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {}
  ) as Partial<PlayerStats>;
  const sanitizedStats: PlayerStats = { ...DEFAULT_STATS };
  (Object.keys(DEFAULT_STATS) as Array<keyof PlayerStats>).forEach((key) => {
    if (key === 'recordedMatchKeys') {
      sanitizedStats.recordedMatchKeys = Array.isArray(rawStats.recordedMatchKeys)
        ? rawStats.recordedMatchKeys
            .filter((k): k is string => typeof k === 'string')
            .slice(-40)
        : [];
      return;
    }
    const candidate = rawStats[key];
    if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) {
      sanitizedStats[key] = Math.round(candidate);
    }
  });
  const nextData: StoredAchievementsData = {
    stats: sanitizedStats,
    unlockedAt: sanitizeUnlockedMap(parsed.unlockedAt),
  };
  evaluateUnlocked(nextData);
  writeStored(nextData);
  notifyAchievementListeners();
}

export function resetAchievementsForTests(): void {
  resetAllAchievements();
}

export function recordAbilityUsed(options?: { isDebugMode?: boolean }): AchievementDef[] {
  if (options?.isDebugMode) {
    return [];
  }
  const data = readStored();
  data.stats.abilitiesUsed += 1;
  const newlyUnlocked = evaluateUnlocked(data);
  writeStored(data);
  notifyAchievementListeners();
  return newlyUnlocked;
}

export function recordMatchOutcome(input: MatchOutcomeInput): {
  stats: PlayerStats;
  newlyUnlocked: AchievementDef[];
} {
  const data = readStored();
  if (input.isDebugMode) {
    return { stats: data.stats, newlyUnlocked: [] };
  }
  if (input.matchKey && data.stats.recordedMatchKeys.includes(input.matchKey)) {
    return { stats: data.stats, newlyUnlocked: [] };
  }

  data.stats.matchesPlayed += 1;
  if (input.didWin) {
    data.stats.wins += 1;
    if (!input.wasEliminated) {
      data.stats.winStreak += 1;
      data.stats.bestWinStreak = Math.max(
        data.stats.bestWinStreak,
        data.stats.winStreak
      );
    } else {
      data.stats.winStreak = 0;
    }
    if (input.myRole === 'hider') {
      data.stats.hiderWins += 1;
    } else {
      data.stats.seekerWins += 1;
    }
  } else {
    data.stats.winStreak = 0;
  }

  const activity = computeMatchActivityStats({
    metersWalked: input.metersWalked,
    activeSec: input.activeSec ?? 0,
  });
  const meters = activity.meters;
  const catches = Math.max(0, input.catchesByMe);
  const infections = Math.max(0, input.infectionsByMe);
  const contracts = Math.max(0, input.contractsCompletedByMe);

  data.stats.totalMeters += meters;
  data.stats.totalCaloriesKcal += activity.caloriesKcal;
  data.stats.totalSteps += activity.estimatedSteps;
  data.stats.totalActiveSec += activity.activeSec;
  data.stats.bestMatchMeters = Math.max(data.stats.bestMatchMeters, meters);
  data.stats.bestMatchCaloriesKcal = Math.max(
    data.stats.bestMatchCaloriesKcal,
    activity.caloriesKcal
  );
  if (meters >= 2500) {
    data.stats.marathonMatchHits += 1;
  }
  if (activity.caloriesKcal >= 200) {
    data.stats.calorieBurnMatchHits += 1;
  }

  data.stats.totalCatches += catches;
  data.stats.totalInfections += infections;
  if (input.activatedBeaconByMe) {
    data.stats.beaconExtractions += 1;
  }
  data.stats.contractsCompleted += contracts;

  // Evaluar condiciones de logros tryhard de partida (dificultad exigente)
  if (
    input.didWin &&
    !input.wasEliminated &&
    input.antiCampEliminate &&
    !input.hadAntiCampWarning &&
    meters >= 1800
  ) {
    data.stats.noStopWins += 1;
  }

  if (
    input.didWin &&
    input.fogEnabled &&
    (input.fogRadiusM ?? 999) <= 45 &&
    !input.radarEnabled
  ) {
    data.stats.blackoutWins += 1;
  }

  if (
    input.didWin &&
    input.myRole === 'hider' &&
    input.photoCompletedByMe &&
    meters >= 600 &&
    input.nearestSeekerDistAtEndM !== undefined &&
    input.nearestSeekerDistAtEndM !== null &&
    input.nearestSeekerDistAtEndM < 18
  ) {
    data.stats.photoCloseWins += 1;
  }

  if (
    input.didWin &&
    input.reachedFinalZone &&
    (input.stormOutsideTotalSec ?? 0) >= 15
  ) {
    data.stats.stormEdgeWins += 1;
  }

  if (
    input.didWin &&
    input.infectionModeEnabled &&
    input.isInitialSeeker &&
    input.initialSeekersCount === 1 &&
    infections >= 4
  ) {
    data.stats.patientZeroSoloWins += 1;
  }

  if (
    input.didWin &&
    input.infectionModeEnabled &&
    input.myRole === 'hider' &&
    input.aliveHidersAtEnd === 1 &&
    (input.totalSeekersAtEnd ?? 0) >= 4
  ) {
    data.stats.lastHumanWins += 1;
  }

  if (input.hadFastDoubleInfection) {
    data.stats.fastDoubleInfections += 1;
  }

  if (
    input.activatedBeaconByMe &&
    ((input.timeRemainingAtEndSec !== undefined &&
      input.timeRemainingAtEndSec !== null &&
      input.timeRemainingAtEndSec < 15) ||
      (input.nearestSeekerDistAtEndM !== undefined &&
        input.nearestSeekerDistAtEndM !== null &&
        input.nearestSeekerDistAtEndM < 20))
  ) {
    data.stats.clutchBeacons += 1;
  }

  if (contracts >= 3) {
    data.stats.tripleContractMatches += 1;
  }

  if (
    input.didWin &&
    input.winReason === 'all_caught' &&
    input.panicEndgameEnabled &&
    input.caughtLastHiderByMe &&
    input.timeRemainingAtEndSec !== undefined &&
    input.timeRemainingAtEndSec !== null &&
    input.timeRemainingAtEndSec <= 20
  ) {
    data.stats.panicLastCatches += 1;
  }

  if (
    input.didWin &&
    input.myRole === 'hider' &&
    input.winReason === 'time_expired' &&
    (input.myAbilityUses ?? 0) === 0 &&
    !input.activatedBeaconByMe &&
    meters >= 800
  ) {
    data.stats.untouchableWins += 1;
  }

  if (
    input.didWin &&
    input.myRole === 'hider' &&
    input.usedDecoy &&
    input.usedCloak
  ) {
    data.stats.urbanGhostWins += 1;
  }

  if (input.hadTechHunterCatch) {
    data.stats.techHunterCatches += 1;
  }

  if (input.didWin && (input.pocketCompassRatio ?? 0) >= 0.8) {
    data.stats.pocketPureWins += 1;
  }

  if (input.trailEnabled || input.hotColdEnabled) {
    data.stats.bloodhoundCatches += catches + infections;
  }

  if (input.didWin && input.radioModeEnabled && input.usedVoiceCall) {
    data.stats.radioWins += 1;
  }

  if (input.matchKey) {
    data.stats.recordedMatchKeys = [
      ...data.stats.recordedMatchKeys.slice(-39),
      input.matchKey,
    ];
  }

  const newlyUnlocked = evaluateUnlocked(data);
  writeStored(data);
  notifyAchievementListeners();
  return { stats: data.stats, newlyUnlocked };
}
