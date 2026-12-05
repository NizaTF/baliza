export interface PlayerProfile {
  name: string;
  emoji: string;
  color: string;
  avatarPhoto?: string;
}

export type RoundDuration = number;
export type SeekersCount = 'random' | number;
export type RoleAssignment = 'manual' | 'random';
export type PlayZone = 'free' | 'radius_500m' | 'radius_1km' | 'radius_2km';
export type ZoneMode = 'manual' | 'random';
export type PlayerRole = 'seeker' | 'hider';

export interface StormZonePhase {
  id: string;
  lat: number;
  lng: number;
  radius: number; // metros
  waitTimeSec: number; // tiempo entre cada zona (espera antes de cerrar)
  shrinkTimeSec: number; // tiempo de cierre hacia esta zona
}

export interface ZonesConfig {
  mode: ZoneMode;
  zones: StormZonePhase[];
}

export type MatchWinner = 'seekers' | 'hiders';
export type MatchWinReason = 'all_caught' | 'time_expired' | 'beacon_extracted';
export type LocationGuardStatus = 'active' | 'disabled' | 'unsupported';
export type RadioAudience = 'team' | 'all';
export type VoiceChannelId = 'hiders' | 'seekers' | 'all';

export interface ExtractionBeacon {
  lat: number;
  lng: number;
  radiusM: number;
  unlockAtSec: number;
  activatedByPlayerId?: string;
  activatedAt?: string;
}

export interface CaughtRecord {
  at: string;
  byPlayerId:
    | string
    | 'storm'
    | 'anticheat'
    | 'photo'
    | 'camp'
    | 'red_light'
    | 'late_join';
}

export type DropRewardKind = 'tbd' | 'ability_charge' | 'tactical_boost';

export interface SupplyDropRecord {
  id: string;
  lat: number;
  lng: number;
  radiusM: number;
  spawnedAt: string;
  rewardKind: DropRewardKind;
  collectedByPlayerId?: string | null;
  collectedAt?: string | null;
}

export interface InfectedRecord {
  at: string;
  byPlayerId: string;
}

export interface PhotoSubmissionRecord {
  at: string;
  status: 'submitted' | 'accepted' | 'rejected';
}

export interface PhotoProofRecord {
  dataUrl: string;
  at: string;
  playerName?: string;
}

export interface PhotoChallengeState {
  id: string;
  startedAt: string;
  expiresAt: string;
  reviewExpiresAt?: string;
  windowSec: number;
  reviewExtraSec?: number;
  completedBy: Record<string, PhotoSubmissionRecord>;
  proofs?: Record<string, PhotoProofRecord>;
}

export interface MatchPathPoint {
  lat: number;
  lng: number;
  tSec: number;
  hidden?: boolean;
}

export interface PlayerRecapRoute {
  playerId: string;
  points: MatchPathPoint[];
  totalMeters: number;
}

export interface DecoyRecord {
  id: string;
  ownerPlayerId: string;
  label: string;
  lat: number;
  lng: number;
  expiresAt: string;
}

export interface MatchState {
  active: boolean;
  startedAt: string;
  roles: Record<string, PlayerRole>;
  activeZones: StormZonePhase[];
  caught?: Record<string, CaughtRecord>;
  infected?: Record<string, InfectedRecord>;
  contractTargets?: Record<string, string>;
  contractsCompletedBy?: Record<string, number>;
  activeDecoys?: DecoyRecord[];
  activeCloaks?: Record<string, string>;
  abilityUses?: Record<string, number>;
  rouletteDurationMs?: number;
  seekerOrder?: string[];
  initialSeekers?: string[];
  hideTimeSec?: number;
  extractionBeacon?: ExtractionBeacon | null;
  photoChallenge?: PhotoChallengeState | null;
  supplyDrops?: SupplyDropRecord[];
  dropsCollectedBy?: Record<string, number>;
  dropBonusChargesBy?: Record<string, number>;
  winner?: MatchWinner | null;
  winReason?: MatchWinReason | null;
  endedAt?: string | null;
}

