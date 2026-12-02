import { RoomRules } from '../types/game';
import { safeLocalGet, safeLocalRemove, safeLocalSet } from './safeStorage';
import { sanitizeRoomCode } from './storage';

const LAST_ROOM_SETUP_KEY = 'baliza_last_room_setup_v1';
const RECENT_ROOM_CODES_KEY = 'baliza_recent_room_codes_v1';
const MAX_RECENT_CODES = 3;

export interface LastRoomSetup {
  label: string;
  savedAt: string;
  rules: RoomRules;
}

export function describeRulesSummary(rules: RoomRules): string {
  const mods = rules.modifiers;
  const parts: string[] = [];
  if (mods?.infectionModeEnabled) parts.push('Infección');
  else if (mods?.contractHuntEnabled) parts.push('Contratos');
  else if (mods?.radioModeEnabled) parts.push('Modo Radio');
  else if (mods?.antiCampEliminate) parts.push('Sin Frenos');
  else if (mods?.fogEnabled) parts.push('Niebla');
  else parts.push('Clásico');
  parts.push(`${Math.max(1, Math.round(rules.roundDuration || 10))} min`);
  return parts.join(' · ');
}

export interface RecentRoomEntry {
  code: string;
  hostName?: string;
  savedAt: string;
}

export function saveLastRoomSetup(rules: RoomRules, customLabel?: string): void {
  try {
    const sanitizedRules: RoomRules = {
      ...structuredClone(rules),
      matchState: null,
      lobbyCountdown: null,
      lobbyReadyMap: undefined,
      roomLocked: false,
      playerCosmetics: undefined,
    };
    const payload: LastRoomSetup = {
      label: (customLabel || describeRulesSummary(sanitizedRules)).slice(0, 60),
      savedAt: new Date().toISOString(),
      rules: sanitizedRules,
    };
    safeLocalSet(LAST_ROOM_SETUP_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage failures
  }
}

export function loadLastRoomSetup(): LastRoomSetup | null {
  try {
    const raw = safeLocalGet(LAST_ROOM_SETUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastRoomSetup>;
    if (
      typeof parsed.label !== 'string' ||
      !parsed.rules ||
      typeof parsed.rules !== 'object'
    ) {
      return null;
    }
    return {
      label: parsed.label,
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      rules: {
        ...structuredClone(parsed.rules),
        matchState: null,
        lobbyCountdown: null,
        lobbyReadyMap: undefined,
        roomLocked: false,
        playerCosmetics: undefined,
      },
    };
  } catch {
    return null;
  }
}

export function clearLastRoomSetup(): void {
  safeLocalRemove(LAST_ROOM_SETUP_KEY);
}

export function loadRecentRoomEntries(): RecentRoomEntry[] {
  try {
    const raw = safeLocalGet(RECENT_ROOM_CODES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const entries: RecentRoomEntry[] = [];
    for (const item of parsed) {
      if (typeof item === 'string') {
        const clean = sanitizeRoomCode(item);
        if (clean.length >= 4 && !seen.has(clean)) {
          seen.add(clean);
          entries.push({ code: clean, savedAt: '' });
        }
      } else if (item && typeof item === 'object') {
        const rec = item as Partial<RecentRoomEntry>;
        const clean = typeof rec.code === 'string' ? sanitizeRoomCode(rec.code) : '';
        if (clean.length >= 4 && !seen.has(clean)) {
          seen.add(clean);
          const cleanHost =
            typeof rec.hostName === 'string' && rec.hostName.trim().length > 0
              ? rec.hostName.trim().slice(0, 14)
              : undefined;
          entries.push({
            code: clean,
            ...(cleanHost ? { hostName: cleanHost } : {}),
            savedAt: typeof rec.savedAt === 'string' ? rec.savedAt : '',
          });
        }
      }
      if (entries.length >= MAX_RECENT_CODES) break;
    }
    return entries;
  } catch {
    return [];
  }
}

export function saveRecentRoomCode(
  code: string,
  hostName?: string
): RecentRoomEntry[] {
  const clean = sanitizeRoomCode(code);
  if (clean.length < 4) return loadRecentRoomEntries();
  const cleanHost =
    typeof hostName === 'string' && hostName.trim().length > 0
      ? hostName.trim().slice(0, 14)
      : undefined;
  const existing = loadRecentRoomEntries();
  const prevMatch = existing.find((e) => e.code === clean);
  const nextEntry: RecentRoomEntry = {
    code: clean,
    ...(cleanHost || prevMatch?.hostName
      ? { hostName: cleanHost || prevMatch?.hostName }
      : {}),
    savedAt: new Date().toISOString(),
  };
  const next = [nextEntry, ...existing.filter((e) => e.code !== clean)].slice(
    0,
    MAX_RECENT_CODES
  );
  safeLocalSet(RECENT_ROOM_CODES_KEY, JSON.stringify(next));
  return next;
}

export function loadRecentRoomCodes(): string[] {
  return loadRecentRoomEntries().map((e) => e.code);
}

export function removeRecentRoomCode(code: string): RecentRoomEntry[] {
  const clean = sanitizeRoomCode(code);
  const next = loadRecentRoomEntries().filter((e) => e.code !== clean);
  safeLocalSet(RECENT_ROOM_CODES_KEY, JSON.stringify(next));
  return next;
}

export function formatRecentRoomAge(savedAt: string): string {
  if (!savedAt) return '';
  const ts = new Date(savedAt).getTime();
  if (Number.isNaN(ts)) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return 'ahora';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d`;
}
