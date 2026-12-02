import { PlayerProfile } from '../types/game';
import {
  exportAchievementsSnapshot,
  importAchievementsSnapshot,
} from './achievements';
import {
  clearMatchHistory,
  loadMatchHistory,
  MatchHistoryEntry,
  replaceMatchHistory,
} from './matchHistory';
import {
  AppPreferences,
  DEFAULT_PREFERENCES,
  isValidAppTheme,
  loadPreferences,
  savePreferences,
} from './preferences';
import {
  loadCustomPresets,
  replaceCustomPresets,
  RulePreset,
} from './presets';
import { loadProfile, saveProfile } from './storage';

const BACKUP_FORMAT_ID = 'baliza_hunt_backup_v1';

export interface BalizaBackupPayload {
  format: typeof BACKUP_FORMAT_ID;
  exportedAt: string;
  appVersion: string;
  profile: PlayerProfile;
  preferences: AppPreferences;
  achievements: ReturnType<typeof exportAchievementsSnapshot>;
  customPresets: RulePreset[];
  matchHistory: MatchHistoryEntry[];
}

export interface BackupImportSummary {
  profile: PlayerProfile;
  achievementsCount: number;
  matchesRestored: number;
  presetsRestored: number;
}

export function createBalizaBackupPayload(appVersion: string): BalizaBackupPayload {
  return {
    format: BACKUP_FORMAT_ID,
    exportedAt: new Date().toISOString(),
    appVersion,
    profile: loadProfile(),
    preferences: loadPreferences(),
    achievements: exportAchievementsSnapshot(),
    customPresets: loadCustomPresets(),
    matchHistory: loadMatchHistory(),
  };
}

export function exportBalizaBackupJson(appVersion: string): string {
  return JSON.stringify(createBalizaBackupPayload(appVersion), null, 2);
}

export function importBalizaBackupJson(rawJson: string): BackupImportSummary {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.trim());
  } catch {
    throw new Error('El texto o archivo no es un JSON válido.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('El archivo de copia de seguridad no tiene formato válido.');
  }

  const obj = parsed as Partial<BalizaBackupPayload>;
  if (obj.format !== BACKUP_FORMAT_ID) {
    throw new Error('Esta copia de seguridad no corresponde a Baliza Hunt.');
  }

  const nextProfile: PlayerProfile =
    obj.profile && typeof obj.profile === 'object'
      ? {
          name:
            typeof obj.profile.name === 'string'
              ? obj.profile.name.slice(0, 12)
              : '',
          emoji:
            typeof obj.profile.emoji === 'string'
              ? obj.profile.emoji
              : loadProfile().emoji,
          color:
            typeof obj.profile.color === 'string'
              ? obj.profile.color
              : loadProfile().color,
          ...(typeof obj.profile.avatarPhoto === 'string'
            ? { avatarPhoto: obj.profile.avatarPhoto }
            : {}),
        }
      : loadProfile();
  saveProfile(nextProfile);

  if (obj.preferences && typeof obj.preferences === 'object') {
    const rawPrefs = obj.preferences;
    const restoredPrefs: AppPreferences = {
      ...DEFAULT_PREFERENCES,
      theme: isValidAppTheme(rawPrefs.theme)
        ? rawPrefs.theme
        : DEFAULT_PREFERENCES.theme,
      font:
        rawPrefs.font === 'rounded' ||
        rawPrefs.font === 'mono' ||
        rawPrefs.font === 'serif' ||
        rawPrefs.font === 'sans'
          ? rawPrefs.font
          : DEFAULT_PREFERENCES.font,
      uiScale:
        rawPrefs.uiScale === 'large' || rawPrefs.uiScale === 'normal'
          ? rawPrefs.uiScale
          : DEFAULT_PREFERENCES.uiScale,
      musicEnabled:
        typeof rawPrefs.musicEnabled === 'boolean'
          ? rawPrefs.musicEnabled
          : DEFAULT_PREFERENCES.musicEnabled,
      musicVolume:
        typeof rawPrefs.musicVolume === 'number'
          ? rawPrefs.musicVolume
          : DEFAULT_PREFERENCES.musicVolume,
      sfxEnabled:
        typeof rawPrefs.sfxEnabled === 'boolean'
          ? rawPrefs.sfxEnabled
          : DEFAULT_PREFERENCES.sfxEnabled,
      sfxVolume:
        typeof rawPrefs.sfxVolume === 'number'
          ? rawPrefs.sfxVolume
          : DEFAULT_PREFERENCES.sfxVolume,
      mapStyle: 'standard',
      mapOrientation:
        rawPrefs.mapOrientation === 'heading' || rawPrefs.mapOrientation === 'north'
          ? rawPrefs.mapOrientation
          : DEFAULT_PREFERENCES.mapOrientation,
      voiceAlertsEnabled:
        typeof rawPrefs.voiceAlertsEnabled === 'boolean'
          ? rawPrefs.voiceAlertsEnabled
          : DEFAULT_PREFERENCES.voiceAlertsEnabled,
      vibrationEnabled:
        typeof rawPrefs.vibrationEnabled === 'boolean'
          ? rawPrefs.vibrationEnabled
          : DEFAULT_PREFERENCES.vibrationEnabled,
      reducedMotion:
        typeof rawPrefs.reducedMotion === 'boolean'
          ? rawPrefs.reducedMotion
          : DEFAULT_PREFERENCES.reducedMotion,
      keepScreenAwake:
        typeof rawPrefs.keepScreenAwake === 'boolean'
          ? rawPrefs.keepScreenAwake
          : DEFAULT_PREFERENCES.keepScreenAwake,
      equippedCosmetics: rawPrefs.equippedCosmetics || {},
      debugCosmetics: rawPrefs.debugCosmetics || {},
    };
    savePreferences(restoredPrefs);
  }

  let achievementsCount = 0;
  if (obj.achievements) {
    importAchievementsSnapshot(obj.achievements);
    achievementsCount = Object.keys(
      exportAchievementsSnapshot().unlockedAt
    ).length;
  }

  let presetsRestored = 0;
  if (Array.isArray(obj.customPresets)) {
    presetsRestored = replaceCustomPresets(obj.customPresets).length;
  }

  let matchesRestored = 0;
  if (Array.isArray(obj.matchHistory)) {
    if (obj.matchHistory.length === 0) {
      clearMatchHistory();
    } else {
      matchesRestored = replaceMatchHistory(obj.matchHistory).length;
    }
  }

  return {
    profile: loadProfile(),
    achievementsCount,
    matchesRestored,
    presetsRestored,
  };
}