export interface RoomModifiers {
  forbiddenZones: string[];
  walkOnly: boolean;
  doubleAgent: boolean;
  mustMove: boolean;
  noChat: boolean;
  showCountdown: boolean;
  nightMode: boolean;
  // Modificadores activos configurables en partida
  classicModeEnabled?: boolean;
  classicHintIntervalSec?: number;
  classicHintsIncludeSeeker?: boolean;
  beaconHoldSec?: number;
  beaconRadiusM?: number;
  hunterPhotoEnabled?: boolean;
  hunterPhotoWindowSec?: number;
  hunterPhotoDelaySec?: number;
  fogEnabled?: boolean;
  fogRadiusM?: number;
  radarEnabled?: boolean;
  radarIntervalSec?: number;
  radarRangeM?: number;
  trailEnabled?: boolean;
  trailDurationSec?: number;
  // Modificadores extra opcionales
  stealthStillEnabled?: boolean;
  stealthStillDelaySec?: number;
  antiCampEnabled?: boolean;
  antiCampEliminate?: boolean;
  antiCampLimitSec?: number;
  antiCampRadiusM?: number;
  hotColdEnabled?: boolean;
  hotColdNearM?: number;
  panicEndgameEnabled?: boolean;
  panicWindowSec?: number;
  panicPingIntervalSec?: number;
  infectionModeEnabled?: boolean;
  contractHuntEnabled?: boolean;
  abilitiesEnabled?: boolean;
  abilitiesPerPlayer?: number;
  radioModeEnabled?: boolean;
  radioAudience?: RadioAudience;
  radioClearRangeM?: number;
  radioMaxRangeM?: number;
  // Nuevos modos: Luz Verde Luz Roja y Drops en zona accesible
  redLightGreenLightEnabled?: boolean;
  rlglGreenSec?: number;
  rlglRedSec?: number;
  rlglEliminate?: boolean;
  supplyDropsEnabled?: boolean;
  dropIntervalSec?: number;
  dropMaxActive?: number;
  dropPickupRadiusM?: number;
  dropRewardKind?: DropRewardKind;
  testJoystickEnabled?: boolean;
  testJoystickDefaultSpeed?: 'walk' | 'run' | 'fast';
}

export interface PlayerLocationPayload {
  playerId: string;
  lat: number;
  lng: number;
  accuracy: number;
  inStorm: boolean;
  stormExposed: boolean;
  updatedAt: number;
  locationStatus?: LocationGuardStatus;
  locationDisabled?: boolean;
  isStill?: boolean;
  campExposed?: boolean;
  rlglExposed?: boolean;
  batteryLevel?: number;
  batteryCharging?: boolean;
  phoneOff?: boolean;
  speedMps?: number;
  crouching?: boolean;
}

export type PlatinumNameFillMode = 'solid' | 'gradient2' | 'gradient3' | 'prism';
export type PlatinumNameAnimation =
  | 'none'
  | 'shimmer'
  | 'pulse'
  | 'glitch'
  | 'wave'
  | 'neon';
export type PlatinumSpeed = 'slow' | 'normal' | 'fast';

export interface PlatinumNameCustomization {
  fillMode: PlatinumNameFillMode;
  colors: [string, string, string];
  angleDeg: number;
  animation: PlatinumNameAnimation;
  speed: PlatinumSpeed;
  glowEnabled: boolean;
  glowColor: string;
  glowIntensity: number;
  italic: boolean;
  uppercase: boolean;
  letterSpacing: 'normal' | 'wide';
  weight: 'semibold' | 'bold' | 'black';
}

export type PlatinumAvatarPattern =
  | 'halo'
  | 'vortex'
  | 'radar'
  | 'orbit'
  | 'pulse_wave'
  | 'reticle'
  | 'dual_spin';

export type PlatinumRingStyle = 'solid' | 'dashed' | 'dotted' | 'double';

export interface PlatinumAvatarCustomization {
  pattern: PlatinumAvatarPattern;
  primaryColor: string;
  secondaryColor: string;
  glowColor: string;
  glowIntensity: number;
  ringWidth: 2 | 3 | 4;
  ringStyle: PlatinumRingStyle;
  speed: PlatinumSpeed;
  reverse: boolean;
  badge: string;
}

export interface PlayerCosmetics {
  nameEffectId?: string;
  avatarEffectId?: string;
  platinumName?: PlatinumNameCustomization;
  platinumAvatar?: PlatinumAvatarCustomization;
  avatarPhoto?: string;
}

export interface RoomRules {
  roundDuration: RoundDuration;
  seekersCount: SeekersCount;
  roleAssignment: RoleAssignment;
  playZone: PlayZone;
  hints: boolean;
  hidersCanSeeSeekers?: boolean;
  seekersCanSeeHiders?: boolean;
  hidersCanSeeHiders?: boolean;
  stormGraceSec?: number;
  hideTimeSec?: number;
  timeVictoryEnabled?: boolean;
  beaconVictoryEnabled?: boolean;
  requireLocationGuard?: boolean;
  roomLocked?: boolean;
  zonesConfig?: ZonesConfig;
  manualRoles?: Record<string, PlayerRole>;
  playerCosmetics?: Record<string, PlayerCosmetics>;
  lobbyReadyMap?: Record<string, boolean>;
  lobbyCountdown?: {
    startedAt: string;
    durationSec: number;
  } | null;
  matchState?: MatchState | null;
  modifiers: RoomModifiers;
}

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface RoomRecord {
  id: string;
  code: string;
  host_id: string;
  status: RoomStatus;
  rules: RoomRules;
  created_at: string;
}

