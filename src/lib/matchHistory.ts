import {
  CaughtRecord,
  ExtractionBeacon,
  InfectedRecord,
  MatchPathPoint,
  MatchWinReason,
  MatchWinner,
  PlayerCosmetics,
  PlayerRecapRoute,
  PlayerRecord,
  PlayerRole,
  StormZonePhase,
} from '../types/game';
import { computeMatchActivityStats } from './activityStats';
import { safeLocalGet, safeLocalRemove, safeLocalSet } from './safeStorage';

const MATCH_HISTORY_STORAGE_KEY = 'baliza_match_history_v1';
const MAX_MATCH_HISTORY_ENTRIES = 15;
const MAX_POINTS_PER_PLAYER_IN_HISTORY = 160;

export interface MatchHistoryEntry {
  id: string;
  matchKey: string;
  playedAt: string;
  winner: MatchWinner;
  winReason: MatchWinReason;
  didWin: boolean;
  myRole: PlayerRole;
  currentPlayerId: string;
  modeLabel: string;
  infectionModeEnabled: boolean;
  players: PlayerRecord[];
  roles: Record<string, PlayerRole>;
  caughtMap: Record<string, CaughtRecord>;
  infectedMap: Record<string, InfectedRecord>;
  initialSeekers: string[];
  extractionBeacon: ExtractionBeacon | null;
  recapRoutes: Record<string, PlayerRecapRoute>;
  activeZones: StormZonePhase[];
  matchDurationSec: number;
  matchStartedAt: string | null;
  rouletteDurationMs: number;
  playerCosmetics: Record<string, PlayerCosmetics>;
  meters: number;
  caloriesKcal: number;
  estimatedSteps: number;
  avgSpeedKmh: number;
  activeSec: number;
}

const historyListeners = new Set<() => void>();

function notifyHistoryListeners(): void {
  historyListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener error
    }
  });
}

export function subscribeMatchHistory(listener: () => void): () => void {
  historyListeners.add(listener);
  return () => {
    historyListeners.delete(listener);
  };
}

function downsamplePoints(points: MatchPathPoint[]): MatchPathPoint[] {
  if (!Array.isArray(points) || points.length <= MAX_POINTS_PER_PLAYER_IN_HISTORY) {
    return Array.isArray(points) ? points : [];
  }
  const sampled: MatchPathPoint[] = [points[0]];
  const step = (points.length - 1) / (MAX_POINTS_PER_PLAYER_IN_HISTORY - 1);
  for (let i = 1; i < MAX_POINTS_PER_PLAYER_IN_HISTORY - 1; i++) {
    sampled.push(points[Math.round(i * step)]);
  }
  sampled.push(points[points.length - 1]);
  return sampled;
}

function compactRecapRoutes(
  routes: Record<string, PlayerRecapRoute>
): Record<string, PlayerRecapRoute> {
  const out: Record<string, PlayerRecapRoute> = {};
  Object.entries(routes || {}).forEach(([playerId, route]) => {
    if (!route || typeof route !== 'object') return;
    out[playerId] = {
      ...route,
      points: downsamplePoints(route.points),
    };
  });
  return out;
}

function stripLargeAvatarPhotos(
  cosmetics: Record<string, PlayerCosmetics> | undefined
): Record<string, PlayerCosmetics> {
  const out: Record<string, PlayerCosmetics> = {};
  Object.entries(cosmetics || {}).forEach(([playerId, item]) => {
    if (!item || typeof item !== 'object') return;
    const { avatarPhoto: _omitPhoto, ...rest } = item;
    out[playerId] = rest;
  });
  return out;
}