export interface PlayerRecord {
  id: string;
  room_id: string;
  name: string;
  emoji: string;
  color: string;
  is_host: boolean;
  joined_at: string;
}

export const EMOJI_PALETTE: readonly string[] = [
  '🦊', '🦝', '🦉', '🐸', '🦁', '🐼',
  '🐙', '🦈', '😎', '🕵️', '🥷', '🤠',
  '🏃', '🛹', '🚲', '🧭', '🌳', '🏙️',
  '🔦', '🎭', '⚡', '🔥', '🍀', '🎯',
];

export interface AccentColorOption {
  id: string;
  label: string;
  hex: string;
}

export const ACCENT_COLORS: readonly AccentColorOption[] = [
  { id: 'emerald', label: 'Esmeralda', hex: '#059669' },
  { id: 'amber', label: 'Ámbar', hex: '#D97706' },
  { id: 'cobalt', label: 'Cobalto', hex: '#2563EB' },
  { id: 'coral', label: 'Coral', hex: '#E11D48' },
  { id: 'violet', label: 'Violeta', hex: '#7C3AED' },
  { id: 'teal', label: 'Turquesa', hex: '#0D9488' },
];

export const DEFAULT_ZONES_CONFIG: ZonesConfig = {
  mode: 'manual',
  zones: [
    {
      id: 'z1',
      lat: 39.4699,
      lng: -0.3763,
      radius: 900,
      waitTimeSec: 120,
      shrinkTimeSec: 60,
    },
    {
      id: 'z2',
      lat: 39.4714,
      lng: -0.3741,
      radius: 520,
      waitTimeSec: 90,
      shrinkTimeSec: 45,
    },
    {
      id: 'z3',
      lat: 39.4706,
      lng: -0.3752,
      radius: 260,
      waitTimeSec: 60,
      shrinkTimeSec: 45,
    },
    {
      id: 'z4',
      lat: 39.4701,
      lng: -0.3756,
      radius: 100,
      waitTimeSec: 45,
      shrinkTimeSec: 30,
    },
  ],
};

export const DEFAULT_RULES: RoomRules = {
  roundDuration: 10,
  seekersCount: 'random',
  roleAssignment: 'random',
  playZone: 'free',
  hints: false,
  hidersCanSeeSeekers: false,
  seekersCanSeeHiders: false,
  hidersCanSeeHiders: false,
  stormGraceSec: 30,
  hideTimeSec: 30,
  timeVictoryEnabled: true,
  beaconVictoryEnabled: true,
  requireLocationGuard: true,
  roomLocked: false,
  zonesConfig: DEFAULT_ZONES_CONFIG,
  manualRoles: {},
  matchState: null,
  modifiers: {
    forbiddenZones: [],
    walkOnly: true,
    doubleAgent: false,
    mustMove: false,
    noChat: false,
    showCountdown: true,
    nightMode: false,
    classicModeEnabled: false,
    classicHintIntervalSec: 30,
    classicHintsIncludeSeeker: false,
    beaconHoldSec: 8,
    beaconRadiusM: 25,
    hunterPhotoEnabled: false,
    hunterPhotoWindowSec: 60,
    hunterPhotoDelaySec: 15,
    fogEnabled: false,
    fogRadiusM: 75,
    radarEnabled: false,
    radarIntervalSec: 20,
    radarRangeM: 300,
    trailEnabled: false,
    trailDurationSec: 90,
    stealthStillEnabled: false,
    stealthStillDelaySec: 4,
    antiCampEnabled: false,
    antiCampEliminate: false,
    antiCampLimitSec: 45,
    antiCampRadiusM: 12,
    hotColdEnabled: false,
    hotColdNearM: 35,
    panicEndgameEnabled: false,
    panicWindowSec: 60,
    panicPingIntervalSec: 15,
    infectionModeEnabled: false,
    contractHuntEnabled: false,
    abilitiesEnabled: true,
    abilitiesPerPlayer: 2,
    radioModeEnabled: false,
    radioAudience: 'team',
    radioClearRangeM: 45,
    radioMaxRangeM: 240,
    redLightGreenLightEnabled: false,
    rlglGreenSec: 14,
    rlglRedSec: 7,
    rlglEliminate: true,
    supplyDropsEnabled: false,
    dropIntervalSec: 45,
    dropMaxActive: 2,
    dropPickupRadiusM: 22,
    dropRewardKind: 'tactical_boost',
    testJoystickEnabled: false,
    testJoystickDefaultSpeed: 'run',
  },
};