function writeHistoryEntries(entries: MatchHistoryEntry[]): void {
  let trimmed = entries.slice(0, MAX_MATCH_HISTORY_ENTRIES);
  while (trimmed.length >= 0) {
    try {
      safeLocalSet(MATCH_HISTORY_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    } catch {
      if (trimmed.length <= 1) {
        safeLocalRemove(MATCH_HISTORY_STORAGE_KEY);
        return;
      }
      trimmed = trimmed.slice(0, trimmed.length - 1);
    }
  }
}

export function loadMatchHistory(): MatchHistoryEntry[] {
  try {
    const raw = safeLocalGet(MATCH_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is MatchHistoryEntry =>
          Boolean(entry) &&
          typeof entry.id === 'string' &&
          typeof entry.matchKey === 'string' &&
          Array.isArray(entry.players)
      )
      .slice(0, MAX_MATCH_HISTORY_ENTRIES);
  } catch {
    return [];
  }
}

export interface SaveMatchHistoryInput {
  matchKey: string;
  winner: MatchWinner;
  winReason: MatchWinReason;
  didWin: boolean;
  myRole: PlayerRole;
  currentPlayerId: string;
  infectionModeEnabled?: boolean;
  players: PlayerRecord[];
  roles: Record<string, PlayerRole>;
  caughtMap: Record<string, CaughtRecord>;
  infectedMap?: Record<string, InfectedRecord>;
  initialSeekers?: string[];
  extractionBeacon?: ExtractionBeacon | null;
  recapRoutes?: Record<string, PlayerRecapRoute>;
  activeZones?: StormZonePhase[];
  matchDurationSec: number;
  matchStartedAt?: string | null;
  rouletteDurationMs?: number;
  playerCosmetics?: Record<string, PlayerCosmetics>;
  activeSec: number;
  isDebugMode?: boolean;
}

export function saveMatchToHistory(
  input: SaveMatchHistoryInput
): MatchHistoryEntry | null {
  if (input.isDebugMode) return null;
  const cleanKey = input.matchKey.trim();
  if (!cleanKey) return null;

  const current = loadMatchHistory();
  if (current.some((item) => item.matchKey === cleanKey)) {
    return current.find((item) => item.matchKey === cleanKey) ?? null;
  }

  const myMeters = input.recapRoutes?.[input.currentPlayerId]?.totalMeters ?? 0;
  const activity = computeMatchActivityStats({
    metersWalked: myMeters,
    activeSec: input.activeSec,
  });

  const modeLabel = input.infectionModeEnabled
    ? 'Modo Infección'
    : input.winReason === 'beacon_extracted'
    ? 'Extracción Baliza'
    : 'Partida clásica';

  const entry: MatchHistoryEntry = {
    id: `mh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    matchKey: cleanKey,
    playedAt: input.matchStartedAt || new Date().toISOString(),
    winner: input.winner,
    winReason: input.winReason,
    didWin: input.didWin,
    myRole: input.myRole,
    currentPlayerId: input.currentPlayerId,
    modeLabel,
    infectionModeEnabled: Boolean(input.infectionModeEnabled),
    players: input.players,
    roles: input.roles,
    caughtMap: input.caughtMap,
    infectedMap: input.infectedMap ?? {},
    initialSeekers: input.initialSeekers ?? [],
    extractionBeacon: input.extractionBeacon ?? null,
    recapRoutes: compactRecapRoutes(input.recapRoutes ?? {}),
    activeZones: input.activeZones ?? [],
    matchDurationSec: Math.max(10, Math.round(input.matchDurationSec)),
    matchStartedAt: input.matchStartedAt ?? null,
    rouletteDurationMs: input.rouletteDurationMs ?? 0,
    playerCosmetics: stripLargeAvatarPhotos(input.playerCosmetics),
    meters: activity.meters,
    caloriesKcal: activity.caloriesKcal,
    estimatedSteps: activity.estimatedSteps,
    avgSpeedKmh: activity.avgSpeedKmh,
    activeSec: activity.activeSec,
  };

  const next = [entry, ...current].slice(0, MAX_MATCH_HISTORY_ENTRIES);
  writeHistoryEntries(next);
  notifyHistoryListeners();
  return entry;
}

export function replaceMatchHistory(entries: MatchHistoryEntry[]): MatchHistoryEntry[] {
  const valid = Array.isArray(entries)
    ? entries
        .filter(
          (entry): entry is MatchHistoryEntry =>
            Boolean(entry) &&
            typeof entry.id === 'string' &&
            typeof entry.matchKey === 'string' &&
            Array.isArray(entry.players)
        )
        .slice(0, MAX_MATCH_HISTORY_ENTRIES)
    : [];
  writeHistoryEntries(valid);
  notifyHistoryListeners();
  return valid;
}

export function deleteMatchHistoryEntry(id: string): MatchHistoryEntry[] {
  const next = loadMatchHistory().filter((item) => item.id !== id);
  writeHistoryEntries(next);
  notifyHistoryListeners();
  return next;
}

export function clearMatchHistory(): void {
  safeLocalRemove(MATCH_HISTORY_STORAGE_KEY);
  notifyHistoryListeners();
}
