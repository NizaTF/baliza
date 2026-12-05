import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  ArrowUp,
  BatteryLow,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Crown,
  Eye,
  Flag,
  FlaskConical,
  Gamepad2,
  History,
  LocateFixed,
  LogOut,
  Map as MapIcon,
  MapPinOff,
  MessageSquare,
  Minus,
  Navigation,
  Package,
  Plus,
  Radio,
  RotateCcw,
  Settings,
  Shield,
  SlidersHorizontal,
  Target,
  Trophy,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  PhotoProofPayload,
  subscribeToMatchLocations,
  subscribeToPhotoProofs,
} from '../lib/roomService';
import {
  getNotificationPermissionStatus,
  isBackgroundKeepAliveActive,
  requestBackgroundNotificationPermission,
  sendBackgroundNotification,
  startBackgroundKeepAlive,
} from '../lib/backgroundRunner';
import {
  computeZoneEdgeIndicator,
  distanceMeters,
  evaluateStormAtElapsed,
  formatDurationSec,
  formatRadius,
  getClosestSafePoint,
  getStormMaskRings,
  VALENCIA_CENTER,
  ZoneEdgeIndicatorState,
} from '../lib/zones';
import {
  playAbilitySound,
  playAntiCampExposedAlarm,
  playAntiCampWarningSound,
  playBeaconCaptureStartSound,
  playBeaconProgressTick,
  playBeaconUnlockAlert,
  playCameraShutterSound,
  playCaptureSuccessSting,
  playClassicHintChime,
  playContractAssignedChime,
  playContractCompletedFanfare,
  playEndgameCountdownTick,
  playGlobalEliminationAlert,
  playGlobalInfectionAlert,
  playHuntStartSting,
  playInfectionAlert,
  playLocationTamperAlarm,
  playLowBatteryWarning,
  playMatchStartSignal,
  playMatchStartSuspenseTheme,
  playPanicEndgameSiren,
  playPhotoChallengeAlert,
  playPhotoReviewPhaseBeep,
  playPhotoSubmittedAlert,
  playPhotoVerdictSound,
  playRadarSweepPing,
  playRadioSquelchSound,
  playRedLightSignal,
  playSeekerCountdownBeep,
  playStealthBreakSound,
  playStealthEngageSound,
  playStealthToggleSound,
  playStormCriticalTick,
  playStormEnterAlert,
  playStormSafeExitChime,
  playStormShrinkingAlert,
  playSupplyDropSound,
  playThermalTick,
  playUndoEliminationChime,
  playVoiceAllyCaughtSound,
  playVoiceCallJoinSound,
  playVoiceCallLeaveSound,
  playZonePhaseChangeSound,
  unlockRetroAudio,
} from '../lib/retroAudio';
import {
  resolveVoiceChannel,
  SimulatedVoicePeerInput,
  VoiceCallManager,
  VoiceCallSnapshot,
} from '../lib/voiceCall';
import {
  DropRewardKind,
  LocationGuardStatus,
  MatchPathPoint,
  MatchState,
  MatchWinReason,
  MatchWinner,
  PlayerLocationPayload,
  PlayerRecapRoute,
  PlayerRecord,
  PlayerRole,
  RadioAudience,
  RoomRecord,
  RoomRules,
  SupplyDropRecord,
  VoiceChannelId,
} from '../types/game';
import {
  attachResilientTileLayer,
  ResilientTileLayerController,
} from '../lib/mapTiles';
import {
  APP_AUTHOR,
  APP_VERSION,
  getEquippedCosmetics,
  loadPreferences,
  savePreferences,
  subscribePreferences,
  triggerHaptic,
} from '../lib/preferences';
import { recordAbilityUsed } from '../lib/achievements';
import {
  computeBearingDeg,
  getCardinalLabel,
  getPocketPulseSpec,
  normalizeRelativeAngleDeg,
  speakPocketCue,
} from '../lib/compassHaptics';
import {
  FeatureTestSuiteReport,
  runAllBalizaFeatureTests,
} from '../lib/featureTests';
import { sendRoomChatMessage } from '../lib/firebase';
import {
  createGpsFilterState,
  filterGpsSample,
  GpsFilterState,
} from '../lib/gpsFilter';
import { safeSessionGet, safeSessionSet } from '../lib/safeStorage';
import {
  BOT_WALK_SPEED_MPS,
  BotMotionVector,
  computeBotTickDeltaSec,
  findBotAutoCapture,
  isBotPlayerId,
  isForceLocalSandboxEnabled,
  pickBotAbilityAction,
  pickBotChatMessage,
  setSecretSandboxUnlocked,
  stepBotVectors,
  subscribeSecretSandbox,
} from '../lib/soloSandbox';
import {
  buildSyntheticStreetGrid,
  fetchStreetGraphForZone,
  snapToStreet,
  StreetGraph,
} from '../lib/botStreetGraph';
import {
  canSpectatorPerformAction,
  shouldDecoyBeVisibleOnMap,
  shouldPlayerBeVisibleOnMap,
} from '../lib/spectator';
import {
  computeModifierCountdowns,
  formatModifierCountdownChip,
} from '../lib/modifierTimers';
import {
  computeDropSpawnPoint,
  evaluateRedLightGreenLight,
  RedLightPhase,
} from '../lib/gameModes';
import { formatLatencyMs, getLatencyColorClass } from '../lib/latency';
import { sanitizeAvatarPhoto } from '../lib/avatarPhoto';
import { loadProfile } from '../lib/storage';
import {
  GeolocationFailure,
  getReliableCurrentPosition,
  isGeolocationSupported,
  watchReliablePosition,
} from '../lib/geolocation';
import { notifyLocationGuardActive } from '../lib/locationGuard';
import { EliminationOverlay } from './EliminationOverlay';
import { InfectionOverlay } from './InfectionOverlay';
import { MatchChatDrawer } from './MatchChatDrawer';
import { MatchResultOverlay } from './MatchResultOverlay';
import { getPixelSkullSvgHtml, PixelSkull } from './PixelSkull';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayerCosmeticName } from './PlayerCosmeticName';
import { SeekerHoldOverlay } from './SeekerHoldOverlay';
import { SeekerRouletteOverlay } from './SeekerRouletteOverlay';
import { SettingsPanel } from './SettingsPanel';
import { VirtualJoystick } from './VirtualJoystick';
import { VoiceCallWidget } from './VoiceCallWidget';

interface MatchScreenProps {
  room: RoomRecord;
  players: PlayerRecord[];
  currentPlayerId: string;
  clockOffsetMs?: number;
  playerLatencies?: Record<string, number>;
  myLocationStatus?: LocationGuardStatus;
  peerLocationStatuses?: Record<string, LocationGuardStatus>;
  onRecheckLocation?: () => Promise<void>;
  onMarkCaught: (
    targetPlayerId: string,
    byPlayerId: string | 'storm' | 'anticheat' | 'photo' | 'camp' | 'red_light'
  ) => Promise<void>;
  onUndoCaught: (targetPlayerId: string) => Promise<void>;
  onStartPhotoChallenge: (windowSec: number) => Promise<void>;
  onSetPhotoChallengeStatus: (
    challengeId: string,
    targetPlayerId: string,
    status: 'submitted' | 'accepted' | 'rejected',
    proofDataUrl?: string,
    playerName?: string
  ) => Promise<void>;
  onEliminatePhotoTimeouts: (targetPlayerIds: string[]) => Promise<void>;
  onDeclareWinner: (
    winner: MatchWinner,
    winReason: MatchWinReason,
    beaconActivatorId?: string
  ) => Promise<boolean>;
  onActivateAbility?: (
    kind: 'decoy' | 'cloak' | 'sonar' | 'scan',
    coords?: { lat: number; lng: number },
    actorPlayerId?: string
  ) => Promise<boolean>;
  onSpawnSupplyDrop?: (
    lat: number,
    lng: number,
    radiusM: number,
    rewardKind: DropRewardKind
  ) => Promise<boolean>;
  onCollectSupplyDrop?: (
    dropId: string,
    actorPlayerId?: string
  ) => Promise<boolean>;
  onRelocateSupplyDrop?: (
    dropId: string,
    lat: number,
    lng: number
  ) => Promise<boolean>;
  onEndMatch: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  sandboxUnlocked?: boolean;
  onSandboxUpdateMatchState?: (
    updater: (prevMatch: MatchState, baseRules: RoomRules) => MatchState
  ) => Promise<void>;
}

type MatchTab = 'map' | 'players' | 'storm' | 'match';

const GPS_STORM_TOLERANCE_M = 5;
const BEACON_CAPTURE_HOLD_SEC = 8;
const LOCATION_GRACE_SEC = 15;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function compressSelfieFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no compatible.'));
      img.onload = () => {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo procesar la foto.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.52));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const MatchScreen: React.FC<MatchScreenProps> = ({
  room,
  players,
  currentPlayerId,
  clockOffsetMs = 0,
  playerLatencies = {},
  myLocationStatus = 'unsupported',
  peerLocationStatuses = {},
  onRecheckLocation,
  onMarkCaught,
  onUndoCaught,
  onStartPhotoChallenge,
  onSetPhotoChallengeStatus,
  onEliminatePhotoTimeouts,
  onDeclareWinner,
  onActivateAbility,
  onSpawnSupplyDrop,
  onCollectSupplyDrop,
  onRelocateSupplyDrop,
  onEndMatch,
  onLeaveRoom,
  sandboxUnlocked = false,
  onSandboxUpdateMatchState,
}) => {
  const match = room.rules.matchState;
  const isHost = room.host_id === currentPlayerId;
  const currentPlayer = players.find((p) => p.id === currentPlayerId);
  const myRole = match?.roles?.[currentPlayerId] ?? 'hider';
  const activeZones = match?.activeZones ?? [];
  const caughtMap = match?.caught || {};
  const infectedMap = match?.infected || {};
  const myCaughtRecord = caughtMap[currentPlayerId];
  const myInfectedRecord = infectedMap[currentPlayerId];
  const isSpectator = Boolean(myCaughtRecord);
  const stormGraceMaxSec = room.rules.stormGraceSec ?? 30;
  const timeVictoryEnabled = room.rules.timeVictoryEnabled ?? true;
  const locationGuardEnabled = room.rules.requireLocationGuard ?? true;
  const extractionBeacon = match?.extractionBeacon ?? null;
  const photoChallenge = match?.photoChallenge ?? null;
  const matchWinner = match?.winner ?? null;
  const matchWinReason = match?.winReason ?? null;
  const isActiveSpectator = Boolean(isSpectator && !matchWinner);

  // Modificadores de partida
  const mods = room.rules.modifiers;
  const classicModeEnabled = Boolean(mods?.classicModeEnabled);
  const hidersCanSeeSeekers = Boolean(classicModeEnabled && room.rules.hidersCanSeeSeekers);
  const seekersCanSeeHiders = Boolean(classicModeEnabled && room.rules.seekersCanSeeHiders);
  const classicHintsEnabled = Boolean(classicModeEnabled && room.rules.hints);
  const classicHintIntervalSec = mods?.classicHintIntervalSec ?? 30;
  const classicHintsIncludeSeeker = Boolean(
    classicModeEnabled && mods?.classicHintsIncludeSeeker
  );
  const beaconHoldSec = mods?.beaconHoldSec ?? BEACON_CAPTURE_HOLD_SEC;
  const hunterPhotoEnabled = Boolean(mods?.hunterPhotoEnabled);
  const hunterPhotoWindowSec = mods?.hunterPhotoWindowSec ?? 60;
  const hunterPhotoDelaySec = mods?.hunterPhotoDelaySec ?? 15;
  const fogEnabled = Boolean(mods?.fogEnabled);
  const fogRadiusM = mods?.fogRadiusM ?? 75;
  const radarEnabled = Boolean(mods?.radarEnabled);
  const radarIntervalSec = mods?.radarIntervalSec ?? 20;
  const radarRangeM = mods?.radarRangeM ?? 300;
  const trailEnabled = Boolean(mods?.trailEnabled);
  const trailDurationSec = mods?.trailDurationSec ?? 90;
  const stealthStillEnabled = Boolean(mods?.stealthStillEnabled);
  const stealthStillDelaySec = mods?.stealthStillDelaySec ?? 4;
  const antiCampEnabled = Boolean(mods?.antiCampEnabled);
  const antiCampEliminate = Boolean(mods?.antiCampEliminate);
  const antiCampLimitSec = mods?.antiCampLimitSec ?? 45;
  const antiCampRadiusM = mods?.antiCampRadiusM ?? 12;
  const hotColdEnabled = Boolean(mods?.hotColdEnabled);
  const hotColdNearM = mods?.hotColdNearM ?? 35;
  const panicEndgameEnabled = Boolean(mods?.panicEndgameEnabled);
  const panicWindowSec = mods?.panicWindowSec ?? 60;
  const panicPingIntervalSec = mods?.panicPingIntervalSec ?? 15;
  const infectionModeEnabled = Boolean(mods?.infectionModeEnabled);
  const contractHuntEnabled = Boolean(mods?.contractHuntEnabled);
  const abilitiesEnabled = mods?.abilitiesEnabled ?? true;
  const abilitiesBaseMax = Math.max(1, mods?.abilitiesPerPlayer ?? 2);
  const dropBonusChargesBy = match?.dropBonusChargesBy || {};
  const abilitiesMax = abilitiesBaseMax + (dropBonusChargesBy[currentPlayerId] ?? 0);
  const radioModeEnabled = Boolean(mods?.radioModeEnabled);
  const radioAudience = mods?.radioAudience ?? 'team';
  const radioClearRangeM = mods?.radioClearRangeM ?? 45;
  const radioMaxRangeM = mods?.radioMaxRangeM ?? 240;
  const redLightGreenLightEnabled = Boolean(mods?.redLightGreenLightEnabled);
  const rlglGreenSec = mods?.rlglGreenSec ?? 14;
  const rlglRedSec = mods?.rlglRedSec ?? 7;
  const rlglEliminate = mods?.rlglEliminate ?? true;
  const supplyDropsEnabled = Boolean(mods?.supplyDropsEnabled);
  const dropIntervalSec = mods?.dropIntervalSec ?? 45;
  const dropMaxActive = Math.max(1, Math.min(6, mods?.dropMaxActive ?? 2));
  const dropPickupRadiusM = mods?.dropPickupRadiusM ?? 22;
  const dropRewardKind: DropRewardKind = mods?.dropRewardKind ?? 'tbd';
  const supplyDrops = match?.supplyDrops || [];
  const activeSupplyDrops = useMemo(
    () => supplyDrops.filter((d) => !d.collectedByPlayerId),
    [supplyDrops]
  );
  const dropsCollectedBy = match?.dropsCollectedBy || {};
  const chatAllowed = !(mods?.noChat ?? false);
  const allowTestJoystick = Boolean(
    sandboxUnlocked && (mods?.testJoystickEnabled ?? false)
  );
  const testJoystickDefaultSpeed = mods?.testJoystickDefaultSpeed ?? 'run';
  const hasBotsInMatch = players.some((p) => isBotPlayerId(p.id));
  const isDebugModeNow =
    sandboxUnlocked ||
    isForceLocalSandboxEnabled() ||
    allowTestJoystick ||
    hasBotsInMatch;

  const [activeTab, setActiveTab] = useState<MatchTab>('map');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [myPos, setMyPos] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
  } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsRejectedJumps, setGpsRejectedJumps] = useState(0);
  const [joystickActive, setJoystickActive] = useState(false);
  const [joystickFollowMap, setJoystickFollowMap] = useState(true);
  const [myBatteryState, setMyBatteryState] = useState<{
    level: number;
    charging: boolean;
  } | null>(null);
  const [myCrouchMode, setMyCrouchMode] = useState(false);
  const [mySpeedMps, setMySpeedMps] = useState(0);
  const [hotColdTrend, setHotColdTrend] = useState<'approaching' | 'receding' | 'steady'>('steady');
  const [thermalSoundOn, setThermalSoundOn] = useState(true);
  const [otherLocations, setOtherLocations] = useState<
    Record<string, PlayerLocationPayload>
  >({});
  const [photoProofs, setPhotoProofs] = useState<Record<string, PhotoProofPayload>>({});
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [radarBlips, setRadarBlips] = useState<
    Array<{ playerId: string; name: string; lat: number; lng: number; atMs: number }>
  >([]);
  const [classicHintLabel, setClassicHintLabel] = useState<string | null>(null);
  const [classicHintRevealUntilMs, setClassicHintRevealUntilMs] = useState<number>(0);
  const lastClassicHintBucketRef = useRef<number>(-1);
  const [trailVersion, setTrailVersion] = useState(0);
  const [recapVersion, setRecapVersion] = useState(0);
  const [stormEnteredAtMs, setStormEnteredAtMs] = useState<number | null>(null);
  const [locDisabledSinceMs, setLocDisabledSinceMs] = useState<number | null>(null);
  const [beaconHoldStartMs, setBeaconHoldStartMs] = useState<number | null>(null);
  const [rlglViolatedCycle, setRlglViolatedCycle] = useState<number>(-1);
  const [confirmAction, setConfirmAction] = useState<'end' | 'leave' | null>(
    null
  );
  const [confirmCatchId, setConfirmCatchId] = useState<string | null>(null);
  const [confirmProximityCatchId, setConfirmProximityCatchId] = useState<string | null>(
    null
  );
  const [busyCatchId, setBusyCatchId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [captureToast, setCaptureToast] = useState<string | null>(null);
  const [showEliminationOverlay, setShowEliminationOverlay] = useState(false);
  const [showInfectionOverlay, setShowInfectionOverlay] = useState(false);
  const [showSandboxModal, setShowSandboxModal] = useState(false);
  const [sandboxBotsMoving, setSandboxBotsMoving] = useState(true);
  const [sandboxBotsAutoPlay, setSandboxBotsAutoPlay] = useState(true);
  const [sandboxBotsVoiceAuto, setSandboxBotsVoiceAuto] = useState(true);
  const [debugRadioOverride, setDebugRadioOverride] = useState<{
    enabled: boolean | null;
    audience: RadioAudience | null;
  }>({ enabled: null, audience: null });
  const [sandboxTestReport, setSandboxTestReport] =
    useState<FeatureTestSuiteReport | null>(null);
  const [sandboxTestingBusy, setSandboxTestingBusy] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showEventsModal, setShowEventsModal] = useState(false);
  const [seenEventsCount, setSeenEventsCount] = useState(0);
  const [showChatDrawer, setShowChatDrawer] = useState(false);
  const [showMapTools, setShowMapTools] = useState(false);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [pocketCompassOn, setPocketCompassOn] = useState(false);
  const [pocketVoiceOn, setPocketVoiceOn] = useState(false);
  const [deviceHeadingDeg, setDeviceHeadingDeg] = useState<number | null>(null);
  const [abilityBusy, setAbilityBusy] = useState(false);
  const [abilityToast, setAbilityToast] = useState<string | null>(null);
  const [quickScanUntilMs, setQuickScanUntilMs] = useState(0);
  const [resultDismissed, setResultDismissed] = useState(false);
  const [resultWaitDone, setResultWaitDone] = useState(true);
  const [spectatorFollowId, setSpectatorFollowId] = useState<string | null>(null);
  const [showSpectatorCamMenu, setShowSpectatorCamMenu] = useState(false);
  const [spectatorAntiCheatNotice, setSpectatorAntiCheatNotice] = useState<string | null>(null);
  const [zoneEdgeIndicator, setZoneEdgeIndicator] = useState<ZoneEdgeIndicatorState | null>(null);
  const [bgKeepAliveOn, setBgKeepAliveOn] = useState(() =>
    isBackgroundKeepAliveActive()
  );
  const [notifPerm, setNotifPerm] = useState(() =>
    getNotificationPermissionStatus()
  );
  const [appPrefs, setAppPrefs] = useState(() => loadPreferences());
  const [lowBatteryBannerDismissed, setLowBatteryBannerDismissed] = useState(false);
  const [myEquippedCosmetics, setMyEquippedCosmetics] = useState(() =>
    getEquippedCosmetics()
  );

  const effectiveRadioModeEnabled =
    sandboxUnlocked && debugRadioOverride.enabled !== null
      ? debugRadioOverride.enabled
      : radioModeEnabled;
  const effectiveRadioAudience =
    sandboxUnlocked && debugRadioOverride.audience !== null
      ? debugRadioOverride.audience
      : radioAudience;

  const voiceChannel = useMemo<VoiceChannelId | null>(
    () =>
      resolveVoiceChannel({
        myRole,
        isEliminated: Boolean(myCaughtRecord),
        isSpectator,
        radioModeEnabled: effectiveRadioModeEnabled,
        radioAudience: effectiveRadioAudience,
      }),
    [
      myRole,
      myCaughtRecord,
      isSpectator,
      effectiveRadioModeEnabled,
      effectiveRadioAudience,
    ]
  );

  const [voiceSnapshot, setVoiceSnapshot] = useState<VoiceCallSnapshot>({
    joined: false,
    connecting: false,
    channel: voiceChannel,
    muted: false,
    speakerMuted: false,
    pttMode: effectiveRadioModeEnabled,
    pttActive: false,
    localSpeaking: false,
    hasMic: true,
    playbackBlocked: false,
    connectedCount: 0,
    connectingCount: 0,
    error: null,
    activeSpeech: null,
    peers: [],
  });
  const [voiceCallNotice, setVoiceCallNotice] = useState<string | null>(null);
  const [sandboxVoiceFeedback, setSandboxVoiceFeedback] = useState<string | null>(null);
  const voiceManagerRef = useRef<VoiceCallManager | null>(null);
  const voiceJoinedRef = useRef(false);
  const usedVoiceCallRef = useRef(false);
  const prevVoiceChannelRef = useRef<VoiceChannelId | null>(voiceChannel);
  const voiceNoticeTimerRef = useRef<number | null>(null);

  const canRunBotVoice =
    sandboxUnlocked || hasBotsInMatch || isForceLocalSandboxEnabled();

  voiceJoinedRef.current = voiceSnapshot.joined;

  const showVoiceNotice = (msg: string) => {
    setVoiceCallNotice(msg);
    setSandboxVoiceFeedback(msg);
    if (voiceNoticeTimerRef.current !== null) {
      window.clearTimeout(voiceNoticeTimerRef.current);
    }
    voiceNoticeTimerRef.current = window.setTimeout(() => {
      setVoiceCallNotice(null);
      voiceNoticeTimerRef.current = null;
    }, 5200);
  };

  useEffect(() => {
    const manager = new VoiceCallManager({
      roomId: room.id,
      playerId: currentPlayerId,
      playerName: currentPlayer?.name || 'Jugador',
      radioModeEnabled: effectiveRadioModeEnabled,
      radioClearRangeM,
      radioMaxRangeM,
      onSnapshot: (snap) => {
        setVoiceSnapshot(snap);
      },
    });
    voiceManagerRef.current = manager;
    return () => {
      if (voiceNoticeTimerRef.current !== null) {
        window.clearTimeout(voiceNoticeTimerRef.current);
        voiceNoticeTimerRef.current = null;
      }
      manager.destroy();
      voiceManagerRef.current = null;
    };
  }, [room.id, currentPlayerId]);

  useEffect(() => {
    voiceManagerRef.current?.updateRadioConfig({
      radioModeEnabled: effectiveRadioModeEnabled,
      radioClearRangeM,
      radioMaxRangeM,
    });
  }, [effectiveRadioModeEnabled, radioClearRangeM, radioMaxRangeM]);

  useEffect(() => {
    voiceManagerRef.current?.updatePositions(myPos, otherLocations);
  }, [myPos, otherLocations]);

  // Sincronizar cambio de canal y bots vivos en llamada (siempre actualizando canal antes de peers)
  useEffect(() => {
    const manager = voiceManagerRef.current;
    if (!manager) return;

    const prevChannel = prevVoiceChannelRef.current;
    const wasJoined = voiceJoinedRef.current;
    manager.updateChannel(voiceChannel);

    if (prevChannel !== voiceChannel) {
      if (voiceChannel === null && prevChannel !== null) {
        if (wasJoined) {
          playVoiceAllyCaughtSound(false);
        }
        showVoiceNotice('📞 Has sido pillado: sales de la llamada de equipo.');
      } else if (prevChannel === 'hiders' && voiceChannel === 'seekers') {
        if (wasJoined) {
          playVoiceAllyCaughtSound(true);
        }
        showVoiceNotice(
          wasJoined
            ? '📞 Sales de Fugitivos y te unes a la llamada de Buscadores.'
            : '📞 Ahora perteneces al canal de Buscadores.'
        );
      }
      prevVoiceChannelRef.current = voiceChannel;
    }

    if (!canRunBotVoice || matchWinner || !voiceChannel) {
      manager.setSimulatedPeers([]);
      return;
    }
    const simList: SimulatedVoicePeerInput[] = [];
    players.forEach((p) => {
      if (!isBotPlayerId(p.id) || caughtMap[p.id]) return;
      const role: PlayerRole = match?.roles?.[p.id] ?? 'hider';
      const botChannel: VoiceChannelId =
        effectiveRadioModeEnabled && effectiveRadioAudience === 'all'
          ? 'all'
          : role === 'seeker'
          ? 'seekers'
          : 'hiders';
      if (botChannel === voiceChannel) {
        simList.push({
          playerId: p.id,
          name: p.name,
          role,
          channel: botChannel,
        });
      }
    });
    manager.setSimulatedPeers(simList);
  }, [
    canRunBotVoice,
    matchWinner,
    voiceChannel,
    players,
    match?.roles,
    caughtMap,
    effectiveRadioModeEnabled,
    effectiveRadioAudience,
  ]);

  // Charla de voz automática de los bots al entrar a la llamada y de forma periódica
  useEffect(() => {
    if (
      !canRunBotVoice ||
      !sandboxBotsVoiceAuto ||
      !voiceSnapshot.joined ||
      !voiceChannel ||
      matchWinner
    ) {
      return;
    }
    const speakNow = () => {
      const res = voiceManagerRef.current?.triggerSimulatedSpeech();
      if (res) {
        showVoiceNotice(`🎙️ ${res.botName}: «${res.line}»`);
      }
    };
    const initialTimer = window.setTimeout(speakNow, 900);
    const intervalTimer = window.setInterval(speakNow, 7500);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalTimer);
    };
  }, [
    canRunBotVoice,
    sandboxBotsVoiceAuto,
    voiceSnapshot.joined,
    voiceChannel,
    matchWinner,
  ]);

  const handleJoinVoiceCall = async (forceAllowNoMic = false) => {
    if (!voiceChannel || !voiceManagerRef.current) return;
    unlockRetroAudio();
    voiceManagerRef.current.unlockAudio();
    const ok = await voiceManagerRef.current.join(voiceChannel, {
      allowNoMic: forceAllowNoMic || canRunBotVoice,
    });
    if (ok) {
      usedVoiceCallRef.current = true;
      playVoiceCallJoinSound(effectiveRadioModeEnabled);
    }
  };

  const handleLeaveVoiceCall = () => {
    voiceManagerRef.current?.leave();
    playVoiceCallLeaveSound(effectiveRadioModeEnabled);
  };

  const handleToggleVoiceMute = () => {
    voiceManagerRef.current?.setMuted(!voiceSnapshot.muted);
  };

  const handleToggleVoiceSpeaker = () => {
    voiceManagerRef.current?.setSpeakerMuted(!voiceSnapshot.speakerMuted);
  };

  const handleToggleVoicePttMode = () => {
    voiceManagerRef.current?.setPttMode(!voiceSnapshot.pttMode);
  };

  const handleVoicePttChange = (active: boolean) => {
    if (!voiceManagerRef.current) return;
    if (active !== voiceSnapshot.pttActive && effectiveRadioModeEnabled) {
      playRadioSquelchSound(active ? 'tx_start' : 'tx_end');
    }
    voiceManagerRef.current.setPttActive(active);
  };

  const handleUnlockVoiceAudio = () => {
    unlockRetroAudio();
    voiceManagerRef.current?.unlockAudio();
  };

  const handleReconnectVoice = () => {
    unlockRetroAudio();
    void voiceManagerRef.current?.reconnectAll();
  };

  useEffect(() => {
    const unsubPrefs = subscribePreferences((nextPrefs) => {
      setAppPrefs(nextPrefs);
      setMyEquippedCosmetics(getEquippedCosmetics());
    });
    const unsubSandbox = subscribeSecretSandbox(() => {
      setMyEquippedCosmetics(getEquippedCosmetics());
    });
    return () => {
      unsubPrefs();
      unsubSandbox();
    };
  }, []);

  const effectivePlayerCosmetics = useMemo(() => {
    const myPhoto = sanitizeAvatarPhoto(
      loadProfile().avatarPhoto ??
        room.rules.playerCosmetics?.[currentPlayerId]?.avatarPhoto
    );
    return {
      ...(room.rules.playerCosmetics || {}),
      [currentPlayerId]: myPhoto
        ? { ...myEquippedCosmetics, avatarPhoto: myPhoto }
        : myEquippedCosmetics,
    };
  }, [room.rules.playerCosmetics, currentPlayerId, myEquippedCosmetics]);

  const gpsFilterRef = useRef<GpsFilterState>(createGpsFilterState());
  const lastPocketVoiceAtRef = useRef<number>(0);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileControllerRef = useRef<ResilientTileLayerController | null>(null);
  const stormLayerRef = useRef<L.LayerGroup | null>(null);
  const stormRendererRef = useRef<L.SVG | null>(null);
  const stormMaskRef = useRef<L.Polygon | null>(null);
  const stormBorderRef = useRef<L.Circle | null>(null);
  const nextZoneCircleRef = useRef<L.Circle | null>(null);
  const lastNextZoneIdRef = useRef<string | null>(null);
  const beaconLayerRef = useRef<L.LayerGroup | null>(null);
  const dropsLayerRef = useRef<L.LayerGroup | null>(null);
  const trailLayerRef = useRef<L.LayerGroup | null>(null);
  const radarLayerRef = useRef<L.LayerGroup | null>(null);
  const radarWaveCirclesRef = useRef<L.Circle[]>([]);
  const fogLayerRef = useRef<L.LayerGroup | null>(null);
  const fogMaskRef = useRef<L.Polygon | null>(null);
  const fogCircleRef = useRef<L.Circle | null>(null);
  const guideLayerRef = useRef<L.LayerGroup | null>(null);
  const guideLineRef = useRef<L.Polyline | null>(null);
  const guideExitRef = useRef<L.Marker | null>(null);
  const othersLayerRef = useRef<L.LayerGroup | null>(null);
  const selfLayerRef = useRef<L.LayerGroup | null>(null);
  const sendLocationRef = useRef<((p: PlayerLocationPayload) => void) | null>(
    null
  );
  const sendPhotoProofRef = useRef<((p: PhotoProofPayload) => void) | null>(
    null
  );
  const trailHistoryRef = useRef<
    Record<string, Array<{ lat: number; lng: number; at: number }>>
  >({});
  const fullPathHistoryRef = useRef<
    Record<string, { points: MatchPathPoint[]; totalMeters: number }>
  >({});
  const recapLoadedKeyRef = useRef<string | null>(null);
  const joystickActiveRef = useRef(false);
  const lastSimBroadcastMsRef = useRef(0);
  const canRecordRecapRef = useRef(false);
  const recapAnchorMsRef = useRef(Date.now());
  const lastMoveStepRef = useRef<{ lat: number; lng: number; atMs: number } | null>(
    null
  );
  const speedSamplesRef = useRef<Array<{ lat: number; lng: number; atMs: number }>>([]);
  const slowStealthSinceRef = useRef<number | null>(null);
  const prevHotColdDistRef = useRef<number | null>(null);
  const lastThermalTickAtRef = useRef<number>(0);
  const alertedBatteryOfflineRef = useRef<Set<string>>(new Set());
  const prevPhotoSubmittedCountRef = useRef<number>(0);
  const motionAnchorRef = useRef<{ lat: number; lng: number; sinceMs: number } | null>(
    null
  );
  const lastRadarCycleRef = useRef<number>(-1);
  const radarSweepStartMsRef = useRef<number>(0);
  const radarSweepOriginsRef = useRef<Array<{ lat: number; lng: number }>>([]);
  const photoAutoStartedRef = useRef(false);
  const lastPhotoChallengeIdRef = useRef<string | null>(null);
  const photoTimeoutSentRef = useRef<string | null>(null);

  const activeZonesRef = useRef(activeZones);
  const snapshotRef = useRef(evaluateStormAtElapsed(activeZones, 0));
  const startedAtRef = useRef(match?.startedAt);
  const stormDelayMsRef = useRef(0);
  const myRoleRef = useRef(myRole);
  const myPosRef = useRef(myPos);
  const fogConfigRef = useRef({ enabled: fogEnabled, radiusM: fogRadiusM });
  const radarRangeRef = useRef(radarRangeM);
  const isPhaseActiveForEffectsRef = useRef(false);
  const isSpectatorRef = useRef(false);
  const stormEliminationSentRef = useRef(false);
  const locEliminationSentRef = useRef(false);
  const winnerSentRef = useRef(false);
  const beaconUnlockNotifiedRef = useRef(false);
  const lastWinnerNotifiedRef = useRef<string | null>(null);
  const waitTriggeredForEndRef = useRef<string | null>(null);
  const waitDeadlineMsRef = useRef<number | null>(null);
  const seenCaughtIdsRef = useRef<Set<string>>(new Set(Object.keys(caughtMap)));
  const seenInfectedIdsRef = useRef<Set<string>>(
    new Set(Object.keys(infectedMap))
  );
  const shownEliminationKeysRef = useRef<Set<string>>(new Set());
  const shownInfectionKeysRef = useRef<Set<string>>(new Set());
  const botVectorsRef = useRef<Record<string, BotMotionVector>>({});
  const botStreetGraphRef = useRef<StreetGraph | null>(null);
  const botStreetGraphZoneKeyRef = useRef<string | null>(null);
  const lastBotTickAtRef = useRef<number | null>(null);
  const botStartAtMsRef = useRef<number>(Date.now());
  const lastNearAnchorAtRef = useRef<number>(0);
  const lastBotCaptureAtRef = useRef<number>(0);
  const trailEnabledRef = useRef(trailEnabled);
  const trailDurationSecRef = useRef(trailDurationSec);
  const chatAllowedRef = useRef(chatAllowed);
  const rolesRef = useRef(match?.roles || {});
  const playersRef = useRef(players);
  const abilityUsesRef = useRef(match?.abilityUses || {});
  const activeCloaksRef = useRef(match?.activeCloaks || {});
  const activeDecoysRef = useRef(match?.activeDecoys || []);
  const extractionBeaconRef = useRef(extractionBeacon);
  const isBeaconUnlockedRef = useRef(false);
  const isHuntPhaseRef = useRef(false);
  const matchWinnerRef = useRef(matchWinner);
  const otherLocationsRef = useRef(otherLocations);
  const isMyStealthStillRef = useRef(false);
  const isMyCloakActiveRef = useRef(false);
  const debugUsedInMatchRef = useRef(isDebugModeNow);
  const caughtMapRef = useRef(caughtMap);
  caughtMapRef.current = caughtMap;
  const syncedNowMsRef = useRef(Date.now());
  const isStormExposedRef = useRef(false);
  const isMyCampExposedRef = useRef(false);
  const mySpeedMpsRef = useRef(0);
  const myLocationStatusRef = useRef(myLocationStatus);
  const peerLocationStatusesRef = useRef(peerLocationStatuses);
  const classicHintRevealUntilMsRef = useRef(0);
  const radarBlipsRef = useRef(radarBlips);
  const isPhotoWindowOrReviewRef = useRef(false);
  const startSignalPlayedRef = useRef(false);
  const hiderHideThemePlayedRef = useRef(false);
  const prevPhaseRef = useRef<'roulette' | 'hiding' | 'hunting' | null>(null);
  const lastHideTickSecRef = useRef<number | null>(null);
  const lastEndgameTickSecRef = useRef<number | null>(null);
  const campEliminationSentRef = useRef(false);
  const hadAntiCampWarningRef = useRef(false);
  const stormOutsideTotalMsRef = useRef(0);
  const pocketActiveMsRef = useRef(0);
  const pocketTotalMsRef = useRef(0);
  const lastTelemetryTickMsRef = useRef<number>(Date.now());
  const reachedFinalZoneRef = useRef(false);
  const usedAbilityKindsRef = useRef<{ decoy: boolean; cloak: boolean }>({
    decoy: false,
    cloak: false,
  });
  const lastTechAbilityAtMsRef = useRef<number>(0);
  const hadTechHunterCatchRef = useRef(false);
  const endSnapshotTelemetryRef = useRef<{
    nearestSeekerDistM: number | null;
    timeRemainingSec: number | null;
  }>({ nearestSeekerDistM: null, timeRemainingSec: null });
  const prevZonePhaseIdxRef = useRef<number | null>(null);
  const prevZoneStageRef = useRef<'waiting' | 'shrinking' | 'final' | null>(null);
  const prevInStormRef = useRef<boolean>(false);
  const lastStormCriticalTickSecRef = useRef<number | null>(null);
  const prevBeaconCapturingRef = useRef<boolean>(false);
  const lastBeaconTickSecRef = useRef<number>(-1);
  const prevStealthActiveRef = useRef<boolean>(false);
  const prevAntiCampWarnRef = useRef<boolean>(false);
  const prevAntiCampExposedRef = useRef<boolean>(false);
  const prevPanicActiveRef = useRef<boolean>(false);
  const prevPhotoReviewRef = useRef<boolean>(false);
  const prevMyPhotoStatusRef = useRef<string | null>(null);
  const prevContractTargetIdRef = useRef<string | null>(null);
  const prevContractsCompletedRef = useRef<number>(0);
  const seenRemoteDecoyIdsRef = useRef<Set<string> | null>(null);
  const seenRemoteCloakValsRef = useRef<Record<string, string> | null>(null);
  const seenRemoteAbilityUsesRef = useRef<Record<string, number> | null>(null);
  const lastLocalAbilitySoundAtRef = useRef<number>(0);
  const rlglRedAnchorRef = useRef<{
    cycleIndex: number;
    lat: number;
    lng: number;
    startedAtMs: number;
    settleReady: boolean;
  } | null>(null);
  const rlglViolatedCycleRef = useRef<number>(-1);
  const rlglEliminationSentRef = useRef<boolean>(false);
  const prevRlglPhaseRef = useRef<RedLightPhase | null>(null);
  const isMyRlglExposedRef = useRef<boolean>(false);
  const rlglPhaseRef = useRef<RedLightPhase>('green');
  const lastRlglFreezeTickMsRef = useRef<number | null>(null);
  const activeSupplyDropsRef = useRef<SupplyDropRecord[]>(activeSupplyDrops);
  const supplyDropsRef = useRef<SupplyDropRecord[]>(supplyDrops);
  const dropBonusChargesByRef = useRef<Record<string, number>>(dropBonusChargesBy);
  const huntElapsedSecRef = useRef<number>(0);
  const collectingDropIdsRef = useRef<Set<string>>(new Set());
  const relocatingDropIdsRef = useRef<Set<string>>(new Set());
  const lastDropSpawnAtMsRef = useRef<number>(0);
  const dropSpawningRef = useRef<boolean>(false);
  const seenCollectedDropIdsRef = useRef<Set<string> | null>(null);

  const clockOffsetRef = useRef(clockOffsetMs);

  activeZonesRef.current = activeZones;
  startedAtRef.current = match?.startedAt;
  myRoleRef.current = myRole;
  myPosRef.current = myPos;
  isSpectatorRef.current = isSpectator;
  clockOffsetRef.current = clockOffsetMs;
  fogConfigRef.current = { enabled: fogEnabled, radiusM: fogRadiusM };
  radarRangeRef.current = radarRangeM;
  joystickActiveRef.current = joystickActive;
  rolesRef.current = match?.roles || {};
  playersRef.current = players;
  abilityUsesRef.current = match?.abilityUses || {};
  activeCloaksRef.current = match?.activeCloaks || {};
  activeDecoysRef.current = match?.activeDecoys || [];
  extractionBeaconRef.current = extractionBeacon;
  activeSupplyDropsRef.current = activeSupplyDrops;
  supplyDropsRef.current = supplyDrops;
  dropBonusChargesByRef.current = dropBonusChargesBy;
  matchWinnerRef.current = matchWinner;
  otherLocationsRef.current = otherLocations;
  trailEnabledRef.current = trailEnabled;
  trailDurationSecRef.current = trailDurationSec;
  chatAllowedRef.current = chatAllowed;

  caughtMapRef.current = caughtMap;
  mySpeedMpsRef.current = mySpeedMps;
  myLocationStatusRef.current = myLocationStatus;
  peerLocationStatusesRef.current = peerLocationStatuses;
  classicHintRevealUntilMsRef.current = classicHintRevealUntilMs;
  radarBlipsRef.current = radarBlips;

  const recapStorageKey = `baliza_recap_${room.id}_${match?.startedAt ?? ''}`;
  if (recapLoadedKeyRef.current !== recapStorageKey) {
    recapLoadedKeyRef.current = recapStorageKey;
    debugUsedInMatchRef.current = isDebugModeNow;
    try {
      const raw = safeSessionGet(recapStorageKey);
      fullPathHistoryRef.current = raw ? JSON.parse(raw) : {};
    } catch {
      fullPathHistoryRef.current = {};
    }
  }
  if (isDebugModeNow) {
    debugUsedInMatchRef.current = true;
  }

  const computeIsPlayerHidden = (pid: string, lat: number, lng: number): boolean => {
    const pRole: PlayerRole = rolesRef.current[pid] ?? 'hider';
    const cloakUntil = activeCloaksRef.current[pid]
      ? new Date(activeCloaksRef.current[pid]).getTime()
      : 0;
    const isCloaked = pRole === 'hider' && cloakUntil > syncedNowMsRef.current;
    const remoteLoc = otherLocationsRef.current[pid];
    const isStealthStill =
      stealthStillEnabled &&
      pRole === 'hider' &&
      (pid === currentPlayerId
        ? isMyStealthStillRef.current
        : Boolean(remoteLoc?.isStill));
    const stormExposed =
      pid === currentPlayerId
        ? isStormExposedRef.current
        : Boolean(remoteLoc?.stormExposed);
    const isCampExposed =
      antiCampEnabled &&
      (pid === currentPlayerId
        ? isMyCampExposedRef.current
        : Boolean(remoteLoc?.campExposed));
    const isRlglExposed =
      redLightGreenLightEnabled &&
      (pid === currentPlayerId
        ? isMyRlglExposedRef.current
        : Boolean(remoteLoc?.rlglExposed));
    const isLocOff =
      locationGuardEnabled &&
      (pid === currentPlayerId
        ? myLocationStatusRef.current === 'disabled'
        : peerLocationStatusesRef.current[pid] === 'disabled' ||
          Boolean(remoteLoc?.locationDisabled));

    if (stormExposed || isCampExposed || isRlglExposed || isLocOff) {
      return false;
    }
    if (isCloaked || isStealthStill) {
      return true;
    }
    if (!isHuntPhaseRef.current && pRole === 'hider') {
      return true;
    }

    let minDistToRival: number | null = null;
    playersRef.current.forEach((other) => {
      if (other.id === pid || caughtMapRef.current[other.id]) return;
      const otherRole = rolesRef.current[other.id] ?? 'hider';
      if (otherRole === pRole) return;
      const otherLoc =
        other.id === currentPlayerId ? myPosRef.current : otherLocationsRef.current[other.id];
      if (!otherLoc) return;
      const d = distanceMeters(lat, lng, otherLoc.lat, otherLoc.lng);
      if (minDistToRival === null || d < minDistToRival) {
        minDistToRival = d;
      }
    });

    const isClassicHintRevealed = Boolean(
      classicHintsEnabled &&
        isHuntPhaseRef.current &&
        classicHintRevealUntilMsRef.current > Date.now() &&
        (pRole === 'hider' || (classicHintsIncludeSeeker && pRole === 'seeker'))
    );
    const speedMps =
      pid === currentPlayerId ? mySpeedMpsRef.current : remoteLoc?.speedMps ?? 0;
    const isSpeedExposed = Boolean(fogEnabled && speedMps >= 2.8);
    const isRadarPinged = Boolean(
      radarEnabled &&
        pRole === 'hider' &&
        radarBlipsRef.current.some(
          (b) => b.playerId === pid && Date.now() - b.atMs < 4700
        )
    );

    const visibleToRivals =
      isRadarPinged ||
      shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: pRole === 'hider' ? 'seeker' : 'hider',
        otherRole: pRole,
        hidersCanSeeSeekers,
        seekersCanSeeHiders,
        hidersCanSeeHiders: Boolean(room.rules.hidersCanSeeHiders),
        isPhotoChallengeActive: isPhotoWindowOrReviewRef.current,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed,
        isSpeedExposed,
        fogEnabled,
        distanceToOtherM: minDistToRival,
        fogRadiusM,
      });

    return !visibleToRivals;
  };

  const recordRecapPoint = (
    pid: string,
    lat: number,
    lng: number,
    tSec: number,
    hidden = false
  ) => {
    const prev = fullPathHistoryRef.current[pid] || {
      points: [],
      totalMeters: 0,
    };
    const last = prev.points[prev.points.length - 1];
    const stepMeters = last ? distanceMeters(last.lat, last.lng, lat, lng) : 0;
    const visibilityChanged = Boolean(last) && Boolean(last.hidden) !== Boolean(hidden);
    if (!last || stepMeters >= 5 || (visibilityChanged && tSec - last.tSec >= 0.4)) {
      const nextPoints = [
        ...prev.points,
        {
          lat,
          lng,
          tSec: Math.max(0, Number(tSec.toFixed(1))),
          ...(hidden ? { hidden: true } : {}),
        },
      ].slice(-600);
      fullPathHistoryRef.current[pid] = {
        points: nextPoints,
        totalMeters: prev.totalMeters + (last ? stepMeters : 0),
      };
      safeSessionSet(
        recapStorageKey,
        JSON.stringify(fullPathHistoryRef.current)
      );
      setRecapVersion((v) => v + 1);
    }
  };

  // Reloj preciso (100ms) para que transiciones de fase y cuentas atrás vayan a la vez en todos los móviles
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 100);
    return () => window.clearInterval(timer);
  }, []);

  // Desbloquear Web Audio con el primer toque
  useEffect(() => {
    const handleUnlock = () => unlockRetroAudio();
    window.addEventListener('pointerdown', handleUnlock, {
      once: true,
      passive: true,
    });
    return () => window.removeEventListener('pointerdown', handleUnlock);
  }, []);

  const myCaughtAt = myCaughtRecord?.at ?? null;

  // Mostrar animación pixel-art de eliminación una sola vez cuando el jugador actual es eliminado (nunca al entrar tarde como espectador)
  useEffect(() => {
    if (!myCaughtAt) {
      setShowEliminationOverlay(false);
      return;
    }
    const seenKey = `baliza_elim_seen_${room.id}_${currentPlayerId}_${myCaughtAt}`;
    if (myCaughtRecord?.byPlayerId === 'late_join') {
      shownEliminationKeysRef.current.add(seenKey);
      safeSessionSet(seenKey, '1');
      setShowEliminationOverlay(false);
      return;
    }
    if (
      shownEliminationKeysRef.current.has(seenKey) ||
      safeSessionGet(seenKey) === '1'
    ) {
      return;
    }
    shownEliminationKeysRef.current.add(seenKey);
    safeSessionSet(seenKey, '1');
    setShowEliminationOverlay(true);
  }, [myCaughtAt, myCaughtRecord?.byPlayerId, room.id, currentPlayerId]);

  // Anti-trampas automático al pasar a Modo Espectador
  useEffect(() => {
    if (!isSpectator) {
      setSpectatorFollowId(null);
      setSpectatorAntiCheatNotice(null);
      return;
    }
    setPocketCompassOn(false);
    setPocketVoiceOn(false);
    setConfirmCatchId(null);
    setConfirmProximityCatchId(null);
    if (!sandboxUnlocked) {
      setJoystickActive(false);
    }
  }, [isSpectator, sandboxUnlocked]);

  useEffect(() => {
    if (!isActiveSpectator || !spectatorFollowId) return;
    if (caughtMap[spectatorFollowId]) {
      setSpectatorFollowId(null);
      return;
    }
    const targetLoc = otherLocations[spectatorFollowId];
    if (targetLoc && mapRef.current) {
      mapRef.current.panTo([targetLoc.lat, targetLoc.lng], { animate: true });
    }
  }, [isActiveSpectator, spectatorFollowId, caughtMap, otherLocations]);

  useEffect(() => {
    if (!isActiveSpectator) return;
    const warnAntiCheat = (msg: string) => {
      setSpectatorAntiCheatNotice(msg);
      window.setTimeout(() => {
        setSpectatorAntiCheatNotice((cur) => (cur === msg ? null : cur));
      }, 4200);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      const lower = ev.key.toLowerCase();
      if (
        ev.key === 'PrintScreen' ||
        ((ev.ctrlKey || ev.metaKey) && lower === 'p') ||
        (ev.metaKey && ev.shiftKey && (lower === 's' || lower === '3' || lower === '4'))
      ) {
        warnAntiCheat('Anti-trampas: no captures ni compartas posiciones con los vivos.');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActiveSpectator]);

  // Detectar nuevas eliminaciones (o revividos) y avisar a toda la sala
  useEffect(() => {
    const currentKeys = Object.keys(caughtMap);
    const prevSet = seenCaughtIdsRef.current;
    const newlyCaught = currentKeys.filter((id) => !prevSet.has(id));
    const newlyUndone = Array.from(prevSet).filter(
      (id) => !Object.prototype.hasOwnProperty.call(caughtMap, id)
    );
    seenCaughtIdsRef.current = new Set(currentKeys);

    if (newlyUndone.length > 0 && newlyCaught.length === 0) {
      playUndoEliminationChime();
    }

    if (newlyCaught.length > 0) {
      const targetId = newlyCaught[newlyCaught.length - 1];
      const rec = caughtMap[targetId];
      const targetName =
        players.find((p) => p.id === targetId)?.name || 'Un jugador';
      if (rec?.byPlayerId === 'late_join') {
        setCaptureToast(`${targetName} ha entrado en modo espectador.`);
      } else if (rec?.byPlayerId === 'storm') {
        setCaptureToast(`${targetName} ha sido eliminado por la tormenta.`);
      } else if (rec?.byPlayerId === 'anticheat') {
        setCaptureToast(`${targetName} ha sido eliminado por desactivar la ubicación.`);
      } else if (rec?.byPlayerId === 'photo') {
        setCaptureToast(`${targetName} eliminado por no hacerse la foto con el cazador.`);
      } else if (rec?.byPlayerId === 'camp') {
        setCaptureToast(`${targetName} ha sido eliminado por quedarse quieto.`);
      } else if (rec?.byPlayerId === 'red_light') {
        setCaptureToast(`${targetName} eliminado por moverse en Luz Roja.`);
      } else {
        const hunterName =
          players.find((p) => p.id === rec?.byPlayerId)?.name || 'Un buscador';
        setCaptureToast(`${hunterName} ha eliminado a ${targetName}.`);
        if (
          rec?.byPlayerId === currentPlayerId &&
          lastTechAbilityAtMsRef.current > 0 &&
          Date.now() - lastTechAbilityAtMsRef.current <= 20000
        ) {
          hadTechHunterCatchRef.current = true;
        }
      }

      // Sonido diferenciado si fuiste tú quien eliminó, o alerta global para el resto (no para espectadores tardíos)
      if (newlyCaught.some((id) => caughtMap[id]?.byPlayerId === currentPlayerId)) {
        playCaptureSuccessSting();
      } else if (
        newlyCaught.some(
          (id) => id !== currentPlayerId && caughtMap[id]?.byPlayerId !== 'late_join'
        )
      ) {
        playGlobalEliminationAlert();
      }

      if (voiceJoinedRef.current) {
        const allyDroppedId = newlyCaught.find((id) => {
          if (id === currentPlayerId) return false;
          if (caughtMap[id]?.byPlayerId === 'late_join') return false;
          if (voiceChannel === 'all') return true;
          const tRole = match?.roles?.[id] ?? 'hider';
          return (
            (voiceChannel === 'hiders' && tRole === 'hider') ||
            (voiceChannel === 'seekers' && tRole === 'seeker')
          );
        });
        if (allyDroppedId) {
          const allyName =
            players.find((p) => p.id === allyDroppedId)?.name || 'Un compañero';
          window.setTimeout(() => {
            playVoiceAllyCaughtSound(false);
          }, 160);
          showVoiceNotice(`📞 ${allyName} fue pillado y salió de la llamada.`);
        }
      }

      const timeout = window.setTimeout(() => {
        setCaptureToast(null);
      }, 5000);
      return () => window.clearTimeout(timeout);
    }
  }, [caughtMap, players, currentPlayerId, voiceChannel, match?.roles]);

  const myInfectedAt = myInfectedRecord?.at ?? null;

  // Mostrar animación pixel-art propia de INFECCIÓN cuando el jugador actual cambia de bando
  useEffect(() => {
    if (!myInfectedAt) {
      setShowInfectionOverlay(false);
      return;
    }
    const seenKey = `baliza_inf_seen_${room.id}_${currentPlayerId}_${myInfectedAt}`;
    if (
      shownInfectionKeysRef.current.has(seenKey) ||
      safeSessionGet(seenKey) === '1'
    ) {
      return;
    }
    shownInfectionKeysRef.current.add(seenKey);
    safeSessionSet(seenKey, '1');
    setShowInfectionOverlay(true);
  }, [myInfectedAt, room.id, currentPlayerId]);

  // Detectar nuevas infecciones y avisar a toda la sala
  useEffect(() => {
    const currentKeys = Object.keys(infectedMap);
    const newlyInfected = currentKeys.filter(
      (id) => !seenInfectedIdsRef.current.has(id)
    );
    seenInfectedIdsRef.current = new Set(currentKeys);

    if (newlyInfected.length > 0) {
      const targetId = newlyInfected[newlyInfected.length - 1];
      const rec = infectedMap[targetId];
      const targetName =
        players.find((p) => p.id === targetId)?.name || 'Un jugador';
      const hunterName =
        players.find((p) => p.id === rec?.byPlayerId)?.name || 'Un buscador';
      const selfInfected = newlyInfected.includes(currentPlayerId);

      setCaptureToast(
        selfInfected
          ? '🧟 ¡Te han infectado! Ahora pasas a pillar como Buscador.'
          : `🧟 ${hunterName} infectó a ${targetName}. ¡Ahora es buscador!`
      );

      if (
        rec?.byPlayerId === currentPlayerId &&
        lastTechAbilityAtMsRef.current > 0 &&
        Date.now() - lastTechAbilityAtMsRef.current <= 20000
      ) {
        hadTechHunterCatchRef.current = true;
      }

      if (!selfInfected) {
        playGlobalInfectionAlert();
        if (voiceJoinedRef.current && voiceChannel === 'hiders') {
          window.setTimeout(() => {
            playVoiceAllyCaughtSound(false);
          }, 160);
          showVoiceNotice(
            `📞 ${targetName} fue infectado: salió de Fugitivos y pasó a Buscadores.`
          );
        }
      } else if (!myInfectedAt) {
        playInfectionAlert(true);
      }

      if (selfInfected && document.visibilityState === 'hidden') {
        void sendBackgroundNotification(
          '🧟 ¡Has sido infectado!',
          `${hunterName} te atrapó. Ahora juegas como Buscador.`,
          'baliza-infected'
        );
      }

      const timeout = window.setTimeout(() => {
        setCaptureToast(null);
      }, 5000);
      return () => window.clearTimeout(timeout);
    }
  }, [infectedMap, players, currentPlayerId, myInfectedAt, voiceChannel]);

  const applyFilteredGpsFix = (
    lat: number,
    lng: number,
    accuracy: number,
    timestampMs: number
  ) => {
    const res = filterGpsSample(
      gpsFilterRef.current,
      {
        lat,
        lng,
        accuracy,
        timestampMs,
      },
      {
        maxColdAccuracyM: 2500,
        maxLockedAccuracyM: 250,
      }
    );
    gpsFilterRef.current = res.state;
    setGpsRejectedJumps(res.state.rejectedJumps);
    if (res.position) {
      setMyPos(res.position);
      return res.position;
    }
    return myPosRef.current;
  };

  // Seguimiento GPS resiliente (alta precisión con respaldo automático estándar/Wi-Fi)
  useEffect(() => {
    if (!isGeolocationSupported()) {
      setGpsError('Tu navegador no admite GPS en vivo.');
      return;
    }

    const handleGpsFix = (pos: GeolocationPosition) => {
      if (joystickActiveRef.current) return;
      notifyLocationGuardActive();
      setGpsError((prev) => {
        if (prev) {
          void onRecheckLocation?.();
        }
        return null;
      });
      applyFilteredGpsFix(
        pos.coords.latitude,
        pos.coords.longitude,
        pos.coords.accuracy,
        pos.timestamp || Date.now()
      );
    };

    const handleGpsErr = (err: GeolocationFailure) => {
      if (joystickActiveRef.current) return;
      if (err.code === 'denied') {
        setGpsError(err.message);
        void onRecheckLocation?.();
        return;
      }
      setGpsError(err.message);
    };

    const stopWatch = watchReliablePosition(handleGpsFix, handleGpsErr);

    const handleResumeFromSleep = () => {
      if (document.visibilityState === 'visible' && !joystickActiveRef.current) {
        void startBackgroundKeepAlive().then((ok) => setBgKeepAliveOn(ok));
        void getReliableCurrentPosition({
          highAccuracyTimeoutMs: 4500,
          fallbackTimeoutMs: 7000,
          maximumAgeMs: 20000,
        })
          .then(handleGpsFix)
          .catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', handleResumeFromSleep);
    window.addEventListener('focus', handleResumeFromSleep);

    return () => {
      stopWatch();
      document.removeEventListener('visibilitychange', handleResumeFromSleep);
      window.removeEventListener('focus', handleResumeFromSleep);
    };
  }, []);

  // Canal en vivo para compartir ubicaciones, rastros y pruebas de foto
  useEffect(() => {
    const sub = subscribeToMatchLocations(room.id, (payload) => {
      if (payload.playerId === currentPlayerId) return;
      setOtherLocations((prev) => ({
        ...prev,
        [payload.playerId]: payload,
      }));
      if (canRecordRecapRef.current) {
        const tSec =
          (Date.now() + clockOffsetRef.current - recapAnchorMsRef.current) / 1000;
        const hidden = computeIsPlayerHidden(
          payload.playerId,
          payload.lat,
          payload.lng
        );
        recordRecapPoint(payload.playerId, payload.lat, payload.lng, tSec, hidden);
      }
      if (trailEnabled && !payload.isStill) {
        const list = trailHistoryRef.current[payload.playerId] || [];
        const last = list[list.length - 1];
        if (!last || distanceMeters(last.lat, last.lng, payload.lat, payload.lng) >= 4) {
          const cutoff = Date.now() - trailDurationSec * 1000;
          trailHistoryRef.current[payload.playerId] = [
            ...list.filter((pt) => pt.at >= cutoff),
            { lat: payload.lat, lng: payload.lng, at: Date.now() },
          ].slice(-90);
          setTrailVersion((v) => v + 1);
        }
      }
    });
    sendLocationRef.current = sub.sendLocation;

    const photoSub = subscribeToPhotoProofs(room.id, (proof) => {
      setPhotoProofs((prev) => ({
        ...prev,
        [`${proof.challengeId}:${proof.playerId}`]: proof,
      }));
    });
    sendPhotoProofRef.current = photoSub.sendProof;

    return () => {
      sendLocationRef.current = null;
      sendPhotoProofRef.current = null;
      sub.unsubscribe();
      photoSub.unsubscribe();
    };
  }, [room.id, currentPlayerId, trailEnabled, trailDurationSec]);

  const syncedNowMs = nowMs + clockOffsetMs;

  const startMs = useMemo(() => {
    if (!match?.startedAt) return syncedNowMs;
    const parsed = new Date(match.startedAt).getTime();
    return Number.isNaN(parsed) ? syncedNowMs : parsed;
  }, [match?.startedAt]);

  const rouletteDurationMs = match?.rouletteDurationMs ?? 0;
  const seekerOrder = match?.seekerOrder ?? [];
  const hideTimeSec = match?.hideTimeSec ?? room.rules.hideTimeSec ?? 30;
  const hideDurationMs = hideTimeSec * 1000;
  const rouletteEndMs = startMs + rouletteDurationMs;
  const huntStartMs = rouletteEndMs + hideDurationMs;
  stormDelayMsRef.current = rouletteDurationMs + hideDurationMs;

  const isRoulettePhase =
    rouletteDurationMs > 0 && seekerOrder.length > 0 && syncedNowMs < rouletteEndMs;
  const isHidePhase = !isRoulettePhase && syncedNowMs < huntStartMs;
  const isHuntPhase = !isRoulettePhase && !isHidePhase;
  const hideRemainingSec = isHidePhase
    ? Math.min(hideTimeSec, Math.max(0, (huntStartMs - syncedNowMs) / 1000))
    : 0;

  const huntElapsedSec = useMemo(() => {
    return Math.max(0, (syncedNowMs - huntStartMs) / 1000);
  }, [syncedNowMs, huntStartMs]);
  huntElapsedSecRef.current = huntElapsedSec;

  const roundRemainingSec = useMemo(() => {
    const totalRoundSec = (room.rules.roundDuration || 30) * 60;
    return Math.max(0, totalRoundSec - huntElapsedSec);
  }, [room.rules.roundDuration, huntElapsedSec]);

  const hasMatchStarted = syncedNowMs >= startMs;
  canRecordRecapRef.current = hasMatchStarted && !isRoulettePhase && !matchWinner;
  recapAnchorMsRef.current = rouletteEndMs;

  // Sonido de inicio para todos los jugadores justo en t=0 sincronizado
  useEffect(() => {
    if (!hasMatchStarted || startSignalPlayedRef.current) return;
    if (syncedNowMs - startMs < 15000) {
      startSignalPlayedRef.current = true;
      playMatchStartSignal();
    }
  }, [hasMatchStarted, startMs, syncedNowMs]);

  // Sintonía cuando los fugitivos empiezan a correr y aviso a todos al terminar la cuenta atrás
  useEffect(() => {
    if (!hasMatchStarted) return;
    const currentPhase: 'roulette' | 'hiding' | 'hunting' = isRoulettePhase
      ? 'roulette'
      : isHidePhase
      ? 'hiding'
      : 'hunting';
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = currentPhase;

    if (
      myRole === 'hider' &&
      currentPhase === 'hiding' &&
      !hiderHideThemePlayedRef.current &&
      huntStartMs - (Date.now() + clockOffsetRef.current) > 2000
    ) {
      hiderHideThemePlayedRef.current = true;
      const playback = playMatchStartSuspenseTheme();
      return () => {
        playback.stop();
      };
    }

    if (prevPhase === 'hiding' && currentPhase === 'hunting') {
      playHuntStartSting();
      if (document.visibilityState === 'hidden') {
        void sendBackgroundNotification(
          '¡Empieza la caza!',
          myRole === 'seeker'
            ? 'La cuenta atrás terminó. ¡Sal a buscar!'
            : 'Los buscadores acaban de salir.',
          'baliza-hunt-start'
        );
      }
    }
  }, [hasMatchStarted, isRoulettePhase, isHidePhase, myRole, huntStartMs]);

  // Tics de cuenta atrás también para los fugitivos durante el escondite inicial
  useEffect(() => {
    if (matchWinner || !isHidePhase || myRole !== 'hider') {
      lastHideTickSecRef.current = null;
      return;
    }
    const ceilSec = Math.max(0, Math.ceil(hideRemainingSec));
    if (ceilSec > 0 && lastHideTickSecRef.current !== ceilSec) {
      lastHideTickSecRef.current = ceilSec;
      playSeekerCountdownBeep(ceilSec);
    }
  }, [matchWinner, isHidePhase, myRole, hideRemainingSec]);

  // Tics de cuenta atrás finales cuando quedan <= 30 segundos para acabar la partida
  useEffect(() => {
    if (!timeVictoryEnabled || !isHuntPhase || matchWinner) {
      lastEndgameTickSecRef.current = null;
      return;
    }
    const ceilEndSec = Math.ceil(roundRemainingSec);
    if (ceilEndSec <= 0 || ceilEndSec > 30) {
      if (ceilEndSec > 30) {
        lastEndgameTickSecRef.current = null;
      }
      return;
    }
    if (lastEndgameTickSecRef.current !== ceilEndSec) {
      lastEndgameTickSecRef.current = ceilEndSec;
      playEndgameCountdownTick(ceilEndSec);
    }
  }, [timeVictoryEnabled, isHuntPhase, matchWinner, roundRemainingSec]);

  const snapshot = useMemo(() => {
    return evaluateStormAtElapsed(activeZones, huntElapsedSec);
  }, [activeZones, huntElapsedSec]);
  snapshotRef.current = snapshot;

  const stormOverflowMeters = useMemo(() => {
    if (!myPos) return null;
    const d = distanceMeters(
      myPos.lat,
      myPos.lng,
      snapshot.currentLat,
      snapshot.currentLng
    );
    return d - snapshot.currentRadius;
  }, [myPos, snapshot.currentLat, snapshot.currentLng, snapshot.currentRadius]);

  // Los buscadores pueden permanecer en la tormenta indefinidamente sin penalización
  const isInStorm =
    !matchWinner &&
    isHuntPhase &&
    myRole === 'hider' &&
    stormOverflowMeters !== null &&
    stormOverflowMeters > GPS_STORM_TOLERANCE_M;

  useEffect(() => {
    if (isInStorm) {
      setStormEnteredAtMs((prev) => {
        if (prev === null && document.visibilityState === 'hidden') {
          void sendBackgroundNotification(
            '⚠️ ¡Estás en la tormenta!',
            `Vuelve a la zona segura antes de ${stormGraceMaxSec} s o serás eliminado.`,
            'baliza-storm'
          );
        }
        return prev ?? Date.now();
      });
    } else {
      setStormEnteredAtMs(null);
      stormEliminationSentRef.current = false;
    }
  }, [isInStorm, stormGraceMaxSec]);

  const stormTimeSpentSec =
    isInStorm && stormEnteredAtMs !== null
      ? Math.max(0, (nowMs - stormEnteredAtMs) / 1000)
      : 0;
  const stormGraceRemainingSec = Math.max(
    0,
    stormGraceMaxSec - stormTimeSpentSec
  );

  const isStormExposed =
    isInStorm && stormTimeSpentSec >= stormGraceMaxSec / 2;

  // Sonidos por cambio de fase de zona, inicio de encogimiento y entrada/salida/crítico en tormenta
  useEffect(() => {
    if (!isHuntPhase || matchWinner) {
      prevZonePhaseIdxRef.current = null;
      prevZoneStageRef.current = null;
      return;
    }
    if (prevZonePhaseIdxRef.current === null) {
      prevZonePhaseIdxRef.current = snapshot.phaseIndex;
    } else if (snapshot.phaseIndex > prevZonePhaseIdxRef.current) {
      prevZonePhaseIdxRef.current = snapshot.phaseIndex;
      playZonePhaseChangeSound(
        activeZones.length > 0 && snapshot.phaseIndex >= activeZones.length - 1
      );
    }

    if (prevZoneStageRef.current === null) {
      prevZoneStageRef.current = snapshot.stage;
    } else {
      if (
        snapshot.stage === 'shrinking' &&
        prevZoneStageRef.current !== 'shrinking'
      ) {
        playStormShrinkingAlert();
      }
      prevZoneStageRef.current = snapshot.stage;
    }
  }, [isHuntPhase, matchWinner, snapshot.phaseIndex, snapshot.stage, activeZones.length]);

  useEffect(() => {
    if (!isHuntPhase || matchWinner || myCaughtRecord) {
      prevInStormRef.current = false;
      lastStormCriticalTickSecRef.current = null;
      return;
    }
    if (isInStorm && !prevInStormRef.current) {
      playStormEnterAlert();
    } else if (!isInStorm && prevInStormRef.current) {
      playStormSafeExitChime();
      lastStormCriticalTickSecRef.current = null;
    }
    prevInStormRef.current = isInStorm;

    if (isInStorm) {
      const ceilRem = Math.ceil(stormGraceRemainingSec);
      if (ceilRem >= 1 && ceilRem <= 5 && lastStormCriticalTickSecRef.current !== ceilRem) {
        lastStormCriticalTickSecRef.current = ceilRem;
        playStormCriticalTick(ceilRem);
      }
    }
  }, [isHuntPhase, matchWinner, myCaughtRecord, isInStorm, stormGraceRemainingSec]);

  useEffect(() => {
    if (
      !matchWinner &&
      isHuntPhase &&
      isInStorm &&
      stormGraceRemainingSec <= 0 &&
      !myCaughtRecord &&
      !stormEliminationSentRef.current
    ) {
      stormEliminationSentRef.current = true;
      void onMarkCaught(currentPlayerId, 'storm');
    }
  }, [
    matchWinner,
    isHuntPhase,
    isInStorm,
    stormGraceRemainingSec,
    myCaughtRecord,
    currentPlayerId,
    onMarkCaught,
  ]);

  // Guardia anti-trampas de ubicación GPS: bloqueo, revelación de última posición y eliminación tras 15 s
  const isMyLocationTampered =
    locationGuardEnabled &&
    !joystickActive &&
    hasMatchStarted &&
    !isRoulettePhase &&
    !matchWinner &&
    !myCaughtRecord &&
    (myLocationStatus === 'disabled' || Boolean(gpsError));

  useEffect(() => {
    if (isMyLocationTampered) {
      setLocDisabledSinceMs((prev) => {
        if (prev === null) {
          playLocationTamperAlarm();
        }
        return prev ?? Date.now();
      });
    } else {
      setLocDisabledSinceMs(null);
      locEliminationSentRef.current = false;
    }
  }, [isMyLocationTampered]);

  const locOffElapsedSec =
    isMyLocationTampered && locDisabledSinceMs !== null
      ? Math.max(0, (nowMs - locDisabledSinceMs) / 1000)
      : 0;
  const locGraceRemainingSec = Math.max(
    0,
    LOCATION_GRACE_SEC - locOffElapsedSec
  );

  useEffect(() => {
    if (
      isMyLocationTampered &&
      myRole === 'hider' &&
      locGraceRemainingSec <= 0 &&
      !myCaughtRecord &&
      !locEliminationSentRef.current
    ) {
      locEliminationSentRef.current = true;
      void onMarkCaught(currentPlayerId, 'anticheat');
    }
  }, [
    isMyLocationTampered,
    myRole,
    locGraceRemainingSec,
    myCaughtRecord,
    currentPlayerId,
    onMarkCaught,
  ]);

  // Baliza de Extracción (forma activa para que los fugitivos ganen antes de que acabe el tiempo)
  const isBeaconUnlocked = Boolean(
    extractionBeacon &&
      isHuntPhase &&
      huntElapsedSec >= extractionBeacon.unlockAtSec
  );
  const beaconUnlockRemainingSec = extractionBeacon
    ? Math.max(0, extractionBeacon.unlockAtSec - huntElapsedSec)
    : 0;
  const beaconDistanceMeters = useMemo(() => {
    if (!extractionBeacon || !myPos) return null;
    return distanceMeters(
      myPos.lat,
      myPos.lng,
      extractionBeacon.lat,
      extractionBeacon.lng
    );
  }, [extractionBeacon, myPos]);

  useEffect(() => {
    if (isBeaconUnlocked && !beaconUnlockNotifiedRef.current && !matchWinner) {
      beaconUnlockNotifiedRef.current = true;
      playBeaconUnlockAlert();
      if (document.visibilityState === 'hidden') {
        void sendBackgroundNotification(
          '🚩 ¡Baliza de Extracción activa!',
          myRole === 'hider'
            ? `Llega a la Baliza en el mapa y mantente ${beaconHoldSec} s para ganar.`
            : 'Los fugitivos ya pueden extraer en la Baliza. ¡Vigílala!',
          'baliza-beacon-unlock'
        );
      }
    }
  }, [isBeaconUnlocked, matchWinner, myRole, beaconHoldSec]);

  const isCapturingBeacon = Boolean(
    !matchWinner &&
      !myCaughtRecord &&
      myRole === 'hider' &&
      isBeaconUnlocked &&
      extractionBeacon &&
      beaconDistanceMeters !== null &&
      beaconDistanceMeters <= extractionBeacon.radiusM + GPS_STORM_TOLERANCE_M
  );

  // Avisos breves por voz para jugar sin mirar la pantalla
  const voiceAlertsEnabledRef = useRef(appPrefs.voiceAlertsEnabled);
  voiceAlertsEnabledRef.current = appPrefs.voiceAlertsEnabled;
  const voiceActiveSpeechRef = useRef(false);
  voiceActiveSpeechRef.current = Boolean(
    voiceSnapshot.localSpeaking || voiceSnapshot.pttActive || voiceSnapshot.activeSpeech
  );
  const lastVoiceAlertAtRef = useRef(0);
  const lastNearbyVoiceAlertAtRef = useRef(0);
  const prevVoiceHuntPhaseRef = useRef(false);
  const prevVoiceZoneStageRef = useRef<string | null>(null);
  const prevVoiceInStormRef = useRef(false);
  const prevVoiceBeaconRef = useRef(false);

  const speakMatchVoiceAlert = (text: string, minCooldownMs = 4500) => {
    if (!voiceAlertsEnabledRef.current || voiceActiveSpeechRef.current) return;
    const now = Date.now();
    if (now - lastVoiceAlertAtRef.current < minCooldownMs) return;
    lastVoiceAlertAtRef.current = now;
    speakPocketCue(text);
  };

  useEffect(() => {
    if (!hasMatchStarted || matchWinner || myCaughtRecord) {
      prevVoiceHuntPhaseRef.current = false;
      prevVoiceZoneStageRef.current = null;
      prevVoiceInStormRef.current = false;
      prevVoiceBeaconRef.current = false;
      return;
    }

    if (isHuntPhase && !prevVoiceHuntPhaseRef.current) {
      prevVoiceHuntPhaseRef.current = true;
      speakMatchVoiceAlert(
        myRole === 'seeker'
          ? 'Empieza la caza, sal a buscar'
          : 'Los buscadores acaban de salir',
        2500
      );
    }

    if (isHuntPhase) {
      if (snapshot.stage === 'shrinking' && prevVoiceZoneStageRef.current !== 'shrinking') {
        speakMatchVoiceAlert('La zona se está cerrando', 5000);
      }
      prevVoiceZoneStageRef.current = snapshot.stage;

      if (isInStorm && !prevVoiceInStormRef.current) {
        speakMatchVoiceAlert('Cuidado, estás fuera de zona', 3500);
      }
      prevVoiceInStormRef.current = isInStorm;

      if (isBeaconUnlocked && !prevVoiceBeaconRef.current) {
        speakMatchVoiceAlert(
          myRole === 'hider'
            ? 'Baliza de extracción activa'
            : 'Baliza activa, vigílala',
          3500
        );
      }
      prevVoiceBeaconRef.current = isBeaconUnlocked;
    }
  }, [
    hasMatchStarted,
    matchWinner,
    myCaughtRecord,
    isHuntPhase,
    myRole,
    snapshot.stage,
    isInStorm,
    isBeaconUnlocked,
  ]);

  useEffect(() => {
    if (
      !appPrefs.voiceAlertsEnabled ||
      !isHuntPhase ||
      matchWinner ||
      myCaughtRecord ||
      isSpectator ||
      !myPos
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastNearbyVoiceAlertAtRef.current < 22000) return;

    let minOpponentDist = Infinity;
    players.forEach((p) => {
      if (p.id === currentPlayerId || caughtMap[p.id]) return;
      const otherRole = match?.roles?.[p.id] ?? 'hider';
      if (otherRole === myRole) return;
      const loc = otherLocations[p.id];
      if (!loc || now - loc.updatedAt > 20000) return;
      if (myRole === 'seeker' && otherRole === 'hider') {
        const cloakStr = match?.activeCloaks?.[p.id];
        const cloakUntil = cloakStr ? new Date(cloakStr).getTime() : 0;
        const isCloaked = cloakUntil > syncedNowMs;
        const isStealth = stealthStillEnabled && Boolean(loc.isStill);
        const isExposed =
          Boolean(loc.stormExposed) ||
          Boolean(loc.campExposed) ||
          Boolean(loc.rlglExposed) ||
          (locationGuardEnabled &&
            (peerLocationStatuses[p.id] === 'disabled' ||
              Boolean(loc.locationDisabled)));
        if ((isCloaked || isStealth) && !isExposed) return;
      }
      const d = distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng);
      if (d < minOpponentDist) minOpponentDist = d;
    });

    if (minOpponentDist <= 25) {
      lastNearbyVoiceAlertAtRef.current = now;
      speakMatchVoiceAlert(
        myRole === 'seeker'
          ? `Fugitivo muy cerca, a ${Math.max(2, Math.round(minOpponentDist))} metros`
          : 'Buscador muy cerca',
        3000
      );
    }
  }, [
    appPrefs.voiceAlertsEnabled,
    isHuntPhase,
    matchWinner,
    myCaughtRecord,
    isSpectator,
    myPos,
    players,
    currentPlayerId,
    caughtMap,
    match?.roles,
    match?.activeCloaks,
    syncedNowMs,
    stealthStillEnabled,
    locationGuardEnabled,
    peerLocationStatuses,
    myRole,
    otherLocations,
  ]);

  useEffect(() => {
    if (isCapturingBeacon) {
      setBeaconHoldStartMs((prev) => prev ?? Date.now());
    } else {
      setBeaconHoldStartMs(null);
    }
  }, [isCapturingBeacon]);

  const beaconHoldElapsedSec =
    isCapturingBeacon && beaconHoldStartMs !== null
      ? Math.max(0, (nowMs - beaconHoldStartMs) / 1000)
      : 0;
  const beaconHoldRemainingSec = Math.max(
    0,
    beaconHoldSec - beaconHoldElapsedSec
  );

  useEffect(() => {
    if (!isCapturingBeacon || matchWinner) {
      prevBeaconCapturingRef.current = false;
      lastBeaconTickSecRef.current = -1;
      return;
    }
    if (!prevBeaconCapturingRef.current) {
      prevBeaconCapturingRef.current = true;
      lastBeaconTickSecRef.current = 0;
      playBeaconCaptureStartSound();
      return;
    }
    const wholeSec = Math.floor(beaconHoldElapsedSec);
    if (wholeSec >= 1 && wholeSec !== lastBeaconTickSecRef.current && beaconHoldRemainingSec > 0) {
      lastBeaconTickSecRef.current = wholeSec;
      playBeaconProgressTick(beaconHoldElapsedSec / Math.max(1, beaconHoldSec));
    }
  }, [
    isCapturingBeacon,
    matchWinner,
    beaconHoldElapsedSec,
    beaconHoldRemainingSec,
    beaconHoldSec,
  ]);

  useEffect(() => {
    if (
      isCapturingBeacon &&
      beaconHoldRemainingSec <= 0 &&
      !matchWinner &&
      !winnerSentRef.current
    ) {
      winnerSentRef.current = true;
      void onDeclareWinner('hiders', 'beacon_extracted', currentPlayerId);
    }
  }, [
    isCapturingBeacon,
    beaconHoldRemainingSec,
    matchWinner,
    currentPlayerId,
    onDeclareWinner,
  ]);

  // Monitorización de batería y apagado / cierre de pantalla del teléfono
  useEffect(() => {
    let cancelled = false;
    type BatteryManagerLike = {
      level: number;
      charging: boolean;
      addEventListener?: (ev: string, fn: () => void) => void;
      removeEventListener?: (ev: string, fn: () => void) => void;
    };
    const nav = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    let batRef: BatteryManagerLike | null = null;
    const syncBattery = () => {
      if (cancelled || !batRef) return;
      setMyBatteryState({
        level: Math.round(batRef.level * 100),
        charging: Boolean(batRef.charging),
      });
    };
    if (typeof nav.getBattery === 'function') {
      void nav
        .getBattery()
        .then((bat) => {
          if (cancelled) return;
          batRef = bat;
          syncBattery();
          bat.addEventListener?.('levelchange', syncBattery);
          bat.addEventListener?.('chargingchange', syncBattery);
        })
        .catch(() => {});
    }

    const handlePageHide = () => {
      const pos = myPosRef.current;
      if (!pos) return;
      sendLocationRef.current?.({
        playerId: currentPlayerId,
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy,
        inStorm: false,
        stormExposed: false,
        updatedAt: Date.now(),
        phoneOff: true,
        batteryLevel: myBatteryState?.level,
        batteryCharging: myBatteryState?.charging,
      });
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      cancelled = true;
      batRef?.removeEventListener?.('levelchange', syncBattery);
      batRef?.removeEventListener?.('chargingchange', syncBattery);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [currentPlayerId]);

  // Seguimiento de movimiento propio (Paso Sigiloso, Anti-camper y Rastro propio)
  useEffect(() => {
    if (!myPos) return;
    const now = Date.now();
    if (
      !lastMoveStepRef.current ||
      distanceMeters(lastMoveStepRef.current.lat, lastMoveStepRef.current.lng, myPos.lat, myPos.lng) >= 3
    ) {
      lastMoveStepRef.current = { lat: myPos.lat, lng: myPos.lng, atMs: now };
    }

    const samples = [
      ...speedSamplesRef.current.filter((s) => now - s.atMs <= 5000),
      { lat: myPos.lat, lng: myPos.lng, atMs: now },
    ].slice(-12);
    speedSamplesRef.current = samples;

    let measuredSpeed = 0;
    if (samples.length >= 2) {
      const first = samples[0];
      const dtSec = (now - first.atMs) / 1000;
      if (dtSec >= 0.75) {
        const distM = distanceMeters(first.lat, first.lng, myPos.lat, myPos.lng);
        measuredSpeed = distM / dtSec;
      }
    }
    setMySpeedMps((prev) => Number((prev * 0.35 + measuredSpeed * 0.65).toFixed(2)));

    if (measuredSpeed > 2.6) {
      slowStealthSinceRef.current = null;
      if (myCrouchMode) setMyCrouchMode(false);
    } else if (measuredSpeed <= (myCrouchMode ? 2.3 : 1.85)) {
      if (slowStealthSinceRef.current === null) {
        slowStealthSinceRef.current = now;
      }
    }

    if (
      !motionAnchorRef.current ||
      distanceMeters(motionAnchorRef.current.lat, motionAnchorRef.current.lng, myPos.lat, myPos.lng) >= antiCampRadiusM
    ) {
      motionAnchorRef.current = { lat: myPos.lat, lng: myPos.lng, sinceMs: now };
    }

    if (canRecordRecapRef.current && !myCaughtRecord) {
      const tSec = (Date.now() + clockOffsetRef.current - recapAnchorMsRef.current) / 1000;
      const hidden = computeIsPlayerHidden(currentPlayerId, myPos.lat, myPos.lng);
      recordRecapPoint(currentPlayerId, myPos.lat, myPos.lng, tSec, hidden);
    }

    const stealthActiveNow =
      stealthStillEnabled &&
      myRole === 'hider' &&
      measuredSpeed <= 2.6 &&
      slowStealthSinceRef.current !== null &&
      now - slowStealthSinceRef.current >= stealthStillDelaySec * 1000;

    if (trailEnabled && !myCaughtRecord && isHuntPhase && !stealthActiveNow) {
      const list = trailHistoryRef.current[currentPlayerId] || [];
      const last = list[list.length - 1];
      if (!last || distanceMeters(last.lat, last.lng, myPos.lat, myPos.lng) >= 4) {
        const cutoff = now - trailDurationSec * 1000;
        trailHistoryRef.current[currentPlayerId] = [
          ...list.filter((pt) => pt.at >= cutoff),
          { lat: myPos.lat, lng: myPos.lng, at: now },
        ].slice(-90);
        setTrailVersion((v) => v + 1);
      }
    }
  }, [
    myPos,
    currentPlayerId,
    trailEnabled,
    trailDurationSec,
    stealthStillEnabled,
    stealthStillDelaySec,
    antiCampRadiusM,
    myRole,
    myCaughtRecord,
    isHuntPhase,
    myCrouchMode,
  ]);

  // Resetear velocidad a 0 si pasan >4.5s sin movimiento
  useEffect(() => {
    if (!myPos) return;
    const lastSample = speedSamplesRef.current[speedSamplesRef.current.length - 1];
    if (lastSample && nowMs - lastSample.atMs > 4500 && mySpeedMps > 0) {
      setMySpeedMps(0);
      if (slowStealthSinceRef.current === null) {
        slowStealthSinceRef.current = nowMs;
      }
    }
  }, [nowMs, myPos, mySpeedMps]);

  const isMyStealthStill = Boolean(
    stealthStillEnabled &&
      myRole === 'hider' &&
      isHuntPhase &&
      !myCaughtRecord &&
      mySpeedMps <= (myCrouchMode ? 2.3 : 1.85) &&
      slowStealthSinceRef.current !== null &&
      nowMs - slowStealthSinceRef.current >= stealthStillDelaySec * 1000
  );

  // Modo Luz Verde, Luz Roja (solo afecta a los que se esconden; buscadores pueden moverse)
  const rlglEval = useMemo(() => {
    if (!redLightGreenLightEnabled || !isHuntPhase || matchWinner) {
      return null;
    }
    return evaluateRedLightGreenLight({
      huntElapsedSec,
      startedAtMs: huntStartMs,
      greenSec: rlglGreenSec,
      redSec: rlglRedSec,
    });
  }, [
    redLightGreenLightEnabled,
    isHuntPhase,
    matchWinner,
    huntElapsedSec,
    huntStartMs,
    rlglGreenSec,
    rlglRedSec,
  ]);

  const rlglPhase: RedLightPhase = rlglEval?.phase ?? 'green';
  rlglPhaseRef.current = rlglPhase;

  // Si Luz Roja está activa, congelar el temporizador anti-camper para no castigar al fugitivo por quedarse quieto
  useEffect(() => {
    const shouldFreezeAntiCamp = Boolean(
      antiCampEnabled &&
        redLightGreenLightEnabled &&
        isHuntPhase &&
        !matchWinner &&
        !myCaughtRecord &&
        myRole === 'hider' &&
        rlglPhase === 'red' &&
        motionAnchorRef.current
    );
    if (!shouldFreezeAntiCamp) {
      lastRlglFreezeTickMsRef.current = null;
      return;
    }
    if (lastRlglFreezeTickMsRef.current !== null && motionAnchorRef.current) {
      const creditMs = Math.min(
        1000,
        Math.max(0, nowMs - lastRlglFreezeTickMsRef.current)
      );
      motionAnchorRef.current.sinceMs += creditMs;
    }
    lastRlglFreezeTickMsRef.current = nowMs;
  }, [
    nowMs,
    antiCampEnabled,
    redLightGreenLightEnabled,
    isHuntPhase,
    matchWinner,
    myCaughtRecord,
    myRole,
    rlglPhase,
  ]);

  const antiCampElapsedSec =
    antiCampEnabled &&
    (antiCampEliminate || myRole === 'hider') &&
    isHuntPhase &&
    !myCaughtRecord &&
    !matchWinner &&
    motionAnchorRef.current !== null
      ? Math.max(0, (nowMs - motionAnchorRef.current.sinceMs) / 1000)
      : 0;
  const antiCampWarningLeadSec = Math.min(
    15,
    Math.max(4, Math.floor(antiCampLimitSec / 2))
  );
  const isMyCampExposed = antiCampEnabled && antiCampElapsedSec >= antiCampLimitSec;
  const antiCampWarningSec =
    antiCampEnabled &&
    antiCampElapsedSec >= antiCampLimitSec - antiCampWarningLeadSec &&
    antiCampElapsedSec < antiCampLimitSec
      ? Math.ceil(antiCampLimitSec - antiCampElapsedSec)
      : null;

  useEffect(() => {
    if (antiCampWarningSec !== null || isMyCampExposed) {
      hadAntiCampWarningRef.current = true;
    }
    const isWarningNow = antiCampWarningSec !== null && !matchWinner && isHuntPhase && !myCaughtRecord;
    if (isWarningNow && !prevAntiCampWarnRef.current) {
      playAntiCampWarningSound();
    }
    prevAntiCampWarnRef.current = isWarningNow;

    const isExposedNow = Boolean(isMyCampExposed && !matchWinner && isHuntPhase && !myCaughtRecord);
    if (isExposedNow && !prevAntiCampExposedRef.current) {
      playAntiCampExposedAlarm();
    }
    prevAntiCampExposedRef.current = isExposedNow;
  }, [antiCampWarningSec, isMyCampExposed, matchWinner, isHuntPhase, myCaughtRecord]);

  useEffect(() => {
    if (!isMyCampExposed) {
      campEliminationSentRef.current = false;
      return;
    }
    if (
      antiCampEnabled &&
      antiCampEliminate &&
      isHuntPhase &&
      !matchWinner &&
      !myCaughtRecord &&
      !campEliminationSentRef.current
    ) {
      campEliminationSentRef.current = true;
      void onMarkCaught(currentPlayerId, 'camp');
    }
  }, [
    isMyCampExposed,
    antiCampEnabled,
    antiCampEliminate,
    isHuntPhase,
    matchWinner,
    myCaughtRecord,
    currentPlayerId,
    onMarkCaught,
  ]);

  useEffect(() => {
    if (!redLightGreenLightEnabled || !isHuntPhase || matchWinner || !rlglEval) {
      prevRlglPhaseRef.current = null;
      return;
    }
    if (
      prevRlglPhaseRef.current !== null &&
      prevRlglPhaseRef.current !== rlglEval.phase
    ) {
      playRedLightSignal(rlglEval.phase);
      if (rlglEval.phase === 'red' && myRole === 'hider' && !isSpectator) {
        triggerHaptic([45, 30, 45]);
      }
    }
    prevRlglPhaseRef.current = rlglEval.phase;
  }, [
    redLightGreenLightEnabled,
    isHuntPhase,
    matchWinner,
    rlglEval,
    myRole,
    isSpectator,
  ]);

  useEffect(() => {
    if (
      !redLightGreenLightEnabled ||
      !isHuntPhase ||
      matchWinner ||
      myRole !== 'hider' ||
      myCaughtRecord ||
      !rlglEval ||
      rlglEval.phase !== 'red'
    ) {
      rlglRedAnchorRef.current = null;
      rlglEliminationSentRef.current = false;
      if (rlglEval?.phase === 'green' && rlglViolatedCycle !== -1) {
        rlglViolatedCycleRef.current = -1;
        setRlglViolatedCycle(-1);
      }
      return;
    }
    if (!myPos) return;

    const anchor = rlglRedAnchorRef.current;
    if (!anchor || anchor.cycleIndex !== rlglEval.cycleIndex) {
      rlglRedAnchorRef.current = {
        cycleIndex: rlglEval.cycleIndex,
        lat: myPos.lat,
        lng: myPos.lng,
        startedAtMs: nowMs,
        settleReady: false,
      };
      return;
    }

    if (!anchor.settleReady) {
      // Pequeña ventana de asentamiento (1.2s) al cambiar a rojo para evitar falsos positivos por inercia GPS
      if (nowMs - anchor.startedAtMs >= 1200) {
        rlglRedAnchorRef.current = {
          ...anchor,
          lat: myPos.lat,
          lng: myPos.lng,
          settleReady: true,
        };
      }
      return;
    }

    const movedM = distanceMeters(anchor.lat, anchor.lng, myPos.lat, myPos.lng);
    const moveThresholdM = joystickActive ? 2.5 : 6.0;
    const speedViolation =
      !joystickActive &&
      mySpeedMps >= 1.8 &&
      nowMs - anchor.startedAtMs >= 1600;

    if (
      (movedM >= moveThresholdM || speedViolation) &&
      rlglViolatedCycleRef.current !== rlglEval.cycleIndex
    ) {
      rlglViolatedCycleRef.current = rlglEval.cycleIndex;
      setRlglViolatedCycle(rlglEval.cycleIndex);
      if (rlglEliminate) {
        if (!rlglEliminationSentRef.current) {
          rlglEliminationSentRef.current = true;
          void onMarkCaught(currentPlayerId, 'red_light');
        }
      } else {
        playAntiCampExposedAlarm();
        setAbilityToast('🔴 ¡Te moviste en Luz Roja! Posición revelada');
      }
    }
  }, [
    redLightGreenLightEnabled,
    isHuntPhase,
    matchWinner,
    myRole,
    myCaughtRecord,
    rlglEval,
    myPos,
    mySpeedMps,
    joystickActive,
    nowMs,
    rlglEliminate,
    rlglViolatedCycle,
    currentPlayerId,
    onMarkCaught,
  ]);

  const isMyRlglExposed = Boolean(
    redLightGreenLightEnabled &&
      !rlglEliminate &&
      isHuntPhase &&
      !matchWinner &&
      myRole === 'hider' &&
      !myCaughtRecord &&
      rlglEval?.phase === 'red' &&
      rlglViolatedCycle === rlglEval.cycleIndex
  );
  isMyRlglExposedRef.current = isMyRlglExposed;

  // Telemetría ligera para logros tryhard (tormenta, zona final, brújula, buscador más cercano)
  useEffect(() => {
    const now = Date.now();
    const dtMs = Math.min(1000, Math.max(0, now - lastTelemetryTickMsRef.current));
    lastTelemetryTickMsRef.current = now;

    if (matchWinner) return;

    if (isHuntPhase && !myCaughtRecord) {
      if (isInStorm) {
        stormOutsideTotalMsRef.current += dtMs;
      }
      pocketTotalMsRef.current += dtMs;
      if (pocketCompassOn) {
        pocketActiveMsRef.current += dtMs;
      }
      if (activeZones.length > 0 && snapshot.phaseIndex >= activeZones.length - 1) {
        reachedFinalZoneRef.current = true;
      }
    }

    let nearestSeekerDistM: number | null = null;
    if (myPos && myRole === 'hider') {
      let best = Infinity;
      players.forEach((p) => {
        if ((match?.roles?.[p.id] ?? 'hider') !== 'seeker' || caughtMap[p.id]) return;
        const loc = otherLocations[p.id];
        if (!loc || now - loc.updatedAt > 45000) return;
        const d = distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng);
        if (d < best) best = d;
      });
      if (Number.isFinite(best)) {
        nearestSeekerDistM = Math.round(best);
      }
    }
    endSnapshotTelemetryRef.current = {
      nearestSeekerDistM,
      timeRemainingSec: Math.round(roundRemainingSec),
    };
  }, [
    nowMs,
    matchWinner,
    isHuntPhase,
    myCaughtRecord,
    isInStorm,
    pocketCompassOn,
    activeZones.length,
    snapshot.phaseIndex,
    myPos,
    myRole,
    players,
    match?.roles,
    caughtMap,
    otherLocations,
    roundRemainingSec,
  ]);

  useEffect(() => {
    if (!myPos || myCaughtRecord) return;
    const emit = () => {
      sendLocationRef.current?.({
        playerId: currentPlayerId,
        lat: myPos.lat,
        lng: myPos.lng,
        accuracy: myPos.accuracy,
        inStorm: isInStorm,
        stormExposed: isStormExposed,
        updatedAt: Date.now(),
        locationStatus: joystickActive ? 'active' : myLocationStatus,
        locationDisabled: joystickActive ? false : isMyLocationTampered,
        isStill: isMyStealthStill,
        campExposed: isMyCampExposed,
        rlglExposed: isMyRlglExposed,
        speedMps: mySpeedMps,
        crouching: myCrouchMode,
        batteryLevel: myBatteryState?.level,
        batteryCharging: myBatteryState?.charging,
        phoneOff: false,
      });
    };

    if (joystickActive) {
      const now = Date.now();
      if (now - lastSimBroadcastMsRef.current >= 450) {
        lastSimBroadcastMsRef.current = now;
        emit();
      }
    } else {
      emit();
    }

    const timer = window.setInterval(emit, 2500);
    return () => window.clearInterval(timer);
  }, [
    myPos,
    currentPlayerId,
    isInStorm,
    isStormExposed,
    myCaughtRecord,
    myLocationStatus,
    isMyLocationTampered,
    isMyStealthStill,
    isMyCampExposed,
    isMyRlglExposed,
    joystickActive,
    mySpeedMps,
    myCrouchMode,
    myBatteryState?.level,
    myBatteryState?.charging,
  ]);

  // Foto con el cazador: inicio automático (tras hunterPhotoDelaySec de cacería) + temporizador + eliminación al vencer
  useEffect(() => {
    if (
      isHost &&
      hunterPhotoEnabled &&
      isHuntPhase &&
      !matchWinner &&
      !photoChallenge &&
      !photoAutoStartedRef.current &&
      huntElapsedSec >= hunterPhotoDelaySec
    ) {
      photoAutoStartedRef.current = true;
      void onStartPhotoChallenge(hunterPhotoWindowSec);
    }
  }, [
    isHost,
    hunterPhotoEnabled,
    isHuntPhase,
    matchWinner,
    photoChallenge,
    huntElapsedSec,
    hunterPhotoDelaySec,
    hunterPhotoWindowSec,
    onStartPhotoChallenge,
  ]);

  const photoChallengeExpiresMs = photoChallenge
    ? new Date(photoChallenge.expiresAt).getTime()
    : 0;
  const photoReviewExpiresMs = photoChallenge
    ? new Date(
        photoChallenge.reviewExpiresAt ||
          new Date(photoChallengeExpiresMs + 15000).toISOString()
      ).getTime()
    : 0;
  const photoChallengeRemainingSec =
    photoChallenge && !Number.isNaN(photoChallengeExpiresMs)
      ? Math.max(0, (photoChallengeExpiresMs - syncedNowMs) / 1000)
      : 0;
  const photoReviewRemainingSec =
    photoChallenge && !Number.isNaN(photoReviewExpiresMs)
      ? Math.max(0, (photoReviewExpiresMs - syncedNowMs) / 1000)
      : 0;
  const isPhotoChallengeActive = Boolean(
    photoChallenge && !matchWinner && photoChallengeRemainingSec > 0
  );
  const isPhotoReviewPhase = Boolean(
    photoChallenge &&
      !matchWinner &&
      photoChallengeRemainingSec <= 0 &&
      photoReviewRemainingSec > 0
  );
  const isPhotoWindowOrReview = isPhotoChallengeActive || isPhotoReviewPhase;
  const myPhotoStatus = photoChallenge
    ? photoChallenge.completedBy?.[currentPlayerId]?.status ?? null
    : null;

  const photoSubmittedOrAcceptedCount = useMemo(() => {
    if (!photoChallenge) return 0;
    return players.filter((p) => {
      if ((match?.roles?.[p.id] ?? 'hider') !== 'hider' || caughtMap[p.id]) {
        return false;
      }
      const st = photoChallenge.completedBy?.[p.id]?.status;
      return (
        st === 'submitted' ||
        st === 'accepted' ||
        Boolean(photoChallenge.proofs?.[p.id]?.dataUrl) ||
        Boolean(photoProofs[`${photoChallenge.id}:${p.id}`]?.dataUrl)
      );
    }).length;
  }, [photoChallenge, players, match?.roles, caughtMap, photoProofs]);

  useEffect(() => {
    if (!photoChallenge) return;
    if (lastPhotoChallengeIdRef.current !== photoChallenge.id) {
      lastPhotoChallengeIdRef.current = photoChallenge.id;
      photoTimeoutSentRef.current = null;
      prevPhotoSubmittedCountRef.current = 0;
      playPhotoChallengeAlert(myRole === 'seeker');
      if (document.visibilityState === 'hidden') {
        void sendBackgroundNotification(
          myRole === 'seeker'
            ? '📸 ¡Reto Foto! Prepárate'
            : '📸 ¡Reto: Foto con el cazador!',
          myRole === 'hider'
            ? `Tienes ${photoChallenge.windowSec} s para hacerte una foto con un buscador.`
            : `Los fugitivos deben enviarte su foto en ${photoChallenge.windowSec} s (+${photoChallenge.reviewExtraSec ?? 15}s revisión).`,
          'baliza-photo-challenge'
        );
      }
    }
  }, [photoChallenge, myRole]);

  useEffect(() => {
    if (!photoChallenge || matchWinner) return;
    if (
      myRole === 'seeker' &&
      photoSubmittedOrAcceptedCount > prevPhotoSubmittedCountRef.current
    ) {
      playPhotoSubmittedAlert();
    }
    prevPhotoSubmittedCountRef.current = photoSubmittedOrAcceptedCount;
  }, [photoChallenge, matchWinner, myRole, photoSubmittedOrAcceptedCount]);

  useEffect(() => {
    if (isPhotoReviewPhase && !prevPhotoReviewRef.current && !matchWinner) {
      playPhotoReviewPhaseBeep();
    }
    prevPhotoReviewRef.current = isPhotoReviewPhase;
  }, [isPhotoReviewPhase, matchWinner]);

  useEffect(() => {
    if (!photoChallenge || matchWinner || myRole !== 'hider') {
      prevMyPhotoStatusRef.current = myPhotoStatus;
      return;
    }
    if (
      myPhotoStatus !== prevMyPhotoStatusRef.current &&
      (myPhotoStatus === 'accepted' || myPhotoStatus === 'rejected')
    ) {
      playPhotoVerdictSound(myPhotoStatus === 'accepted');
    }
    prevMyPhotoStatusRef.current = myPhotoStatus;
  }, [photoChallenge, matchWinner, myRole, myPhotoStatus]);

  useEffect(() => {
    if (
      !photoChallenge ||
      matchWinner ||
      !isHuntPhase ||
      photoChallengeRemainingSec > 0 ||
      photoReviewRemainingSec > 0 ||
      photoTimeoutSentRef.current === photoChallenge.id
    ) {
      return;
    }

    const activeMissingHiders = players
      .filter((p) => {
        const role = match?.roles?.[p.id] ?? 'hider';
        if (role !== 'hider' || caughtMap[p.id]) return false;
        const st = photoChallenge.completedBy?.[p.id]?.status;
        // Solo se elimina si no envió foto o si el cazador la rechazó explícitamente
        return st !== 'accepted' && st !== 'submitted';
      })
      .map((p) => p.id);

    if (activeMissingHiders.length === 0) {
      photoTimeoutSentRef.current = photoChallenge.id;
      return;
    }

    if (isHost) {
      photoTimeoutSentRef.current = photoChallenge.id;
      void onEliminatePhotoTimeouts(activeMissingHiders);
    } else if (
      myRole === 'hider' &&
      !myCaughtRecord &&
      activeMissingHiders.includes(currentPlayerId)
    ) {
      photoTimeoutSentRef.current = photoChallenge.id;
      void onMarkCaught(currentPlayerId, 'photo');
    }
  }, [
    photoChallenge,
    matchWinner,
    isHuntPhase,
    photoChallengeRemainingSec,
    photoReviewRemainingSec,
    players,
    match?.roles,
    caughtMap,
    isHost,
    myRole,
    myCaughtRecord,
    currentPlayerId,
    onEliminatePhotoTimeouts,
    onMarkCaught,
  ]);

  // Modo Radar: pulso periódico desde los buscadores que detecta escondidos
  useEffect(() => {
    isPhaseActiveForEffectsRef.current = hasMatchStarted && !isRoulettePhase && !matchWinner;
    if (!radarEnabled || !isHuntPhase || matchWinner) return;

    const currentCycle = Math.floor(huntElapsedSec / radarIntervalSec);
    if (currentCycle <= lastRadarCycleRef.current) return;
    lastRadarCycleRef.current = currentCycle;

    // Obtener orígenes (buscadores activos)
    const seekerOrigins: Array<{ lat: number; lng: number }> = [];
    const now = Date.now();
    players.forEach((p) => {
      const role = match?.roles?.[p.id] ?? 'hider';
      if (role !== 'seeker') return;
      if (p.id === currentPlayerId && myPos) {
        seekerOrigins.push({ lat: myPos.lat, lng: myPos.lng });
      } else {
        const loc = otherLocations[p.id];
        if (loc && now - loc.updatedAt <= 35000) {
          seekerOrigins.push({ lat: loc.lat, lng: loc.lng });
        }
      }
    });

    if (seekerOrigins.length === 0) return;

    radarSweepOriginsRef.current = seekerOrigins;
    radarSweepStartMsRef.current = now;

    // Detectar escondidos dentro del alcance del radar (salvo si Sigilo inmóvil o Silencio de Radar están activos)
    const detected: Array<{
      playerId: string;
      name: string;
      lat: number;
      lng: number;
      atMs: number;
    }> = [];
    const activeCloaks = match?.activeCloaks || {};
    const activeDecoys = (match?.activeDecoys || []).filter(
      (d) => new Date(d.expiresAt).getTime() > syncedNowMs
    );
    players.forEach((p) => {
      const role = match?.roles?.[p.id] ?? 'hider';
      if (role !== 'hider' || caughtMap[p.id]) return;
      const cloakUntil = activeCloaks[p.id] ? new Date(activeCloaks[p.id]).getTime() : 0;
      if (cloakUntil > syncedNowMs) return;
      const loc =
        p.id === currentPlayerId && myPos
          ? { lat: myPos.lat, lng: myPos.lng, updatedAt: now, isStill: isMyStealthStill }
          : otherLocations[p.id];
      if (!loc || now - loc.updatedAt > 35000) return;
      if (stealthStillEnabled && loc.isStill) return;

      const inRange = seekerOrigins.some(
        (origin) =>
          distanceMeters(origin.lat, origin.lng, loc.lat, loc.lng) <= radarRangeM
      );
      if (inRange) {
        detected.push({
          playerId: p.id,
          name: p.name,
          lat: loc.lat,
          lng: loc.lng,
          atMs: now,
        });
      }
    });

    activeDecoys.forEach((decoy) => {
      const inRange = seekerOrigins.some(
        (origin) =>
          distanceMeters(origin.lat, origin.lng, decoy.lat, decoy.lng) <= radarRangeM
      );
      if (inRange) {
        detected.push({
          playerId: decoy.id,
          name: decoy.label,
          lat: decoy.lat,
          lng: decoy.lng,
          atMs: now,
        });
      }
    });

    if (myRole === 'seeker' || isSpectator) {
      setRadarBlips(detected);
    }
    playRadarSweepPing(myRole === 'seeker' || isSpectator ? detected.length : 0);

    const clearTimer = window.setTimeout(() => {
      setRadarBlips((prev) => prev.filter((b) => Date.now() - b.atMs < 4600));
    }, 4700);
    return () => window.clearTimeout(clearTimer);
  }, [
    radarEnabled,
    isHuntPhase,
    hasMatchStarted,
    isRoulettePhase,
    matchWinner,
    huntElapsedSec,
    radarIntervalSec,
    radarRangeM,
    players,
    match?.roles,
    match?.activeCloaks,
    match?.activeDecoys,
    syncedNowMs,
    currentPlayerId,
    myPos,
    otherLocations,
    caughtMap,
    myRole,
    isSpectator,
    stealthStillEnabled,
    isMyStealthStill,
  ]);

  // Termómetro Frío / Caliente interactivo con calor 0-100%, tendencia y pulso térmico
  const hotColdInfo = useMemo(() => {
    if (!hotColdEnabled || !isHuntPhase || matchWinner || isSpectator || !myPos) return null;
    const now = Date.now();
    let minDist = Infinity;
    players.forEach((p) => {
      if (p.id === currentPlayerId || caughtMap[p.id]) return;
      const otherRole = match?.roles?.[p.id] ?? 'hider';
      if (otherRole === myRole) return;
      const loc = otherLocations[p.id];
      if (!loc || now - loc.updatedAt > 35000) return;
      const d = distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng);
      if (d < minDist) minDist = d;
    });
    if (!Number.isFinite(minDist)) return null;

    const maxRangeM = Math.max(hotColdNearM * 7, 140);
    const heatPercent = Math.round(
      Math.max(
        0,
        Math.min(
          100,
          (1 - Math.max(0, minDist - hotColdNearM * 0.5) / maxRangeM) * 100
        )
      )
    );

    if (minDist <= hotColdNearM * 0.75) {
      return {
        label: '🔥 ¡QUEMANDO!',
        tone: 'burn' as const,
        dist: minDist,
        heatPercent: Math.max(90, heatPercent),
      };
    }
    if (minDist <= hotColdNearM * 1.8) {
      return {
        label: '🌶️ ¡Muy caliente!',
        tone: 'hot' as const,
        dist: minDist,
        heatPercent,
      };
    }
    if (minDist <= hotColdNearM * 3.5) {
      return {
        label: '☀️ Caliente',
        tone: 'warm' as const,
        dist: minDist,
        heatPercent,
      };
    }
    if (minDist <= hotColdNearM * 6) {
      return {
        label: '💨 Templado',
        tone: 'mild' as const,
        dist: minDist,
        heatPercent,
      };
    }
    return {
      label: '❄️ Helado',
      tone: 'cold' as const,
      dist: minDist,
      heatPercent,
    };
  }, [
    hotColdEnabled,
    hotColdNearM,
    isHuntPhase,
    matchWinner,
    isSpectator,
    myPos,
    players,
    currentPlayerId,
    caughtMap,
    match?.roles,
    myRole,
    otherLocations,
  ]);

  useEffect(() => {
    if (!hotColdInfo) {
      prevHotColdDistRef.current = null;
      return;
    }
    const prev = prevHotColdDistRef.current;
    if (prev !== null) {
      const delta = hotColdInfo.dist - prev;
      if (delta <= -2.5) setHotColdTrend('approaching');
      else if (delta >= 2.5) setHotColdTrend('receding');
      else setHotColdTrend('steady');
    }
    prevHotColdDistRef.current = hotColdInfo.dist;

    if (!thermalSoundOn) return;
    const intervalMs =
      hotColdInfo.heatPercent >= 82
        ? 550
        : hotColdInfo.heatPercent >= 55
        ? 1050
        : hotColdInfo.heatPercent >= 30
        ? 1900
        : 3200;
    const now = Date.now();
    if (now - lastThermalTickAtRef.current >= intervalMs) {
      lastThermalTickAtRef.current = now;
      playThermalTick(hotColdInfo.heatPercent / 100);
    }
  }, [hotColdInfo, nowMs, thermalSoundOn]);

  // Pistas periódicas del modo Juego clásico: revelan ubicación actual en mapa de fugitivos (y buscador si se marca)
  useEffect(() => {
    if (!classicHintsEnabled || !isHuntPhase || matchWinner) {
      if (!classicHintsEnabled || matchWinner) {
        setClassicHintLabel(null);
        setClassicHintRevealUntilMs(0);
        lastClassicHintBucketRef.current = -1;
      }
      return;
    }

    const bucket = Math.floor(huntElapsedSec / classicHintIntervalSec);
    if (bucket < 1 || bucket <= lastClassicHintBucketRef.current) return;
    lastClassicHintBucketRef.current = bucket;

    const now = Date.now();
    setClassicHintRevealUntilMs(now + 6500);

    let revealedHiders = 0;
    let revealedSeekers = 0;
    let bestDist = Infinity;
    let bestLoc: { lat: number; lng: number } | null = null;
    let bestRoleLabel = 'Fugitivo';

    const activeCloaks = match?.activeCloaks || {};
    players.forEach((p) => {
      if (p.id === currentPlayerId || caughtMap[p.id]) return;
      const otherRole = match?.roles?.[p.id] ?? 'hider';
      const cloakUntil = activeCloaks[p.id] ? new Date(activeCloaks[p.id]).getTime() : 0;
      if (otherRole === 'hider' && cloakUntil > syncedNowMs) return;
      const isIncluded =
        otherRole === 'hider' ||
        (classicHintsIncludeSeeker && otherRole === 'seeker');
      if (!isIncluded) return;

      const loc = otherLocations[p.id];
      if (!loc || now - loc.updatedAt > 35000) return;

      if (otherRole === 'hider') revealedHiders++;
      else revealedSeekers++;

      // Elegir objetivo prioritario para la etiqueta de distancia/rumbo en pantalla
      const wantsDistanceToThis =
        (myRole === 'seeker' && otherRole === 'hider') ||
        (myRole === 'hider' &&
          (classicHintsIncludeSeeker ? otherRole === 'seeker' : otherRole === 'hider'));

      if (wantsDistanceToThis && myPos) {
        const d = distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng);
        if (d < bestDist) {
          bestDist = d;
          bestLoc = { lat: loc.lat, lng: loc.lng };
          bestRoleLabel = otherRole === 'seeker' ? 'Buscador' : p.name;
        }
      }
    });

    playClassicHintChime();

    if (bestLoc && myPos && Number.isFinite(bestDist)) {
      const target = bestLoc as { lat: number; lng: number };
      const dLat = target.lat - myPos.lat;
      const dLng = (target.lng - myPos.lng) * Math.cos((myPos.lat * Math.PI) / 180);
      const deg = (Math.atan2(dLng, dLat) * 180) / Math.PI;
      const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
      const dir = dirs[Math.round(((deg + 360) % 360) / 45) % 8];
      const approxM = Math.max(10, Math.round(bestDist / 10) * 10);
      setClassicHintLabel(`${bestRoleLabel} ~${approxM} m (${dir})`);
    } else if (revealedHiders + revealedSeekers > 0) {
      setClassicHintLabel(
        classicHintsIncludeSeeker
          ? 'Fugitivos y buscador visibles'
          : 'Ubicación de fugitivos visible'
      );
    } else {
      setClassicHintLabel('Sin señal cercana');
    }
  }, [
    classicHintsEnabled,
    classicHintIntervalSec,
    classicHintsIncludeSeeker,
    isHuntPhase,
    matchWinner,
    huntElapsedSec,
    myPos,
    players,
    currentPlayerId,
    caughtMap,
    match?.roles,
    myRole,
    otherLocations,
  ]);

  const hiderStats = useMemo(() => {
    const hiders = players.filter(
      (p) =>
        (match?.roles?.[p.id] ?? 'hider') === 'hider' &&
        caughtMap[p.id]?.byPlayerId !== 'late_join'
    );
    const activeHiders = hiders.filter((p) => !caughtMap[p.id]);
    const lateSpectatorsCount = players.filter(
      (p) => caughtMap[p.id]?.byPlayerId === 'late_join'
    ).length;
    const activeSeekers = players.filter(
      (p) =>
        (match?.roles?.[p.id] ?? 'hider') === 'seeker' &&
        !caughtMap[p.id]
    ).length;
    return {
      totalHiders: hiders.length,
      activeHiders: activeHiders.length,
      seekersCount: Math.max(
        0,
        players.length - hiders.length - lateSpectatorsCount
      ),
      activeSeekers,
    };
  }, [players, match?.roles, caughtMap]);

  const nearestCatchableHider = useMemo(() => {
    if (
      myRole !== 'seeker' ||
      isSpectator ||
      !isHuntPhase ||
      matchWinner ||
      !myPos
    ) {
      return null;
    }
    const now = Date.now();
    let best: { player: PlayerRecord; distM: number } | null = null;
    players.forEach((p) => {
      if (p.id === currentPlayerId || caughtMap[p.id]) return;
      if ((match?.roles?.[p.id] ?? 'hider') !== 'hider') return;
      const loc = otherLocations[p.id];
      if (!loc || now - loc.updatedAt > 25000) return;
      const dist = distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng);
      if (dist <= 20 && (!best || dist < best.distM)) {
        best = { player: p, distM: Math.max(1, Math.round(dist)) };
      }
    });
    return best as { player: PlayerRecord; distM: number } | null;
  }, [
    myRole,
    isSpectator,
    isHuntPhase,
    matchWinner,
    myPos,
    players,
    currentPlayerId,
    caughtMap,
    match?.roles,
    otherLocations,
  ]);

  useEffect(() => {
    if (
      confirmProximityCatchId &&
      nearestCatchableHider?.player.id !== confirmProximityCatchId
    ) {
      setConfirmProximityCatchId(null);
    }
  }, [confirmProximityCatchId, nearestCatchableHider]);

  const infectedCount = Object.keys(infectedMap).length;
  const hadAnyHiders = hiderStats.totalHiders > 0 || infectedCount > 0;
  const canCheckAllCaught = hasMatchStarted && !isRoulettePhase;
  const isTimeLimitReached =
    timeVictoryEnabled && isHuntPhase && roundRemainingSec <= 0;

  // Recta final frenética: últimos panicWindowSec segundos o último fugitivo activo
  const isPanicActive = Boolean(
    panicEndgameEnabled &&
      isHuntPhase &&
      !matchWinner &&
      (roundRemainingSec <= panicWindowSec ||
        (hiderStats.totalHiders + infectedCount > 1 &&
          hiderStats.activeHiders === 1))
  );

  useEffect(() => {
    if (isPanicActive && !prevPanicActiveRef.current && !matchWinner) {
      playPanicEndgameSiren();
    }
    prevPanicActiveRef.current = isPanicActive;
  }, [isPanicActive, matchWinner]);
  const panicPulseBucket = Math.floor(huntElapsedSec / panicPingIntervalSec);
  const panicTargetDistM = useMemo(() => {
    if (!isPanicActive || myRole !== 'seeker' || !myPos) return null;
    const now = Date.now();
    let best = Infinity;
    players.forEach((p) => {
      if ((match?.roles?.[p.id] ?? 'hider') !== 'hider' || caughtMap[p.id]) return;
      const loc = otherLocations[p.id];
      if (!loc || now - loc.updatedAt > 35000) return;
      const d = distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng);
      if (d < best) best = d;
    });
    return Number.isFinite(best) ? Math.round(best) : null;
  }, [isPanicActive, myRole, myPos, panicPulseBucket, players, match?.roles, caughtMap, otherLocations]);

  const modifierCountdowns = useMemo(() => {
    const stealthRemainingSec =
      stealthStillEnabled && !isSpectator && myRole === 'hider' && !isMyStealthStill
        ? isHuntPhase && slowStealthSinceRef.current !== null && mySpeedMps <= 2.6
          ? Math.max(
              0,
              stealthStillDelaySec - (nowMs - slowStealthSinceRef.current) / 1000
            )
          : stealthStillDelaySec
        : null;
    const antiCampRemainingSec =
      antiCampEnabled && isHuntPhase && !isMyCampExposed
        ? Math.max(0, antiCampLimitSec - antiCampElapsedSec)
        : null;
    const nextDropRemainingSec = (() => {
      if (!supplyDropsEnabled || !isHuntPhase || matchWinner) return null;
      if (activeSupplyDrops.length >= dropMaxActive) return null;
      if (supplyDrops.length === 0) {
        return Math.max(0, 8 - huntElapsedSec);
      }
      const latestSpawnMs = supplyDrops.reduce((maxMs, d) => {
        const t = new Date(d.spawnedAt).getTime();
        return Number.isNaN(t) ? maxMs : Math.max(maxMs, t);
      }, 0);
      if (latestSpawnMs <= 0) return Math.max(0, dropIntervalSec);
      return Math.max(
        0,
        (latestSpawnMs + dropIntervalSec * 1000 - syncedNowMs) / 1000
      );
    })();

    return computeModifierCountdowns({
      isHuntPhase,
      hideRemainingSec,
      huntElapsedSec,
      roundRemainingSec,
      timeVictoryEnabled,
      myRole,
      isSpectator,
      matchEnded: Boolean(matchWinner),
      radarEnabled,
      radarIntervalSec,
      hunterPhotoEnabled,
      hunterPhotoDelaySec,
      isPhotoChallengeActive,
      photoChallengeRemainingSec,
      isPhotoReviewPhase,
      photoReviewRemainingSec,
      hasPhotoChallengeFinished: Boolean(photoChallenge && !isPhotoWindowOrReview),
      classicHintsEnabled,
      classicHintIntervalSec,
      classicHintRevealRemainingSec: Math.max(
        0,
        (classicHintRevealUntilMs - nowMs) / 1000
      ),
      beaconEnabled:
        Boolean(extractionBeacon) && (room.rules.beaconVictoryEnabled ?? true),
      isBeaconUnlocked,
      beaconUnlockRemainingSec,
      panicEndgameEnabled,
      isPanicActive,
      panicWindowSec,
      panicPingIntervalSec,
      stealthStillEnabled,
      isMyStealthStill,
      stealthRemainingSec,
      antiCampEnabled,
      antiCampEliminate,
      isMyCampExposed,
      antiCampRemainingSec,
      redLightEnabled: redLightGreenLightEnabled,
      redLightPhase: rlglEval?.phase ?? 'green',
      redLightRemainingSec: rlglEval?.phaseRemainingSec ?? null,
      supplyDropsEnabled,
      activeDropsCount: activeSupplyDrops.length,
      nextDropRemainingSec,
    });
  }, [
    isHuntPhase,
    hideRemainingSec,
    huntElapsedSec,
    roundRemainingSec,
    timeVictoryEnabled,
    myRole,
    isSpectator,
    matchWinner,
    radarEnabled,
    radarIntervalSec,
    hunterPhotoEnabled,
    hunterPhotoDelaySec,
    isPhotoChallengeActive,
    photoChallengeRemainingSec,
    isPhotoReviewPhase,
    photoReviewRemainingSec,
    isPhotoWindowOrReview,
    photoChallenge,
    classicHintsEnabled,
    classicHintIntervalSec,
    classicHintRevealUntilMs,
    nowMs,
    extractionBeacon,
    room.rules.beaconVictoryEnabled,
    isBeaconUnlocked,
    beaconUnlockRemainingSec,
    panicEndgameEnabled,
    isPanicActive,
    panicWindowSec,
    panicPingIntervalSec,
    stealthStillEnabled,
    isMyStealthStill,
    stealthStillDelaySec,
    mySpeedMps,
    antiCampEnabled,
    antiCampEliminate,
    isMyCampExposed,
    antiCampLimitSec,
    antiCampElapsedSec,
    redLightGreenLightEnabled,
    rlglEval?.phase,
    rlglEval?.phaseRemainingSec,
    supplyDropsEnabled,
    activeSupplyDrops.length,
    dropMaxActive,
    supplyDrops,
    dropIntervalSec,
    syncedNowMs,
  ]);

  // Comprobación automática de victoria (buscadores por captura total o escondidos por tiempo agotado)
  useEffect(() => {
    if (matchWinner || !canCheckAllCaught) {
      if (matchWinner) winnerSentRef.current = false;
      return;
    }

    const activeSeekersCount = hiderStats.activeSeekers;
    let pendingWin: { winner: MatchWinner; reason: MatchWinReason } | null = null;
    if (hadAnyHiders && hiderStats.activeHiders === 0) {
      pendingWin = { winner: 'seekers', reason: 'all_caught' };
    } else if (
      hiderStats.activeHiders > 0 &&
      hiderStats.seekersCount > 0 &&
      activeSeekersCount === 0
    ) {
      pendingWin = { winner: 'hiders', reason: 'all_caught' };
    } else if (isTimeLimitReached && hiderStats.activeHiders > 0) {
      pendingWin = { winner: 'hiders', reason: 'time_expired' };
    }

    if (!pendingWin || winnerSentRef.current) return;

    const triggerDeclare = () => {
      if (!pendingWin || winnerSentRef.current) return;
      winnerSentRef.current = true;
      void onDeclareWinner(pendingWin.winner, pendingWin.reason).then((ok) => {
        if (!ok) {
          winnerSentRef.current = false;
        }
      });
    };

    if (isHost) {
      triggerDeclare();
      return;
    }

    // Respaldo por si el anfitrión perdió conexión momentáneamente
    const fallbackTimer = window.setTimeout(triggerDeclare, 1500);
    return () => window.clearTimeout(fallbackTimer);
  }, [
    matchWinner,
    canCheckAllCaught,
    hadAnyHiders,
    hiderStats.activeHiders,
    hiderStats.seekersCount,
    hiderStats.activeSeekers,
    isTimeLimitReached,
    isHost,
    onDeclareWinner,
  ]);

  const waitTimerRef = useRef<number | null>(null);
  const matchEndedAtRef = useRef(match?.endedAt);
  matchEndedAtRef.current = match?.endedAt;
  caughtMapRef.current = caughtMap;
  const infectedMapRef = useRef(infectedMap);
  infectedMapRef.current = infectedMap;

  // Esperar a que termine la animación de eliminación cuando todos han sido pillados antes de lanzar Victoria/Derrota
  useEffect(() => {
    if (!matchWinner || !matchWinReason) {
      if (waitTimerRef.current !== null) {
        window.clearTimeout(waitTimerRef.current);
        waitTimerRef.current = null;
      }
      waitTriggeredForEndRef.current = null;
      waitDeadlineMsRef.current = null;
      setResultWaitDone(true);
      return;
    }

    const endKey = `${match?.startedAt ?? ''}-${matchWinner}-${matchWinReason}`;
    if (waitTriggeredForEndRef.current === endKey) {
      return;
    }
    waitTriggeredForEndRef.current = endKey;

    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }

    if (matchWinReason !== 'all_caught') {
      waitDeadlineMsRef.current = null;
      setResultWaitDone(true);
      return;
    }

    const endedAtParsed = matchEndedAtRef.current
      ? new Date(matchEndedAtRef.current).getTime()
      : NaN;
    const isFreshEnding =
      Number.isNaN(endedAtParsed) ||
      Math.abs(Date.now() + clockOffsetRef.current - endedAtParsed) < 30000;

    if (!isFreshEnding) {
      waitDeadlineMsRef.current = null;
      setResultWaitDone(true);
      return;
    }

    const latestCaughtMs = Object.values(caughtMapRef.current).reduce((max, rec) => {
      const t = new Date(rec.at).getTime();
      return Number.isNaN(t) ? max : Math.max(max, t);
    }, 0);
    const latestInfectedMs = Object.values(infectedMapRef.current).reduce((max, rec) => {
      const t = new Date(rec.at).getTime();
      return Number.isNaN(t) ? max : Math.max(max, t);
    }, 0);
    const waitMs = latestInfectedMs > latestCaughtMs ? 4350 : 4250;

    waitDeadlineMsRef.current = Date.now() + waitMs;
    setResultWaitDone(false);
    waitTimerRef.current = window.setTimeout(() => {
      waitTimerRef.current = null;
      waitDeadlineMsRef.current = null;
      setResultWaitDone(true);
    }, waitMs);
  }, [match?.startedAt, matchWinner, matchWinReason]);

  useEffect(() => {
    return () => {
      if (waitTimerRef.current !== null) {
        window.clearTimeout(waitTimerRef.current);
      }
    };
  }, []);

  // Notificación en segundo plano cuando termina la partida
  useEffect(() => {
    if (!matchWinner || !matchWinReason) return;
    const key = `${matchWinner}-${matchWinReason}`;
    if (lastWinnerNotifiedRef.current === key) return;
    lastWinnerNotifiedRef.current = key;
    setResultDismissed(false);
    if (document.visibilityState === 'hidden') {
      void sendBackgroundNotification(
        matchWinner === 'hiders'
          ? '🏆 ¡Ganan los Fugitivos!'
          : '🏆 ¡Ganan los Buscadores!',
        matchWinReason === 'beacon_extracted'
          ? 'Se activó la Baliza de Extracción.'
          : matchWinReason === 'time_expired'
          ? 'Se agotó el tiempo de la ronda.'
          : infectionModeEnabled
          ? 'Todos los fugitivos fueron infectados o eliminados.'
          : 'Todos los fugitivos fueron eliminados.',
        'baliza-winner'
      );
    }
  }, [matchWinner, matchWinReason, infectionModeEnabled]);

  const locationTamperingPlayers = useMemo(() => {
    if (!locationGuardEnabled || matchWinner) return [];
    return players.filter((p) => {
      if (p.id === currentPlayerId || caughtMap[p.id]) return false;
      const loc = otherLocations[p.id];
      const peerLoc = peerLocationStatuses[p.id];
      return (
        peerLoc === 'disabled' ||
        Boolean(loc && Date.now() - loc.updatedAt <= 45000 && loc.locationDisabled)
      );
    });
  }, [
    locationGuardEnabled,
    matchWinner,
    players,
    currentPlayerId,
    caughtMap,
    otherLocations,
    peerLocationStatuses,
  ]);

  const batteryOrOfflineAlerts = useMemo(() => {
    if (matchWinner || !hasMatchStarted) return [];
    const alerts: Array<{ id: string; name: string; kind: 'battery' | 'offline'; detail: string }> = [];
    players.forEach((p) => {
      if (p.id === currentPlayerId || caughtMap[p.id] || isBotPlayerId(p.id)) return;
      const loc = otherLocations[p.id];
      if (!loc) return;
      const ageMs = nowMs - loc.updatedAt;
      if (loc.phoneOff || (isHuntPhase && ageMs > 28000)) {
        alerts.push({
          id: p.id,
          name: p.name,
          kind: 'offline',
          detail: loc.phoneOff ? 'Apagó el móvil' : 'Sin señal',
        });
      } else if (
        typeof loc.batteryLevel === 'number' &&
        loc.batteryLevel <= 5 &&
        !loc.batteryCharging &&
        ageMs <= 45000
      ) {
        alerts.push({
          id: p.id,
          name: p.name,
          kind: 'battery',
          detail: `${loc.batteryLevel}% batería`,
        });
      }
    });
    return alerts;
  }, [matchWinner, hasMatchStarted, players, currentPlayerId, caughtMap, otherLocations, nowMs, isHuntPhase]);

  useEffect(() => {
    const newKeys = batteryOrOfflineAlerts.filter(
      (a) => !alertedBatteryOfflineRef.current.has(`${a.id}:${a.kind}`)
    );
    if (newKeys.length > 0) {
      newKeys.forEach((a) => alertedBatteryOfflineRef.current.add(`${a.id}:${a.kind}`));
      playLowBatteryWarning();
    }
  }, [batteryOrOfflineAlerts]);

  const fitZonePanoramic = (
    map: L.Map,
    lat: number,
    lng: number,
    radiusM: number,
    animate: boolean
  ) => {
    const spanM = Math.max(380, radiusM * 2.5);
    const bounds = L.latLng(lat, lng).toBounds(spanM);
    map.fitBounds(bounds, {
      paddingTopLeft: [28, 72],
      paddingBottomRight: [28, 56],
      maxZoom: 14,
      animate,
    });
  };

  const updateZoneEdgeIndicator = () => {
    if (loadPreferences().mapOrientation === 'heading') {
      setZoneEdgeIndicator(null);
      return;
    }
    const map = mapRef.current;
    if (!map) return;
    const snap = snapshotRef.current;
    const bounds = map.getBounds();
    const size = map.getSize();
    const pt = map.latLngToContainerPoint([snap.currentLat, snap.currentLng]);
    const next = computeZoneEdgeIndicator({
      bounds: {
        north: bounds.getNorth(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        west: bounds.getWest(),
      },
      viewportWidth: size.x,
      viewportHeight: size.y,
      zoneLat: snap.currentLat,
      zoneLng: snap.currentLng,
      zoneRadiusM: snap.currentRadius,
      zoneScreenPoint: { x: pt.x, y: pt.y },
      padding: { top: 68, right: 40, bottom: 56, left: 40 },
    });
    setZoneEdgeIndicator((prev) => {
      if (!prev && !next) return prev;
      if (
        prev &&
        next &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.angleDeg === next.angleDeg &&
        prev.distanceM === next.distanceM
      ) {
        return prev;
      }
      return next;
    });
  };

  useEffect(() => {
    updateZoneEdgeIndicator();
  }, [
    snapshot.currentLat,
    snapshot.currentLng,
    snapshot.currentRadius,
    activeTab,
    appPrefs.mapOrientation,
  ]);

  // Inicializar mapa Leaflet con vista panorámica
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const first = activeZones[0];
    const map = L.map(mapContainerRef.current, {
      center: [
        first?.lat ?? VALENCIA_CENTER.lat,
        first?.lng ?? VALENCIA_CENTER.lng,
      ],
      zoom: 13,
      minZoom: 4,
      zoomSnap: 0.5,
      zoomDelta: 0.5,
      zoomControl: false,
    });

    tileControllerRef.current = attachResilientTileLayer(map);

    const stormRenderer = L.svg({ padding: 1.2 }).addTo(map);
    const trailGroup = L.layerGroup().addTo(map);
    const stormGroup = L.layerGroup().addTo(map);
    const beaconGroup = L.layerGroup().addTo(map);
    const dropsGroup = L.layerGroup().addTo(map);
    const radarGroup = L.layerGroup().addTo(map);
    const guideGroup = L.layerGroup().addTo(map);
    const othersGroup = L.layerGroup().addTo(map);
    const fogGroup = L.layerGroup().addTo(map);
    const selfGroup = L.layerGroup().addTo(map);

    const initialSnap = evaluateStormAtElapsed(activeZonesRef.current, 0);

    const maskPoly = L.polygon(
      getStormMaskRings(
        initialSnap.currentLat,
        initialSnap.currentLng,
        initialSnap.currentRadius,
        96
      ),
      {
        renderer: stormRenderer,
        color: 'transparent',
        weight: 0,
        fillColor: '#6D28D9',
        fillOpacity: 0.28,
        interactive: false,
      }
    ).addTo(stormGroup);

    const borderCircle = L.circle(
      [initialSnap.currentLat, initialSnap.currentLng],
      {
        renderer: stormRenderer,
        radius: initialSnap.currentRadius,
        color: '#7C3AED',
        weight: 3.5,
        fill: false,
        interactive: false,
      }
    ).addTo(stormGroup);

    const handleMapViewportSync = () => {
      updateZoneEdgeIndicator();
      stormMaskRef.current?.redraw();
      stormBorderRef.current?.redraw();
    };

    mapRef.current = map;
    stormRendererRef.current = stormRenderer;
    fitZonePanoramic(
      map,
      initialSnap.currentLat,
      initialSnap.currentLng,
      initialSnap.currentRadius,
      false
    );
    map.on('dragstart', () => {
      setSpectatorFollowId(null);
    });
    map.on('move zoom moveend zoomend resize', handleMapViewportSync);
    trailLayerRef.current = trailGroup;
    stormMaskRef.current = maskPoly;
    stormBorderRef.current = borderCircle;
    stormLayerRef.current = stormGroup;
    beaconLayerRef.current = beaconGroup;
    dropsLayerRef.current = dropsGroup;
    radarLayerRef.current = radarGroup;
    fogLayerRef.current = fogGroup;
    guideLayerRef.current = guideGroup;
    othersLayerRef.current = othersGroup;
    selfLayerRef.current = selfGroup;
    updateZoneEdgeIndicator();

    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      handleMapViewportSync();
    });
    observer.observe(mapContainerRef.current);

    return () => {
      tileControllerRef.current?.cleanup();
      tileControllerRef.current = null;
      observer.disconnect();
      map.off('move zoom moveend zoomend resize', handleMapViewportSync);
      map.remove();
      mapRef.current = null;
      stormRendererRef.current = null;
      trailLayerRef.current = null;
      stormMaskRef.current = null;
      stormBorderRef.current = null;
      nextZoneCircleRef.current = null;
      lastNextZoneIdRef.current = null;
      stormLayerRef.current = null;
      beaconLayerRef.current = null;
      dropsLayerRef.current = null;
      radarLayerRef.current = null;
      radarWaveCirclesRef.current = [];
      fogLayerRef.current = null;
      fogMaskRef.current = null;
      fogCircleRef.current = null;
      guideLayerRef.current = null;
      guideLineRef.current = null;
      guideExitRef.current = null;
      othersLayerRef.current = null;
      selfLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (activeTab !== 'map') return;
    const syncTilesAndViewport = () => {
      mapRef.current?.invalidateSize({ animate: false, pan: false });
      tileControllerRef.current?.forceRefresh();
      updateZoneEdgeIndicator();
    };
    syncTilesAndViewport();
    const t100 = window.setTimeout(syncTilesAndViewport, 100);
    const t320 = window.setTimeout(syncTilesAndViewport, 320);
    return () => {
      window.clearTimeout(t100);
      window.clearTimeout(t320);
    };
  }, [activeTab, appPrefs.mapOrientation]);

  // Interpolación continua de la tormenta y línea guía a 60 FPS
  useEffect(() => {
    let rafId = 0;
    const frame = () => {
      const mask = stormMaskRef.current;
      const border = stormBorderRef.current;
      const stormGroup = stormLayerRef.current;
      const guideGroup = guideLayerRef.current;

      if (mask && border && stormGroup) {
        const startedAt = startedAtRef.current;
        const syncedNow = Date.now() + clockOffsetRef.current;
        const startTimestamp = startedAt
          ? new Date(startedAt).getTime()
          : syncedNow;
        const exactElapsed = Number.isNaN(startTimestamp)
          ? 0
          : Math.max(
              0,
              (syncedNow - startTimestamp - stormDelayMsRef.current) / 1000
            );
        const snap = evaluateStormAtElapsed(activeZonesRef.current, exactElapsed);

        mask.setLatLngs(
          getStormMaskRings(
            snap.currentLat,
            snap.currentLng,
            snap.currentRadius,
            96
          )
        );
        border.setLatLng([snap.currentLat, snap.currentLng]);
        border.setRadius(snap.currentRadius);

        const nextId = snap.nextZone?.id ?? null;
        if (nextId !== lastNextZoneIdRef.current) {
          if (nextZoneCircleRef.current) {
            stormGroup.removeLayer(nextZoneCircleRef.current);
            nextZoneCircleRef.current = null;
          }
          if (snap.nextZone) {
            nextZoneCircleRef.current = L.circle(
              [snap.nextZone.lat, snap.nextZone.lng],
              {
                radius: snap.nextZone.radius,
                color: '#0F172A',
                weight: 2.5,
                dashArray: '7, 6',
                fill: false,
                interactive: false,
              }
            ).addTo(stormGroup);
          }
          lastNextZoneIdRef.current = nextId;
        }

        const pos = myPosRef.current;

        // Pulso Fantasma: anillo de sensor cian alrededor del jugador manteniendo legible el mapa
        const fogGroup = fogLayerRef.current;
        const fogCfg = fogConfigRef.current;
        if (fogGroup) {
          if (fogMaskRef.current) {
            fogGroup.removeLayer(fogMaskRef.current);
            fogMaskRef.current = null;
          }
          if (
            fogCfg.enabled &&
            isPhaseActiveForEffectsRef.current &&
            pos &&
            !isSpectatorRef.current
          ) {
            if (!fogCircleRef.current) {
              fogCircleRef.current = L.circle([pos.lat, pos.lng], {
                radius: fogCfg.radiusM,
                color: '#06B6D4',
                weight: 2,
                dashArray: '6, 5',
                fillColor: '#06B6D4',
                fillOpacity: 0.06,
                interactive: false,
              }).addTo(fogGroup);
            } else {
              fogCircleRef.current.setLatLng([pos.lat, pos.lng]);
              fogCircleRef.current.setRadius(fogCfg.radiusM);
            }
          } else if (fogCircleRef.current) {
            fogGroup.removeLayer(fogCircleRef.current);
            fogCircleRef.current = null;
          }
        }

        // Animar onda expansiva del Modo Radar desde los buscadores
        const radarGroup = radarLayerRef.current;
        if (radarGroup) {
          const sweepElapsed = Date.now() - radarSweepStartMsRef.current;
          const sweepDuration = 2200;
          if (
            radarSweepStartMsRef.current > 0 &&
            sweepElapsed >= 0 &&
            sweepElapsed <= sweepDuration &&
            radarSweepOriginsRef.current.length > 0
          ) {
            const p = sweepElapsed / sweepDuration;
            const currentR = Math.max(4, p * radarRangeRef.current);
            const alpha = Math.max(0.05, 0.72 * (1 - p));
            const origins = radarSweepOriginsRef.current;
            while (radarWaveCirclesRef.current.length < origins.length) {
              const c = L.circle([origins[0].lat, origins[0].lng], {
                radius: currentR,
                color: '#E11D48',
                weight: 2.5,
                opacity: alpha,
                fillColor: '#E11D48',
                fillOpacity: alpha * 0.14,
                interactive: false,
              }).addTo(radarGroup);
              radarWaveCirclesRef.current.push(c);
            }
            origins.forEach((origin, i) => {
              const circle = radarWaveCirclesRef.current[i];
              if (circle) {
                circle.setLatLng([origin.lat, origin.lng]);
                circle.setRadius(currentR);
                circle.setStyle({ opacity: alpha, fillOpacity: alpha * 0.14 });
              }
            });
          } else if (radarWaveCirclesRef.current.length > 0) {
            radarWaveCirclesRef.current.forEach((c) => radarGroup.removeLayer(c));
            radarWaveCirclesRef.current = [];
          }
        }

        if (guideGroup && pos) {
          const dist = distanceMeters(
            pos.lat,
            pos.lng,
            snap.currentLat,
            snap.currentLng
          );
          if (
            myRoleRef.current === 'hider' &&
            dist > snap.currentRadius + GPS_STORM_TOLERANCE_M
          ) {
            const safeExit = getClosestSafePoint(
              snap.currentLat,
              snap.currentLng,
              snap.currentRadius,
              pos.lat,
              pos.lng
            );
            if (!guideLineRef.current) {
              guideLineRef.current = L.polyline(
                [
                  [pos.lat, pos.lng],
                  [safeExit.lat, safeExit.lng],
                ],
                {
                  color: '#059669',
                  weight: 4.5,
                  dashArray: '10, 8',
                  opacity: 0.95,
                  interactive: false,
                }
              ).addTo(guideGroup);
            } else {
              guideLineRef.current.setLatLngs([
                [pos.lat, pos.lng],
                [safeExit.lat, safeExit.lng],
              ]);
            }

            if (!guideExitRef.current) {
              const exitIcon = L.divIcon({
                className: 'baliza-safe-exit-marker',
                html: `<div style="width:16px;height:16px;border-radius:9999px;background:#059669;border:3px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.35);"></div>`,
                iconSize: [16, 16],
                iconAnchor: [8, 8],
              });
              guideExitRef.current = L.marker([safeExit.lat, safeExit.lng], {
                icon: exitIcon,
                interactive: false,
              }).addTo(guideGroup);
            } else {
              guideExitRef.current.setLatLng([safeExit.lat, safeExit.lng]);
            }
          } else {
            if (guideLineRef.current) {
              guideGroup.removeLayer(guideLineRef.current);
              guideLineRef.current = null;
            }
            if (guideExitRef.current) {
              guideGroup.removeLayer(guideExitRef.current);
              guideExitRef.current = null;
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  // Dibujar Baliza de Extracción (buscadores y espectadores la ven antes para poder protegerla; fugitivos solo al desbloquearse)
  useEffect(() => {
    const beaconGroup = beaconLayerRef.current;
    if (!beaconGroup) return;
    beaconGroup.clearLayers();
    if (!extractionBeacon || !isHuntPhase) return;
    if (myRole === 'hider' && !isSpectator && !isBeaconUnlocked) return;

    const ringColor = isBeaconUnlocked ? '#059669' : '#D97706';
    L.circle([extractionBeacon.lat, extractionBeacon.lng], {
      radius: extractionBeacon.radiusM,
      color: ringColor,
      weight: 2.5,
      dashArray: isBeaconUnlocked ? undefined : '6, 5',
      fillColor: ringColor,
      fillOpacity: isBeaconUnlocked ? 0.22 : 0.1,
      interactive: false,
    }).addTo(beaconGroup);

    const labelText = isBeaconUnlocked
      ? 'BALIZA ACTIVA'
      : `Futura Baliza (${formatDurationSec(beaconUnlockRemainingSec)})`;

    const icon = L.divIcon({
      className: 'baliza-extraction-marker',
      html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
        <div style="display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:${ringColor};border:3px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);font-size:15px;">🚩</div>
        <span style="margin-top:3px;padding:1px 7px;border-radius:9999px;background:${ringColor};color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.25);">${labelText}</span>
      </div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });

    L.marker([extractionBeacon.lat, extractionBeacon.lng], {
      icon,
      interactive: false,
    }).addTo(beaconGroup);
  }, [
    extractionBeacon,
    isHuntPhase,
    isBeaconUnlocked,
    myRole,
    isSpectator,
    Math.floor(beaconUnlockRemainingSec),
  ]);

  // Dibujar Drops activos en lugares accesibles de la zona segura
  useEffect(() => {
    const dropsGroup = dropsLayerRef.current;
    if (!dropsGroup) return;
    dropsGroup.clearLayers();
    if (!supplyDropsEnabled || !isHuntPhase || activeSupplyDrops.length === 0) return;

    activeSupplyDrops.forEach((drop) => {
      L.circle([drop.lat, drop.lng], {
        radius: drop.radiusM,
        color: '#F59E0B',
        weight: 2,
        dashArray: '5, 5',
        fillColor: '#F59E0B',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(dropsGroup);

      const distLabel = myPos
        ? ` · ${Math.round(distanceMeters(myPos.lat, myPos.lng, drop.lat, drop.lng))}m`
        : '';
      const badgeLabel =
        drop.rewardKind === 'ability_charge'
          ? `📦 +1 Hab.${distLabel}`
          : `📦 Drop${distLabel}`;

      const icon = L.divIcon({
        className: 'baliza-supply-drop-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
          <div style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:12px;background:#F59E0B;border:3px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);font-size:17px;">📦</div>
          <span style="margin-top:3px;padding:1px 7px;border-radius:9999px;background:#B45309;color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.25);">${badgeLabel}</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      L.marker([drop.lat, drop.lng], {
        icon,
        interactive: false,
      }).addTo(dropsGroup);
    });
  }, [supplyDropsEnabled, isHuntPhase, activeSupplyDrops, myPos]);

  // Spawner automático de Drops en lugares accesibles (solo el anfitrión decide y publica coordenadas)
  useEffect(() => {
    if (
      !isHost ||
      !supplyDropsEnabled ||
      !isHuntPhase ||
      matchWinner ||
      !onSpawnSupplyDrop
    ) {
      return;
    }

    const trySpawn = () => {
      const snap = snapshotRef.current;

      // Reubicar drops activos que hayan quedado atrapados fuera de la zona segura al encogerse la tormenta
      if (onRelocateSupplyDrop && activeSupplyDropsRef.current.length > 0) {
        const stranded = activeSupplyDropsRef.current.find(
          (d) =>
            !relocatingDropIdsRef.current.has(d.id) &&
            distanceMeters(d.lat, d.lng, snap.currentLat, snap.currentLng) >
              Math.max(12, snap.currentRadius - 6)
        );
        if (stranded) {
          relocatingDropIdsRef.current.add(stranded.id);
          const relocatedPt = computeDropSpawnPoint({
            streetGraph: botStreetGraphRef.current,
            safeCenter: { lat: snap.currentLat, lng: snap.currentLng },
            safeRadiusM: snap.currentRadius,
            existingDrops: activeSupplyDropsRef.current.filter(
              (x) => x.id !== stranded.id
            ),
          });
          void onRelocateSupplyDrop(
            stranded.id,
            relocatedPt.lat,
            relocatedPt.lng
          )
            .then((ok) => {
              if (ok) {
                triggerAbilityToast(
                  '📦 Un drop fuera de zona fue reubicado en la zona segura'
                );
              }
            })
            .finally(() => {
              relocatingDropIdsRef.current.delete(stranded.id);
            });
        }
      }

      if (dropSpawningRef.current) return;
      if (activeSupplyDropsRef.current.length >= dropMaxActive) return;

      const allDrops = supplyDropsRef.current;
      const now = Date.now();
      const firstSpawnReady =
        allDrops.length === 0 && huntElapsedSecRef.current >= 8;
      const intervalElapsed =
        now - lastDropSpawnAtMsRef.current >= dropIntervalSec * 1000;
      const latestMatchSpawnMs = allDrops.reduce((maxMs, d) => {
        const t = new Date(d.spawnedAt).getTime();
        return Number.isNaN(t) ? maxMs : Math.max(maxMs, t);
      }, 0);
      const matchIntervalReady =
        latestMatchSpawnMs > 0 &&
        now + clockOffsetRef.current - latestMatchSpawnMs >=
          dropIntervalSec * 1000;

      if (
        !firstSpawnReady &&
        !(intervalElapsed && (allDrops.length === 0 || matchIntervalReady))
      ) {
        return;
      }

      dropSpawningRef.current = true;
      const pt = computeDropSpawnPoint({
        streetGraph: botStreetGraphRef.current,
        safeCenter: { lat: snap.currentLat, lng: snap.currentLng },
        safeRadiusM: snap.currentRadius,
        existingDrops: activeSupplyDropsRef.current,
      });

      void onSpawnSupplyDrop(
        pt.lat,
        pt.lng,
        dropPickupRadiusM,
        dropRewardKind
      )
        .then((ok) => {
          if (ok) {
            lastDropSpawnAtMsRef.current = Date.now();
            playSupplyDropSound('spawn');
          }
        })
        .finally(() => {
          dropSpawningRef.current = false;
        });
    };

    trySpawn();
    const timer = window.setInterval(trySpawn, 2500);
    return () => window.clearInterval(timer);
  }, [
    isHost,
    supplyDropsEnabled,
    isHuntPhase,
    matchWinner,
    onSpawnSupplyDrop,
    onRelocateSupplyDrop,
    dropMaxActive,
    dropIntervalSec,
    dropPickupRadiusM,
    dropRewardKind,
  ]);

  // Recogida automática de Drops al acercarse (jugador humano activo)
  useEffect(() => {
    if (
      !supplyDropsEnabled ||
      !isHuntPhase ||
      matchWinner ||
      isSpectator ||
      !myPos ||
      !onCollectSupplyDrop ||
      activeSupplyDrops.length === 0
    ) {
      return;
    }

    for (const drop of activeSupplyDrops) {
      if (collectingDropIdsRef.current.has(drop.id)) continue;
      const dist = distanceMeters(myPos.lat, myPos.lng, drop.lat, drop.lng);
      if (dist <= drop.radiusM) {
        collectingDropIdsRef.current.add(drop.id);
        void onCollectSupplyDrop(drop.id).then((ok) => {
          if (ok) {
            playSupplyDropSound('collect');
            triggerHaptic([20, 25, 45]);
            const isTactical =
              drop.rewardKind === 'tactical_boost' || drop.rewardKind === 'tbd';
            if (isTactical && myRole === 'seeker') {
              const nowSynced = Date.now() + clockOffsetRef.current;
              setQuickScanUntilMs((prev) => Math.max(prev, nowSynced + 8000));
            }
            triggerAbilityToast(
              isTactical
                ? myRole === 'hider'
                  ? '📦 ¡Caja Táctica! +1 Hab. y 12s Silencio'
                  : '📦 ¡Caja Táctica! +1 Hab. y 8s Rastreo'
                : '📦 ¡Drop recogido! +1 uso de habilidad'
            );
          } else {
            collectingDropIdsRef.current.delete(drop.id);
          }
        });
        break;
      }
    }
  }, [
    supplyDropsEnabled,
    isHuntPhase,
    matchWinner,
    isSpectator,
    myRole,
    myPos,
    onCollectSupplyDrop,
    activeSupplyDrops,
  ]);

  // Notificación ligera cuando otro jugador recoge un drop en la sala
  useEffect(() => {
    const collected = supplyDrops.filter((d) => Boolean(d.collectedByPlayerId));
    if (seenCollectedDropIdsRef.current === null) {
      seenCollectedDropIdsRef.current = new Set(collected.map((d) => d.id));
      return;
    }
    const newlyCollected = collected.filter(
      (d) => !seenCollectedDropIdsRef.current?.has(d.id)
    );
    seenCollectedDropIdsRef.current = new Set(collected.map((d) => d.id));
    if (newlyCollected.length === 0) return;

    const last = newlyCollected[newlyCollected.length - 1];
    if (last.collectedByPlayerId && last.collectedByPlayerId !== currentPlayerId) {
      const pickerName =
        players.find((p) => p.id === last.collectedByPlayerId)?.name || 'Alguien';
      triggerAbilityToast(`📦 ${pickerName} recogió un drop`);
      playSupplyDropSound('collect');
    }
  }, [supplyDrops, currentPlayerId, players]);

  // Dibujar huellas visibles (Modo Rastro)
  useEffect(() => {
    const trailGroup = trailLayerRef.current;
    if (!trailGroup) return;
    trailGroup.clearLayers();
    if (!trailEnabled || !isHuntPhase) return;

    const cutoff = Date.now() - trailDurationSec * 1000;
    Object.entries(trailHistoryRef.current).forEach(([pid, points]) => {
      if (caughtMap[pid]) return;
      const role = match?.roles?.[pid] ?? 'hider';
      const playerObj = players.find((p) => p.id === pid);
      const color = role === 'seeker' ? '#E11D48' : playerObj?.color || '#059669';

      const valid = points.filter((pt) => {
        if (pt.at < cutoff) return false;
        if (!isSpectator && fogEnabled && myPos) {
          return distanceMeters(myPos.lat, myPos.lng, pt.lat, pt.lng) <= fogRadiusM;
        }
        return true;
      });
      if (valid.length === 0) return;

      if (valid.length >= 2) {
        L.polyline(
          valid.map((pt) => [pt.lat, pt.lng] as [number, number]),
          {
            color,
            weight: 3,
            dashArray: '4, 6',
            opacity: 0.7,
            interactive: false,
          }
        ).addTo(trailGroup);
      }

      valid.forEach((pt, idx) => {
        const ageRatio = (Date.now() - pt.at) / (trailDurationSec * 1000);
        const opacity = Math.max(0.2, 0.9 - ageRatio * 0.7);
        if (idx % 2 === 0 || idx === valid.length - 1) {
          L.circleMarker([pt.lat, pt.lng], {
            radius: 3.5,
            color: '#ffffff',
            weight: 1,
            fillColor: color,
            fillOpacity: opacity,
            opacity,
            interactive: false,
          }).addTo(trailGroup);
        }
      });
    });
  }, [
    trailEnabled,
    trailDurationSec,
    isHuntPhase,
    trailVersion,
    caughtMap,
    match?.roles,
    players,
    fogEnabled,
    fogRadiusM,
    myPos,
    isSpectator,
  ]);

  // Dibujar señales de sonar detectadas por el Modo Radar (buscadores o espectadores)
  useEffect(() => {
    const radarGroup = radarLayerRef.current;
    if (!radarGroup) return;
    // Eliminar solo marcadores de detección previos conservando las ondas activas
    radarGroup.eachLayer((layer) => {
      if (!radarWaveCirclesRef.current.includes(layer as L.Circle)) {
        radarGroup.removeLayer(layer);
      }
    });
    if (!radarEnabled || (!isSpectator && myRole !== 'seeker')) return;

    const now = Date.now();
    radarBlips.forEach((blip) => {
      if (now - blip.atMs > 4600) return;
      if (
        !isSpectator &&
        fogEnabled &&
        myPos &&
        distanceMeters(myPos.lat, myPos.lng, blip.lat, blip.lng) > fogRadiusM
      ) {
        return;
      }
      const pingIcon = L.divIcon({
        className: 'baliza-radar-blip',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
          <div style="width:18px;height:18px;border-radius:9999px;background:#E11D48;border:3px solid #ffffff;box-shadow:0 0 0 6px rgba(225,29,72,0.35);"></div>
          <span style="margin-top:3px;padding:1px 6px;border-radius:9999px;background:#E11D48;color:#fff;font-size:10px;font-weight:700;white-space:nowrap;">Radar: ${escapeHtml(blip.name)}</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([blip.lat, blip.lng], { icon: pingIcon, interactive: false }).addTo(radarGroup);
    });
  }, [radarBlips, radarEnabled, myRole, isSpectator, fogEnabled, fogRadiusM, myPos]);

  // Dibujar otros jugadores visibles y señuelos activos
  useEffect(() => {
    const othersGroup = othersLayerRef.current;
    if (!othersGroup) return;
    othersGroup.clearLayers();

    const now = Date.now();
    const activeCloaks = match?.activeCloaks || {};
    const isClassicHintActive = Boolean(
      classicHintsEnabled && isHuntPhase && classicHintRevealUntilMs > now
    );

    const maxStaleMs = isSpectator ? 60000 : 35000;

    players.forEach((p) => {
      if (p.id === currentPlayerId) return;
      if (caughtMap[p.id]) return;
      const loc = otherLocations[p.id];
      if (!loc) return;

      const otherRole = match?.roles?.[p.id] ?? 'hider';
      const cloakUntil = activeCloaks[p.id] ? new Date(activeCloaks[p.id]).getTime() : 0;
      const isCloaked = otherRole === 'hider' && cloakUntil > syncedNowMs;

      const isLocOff =
        locationGuardEnabled &&
        (peerLocationStatuses[p.id] === 'disabled' || Boolean(loc.locationDisabled));
      if (!isLocOff && now - loc.updatedAt > maxStaleMs) return;

      const distToOtherM = myPos
        ? distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng)
        : null;
      const isCampExposed = Boolean(antiCampEnabled && loc.campExposed);
      const isRlglExposed = Boolean(redLightGreenLightEnabled && loc.rlglExposed);
      const isClassicHintRevealed = Boolean(
        !isCloaked &&
          isClassicHintActive &&
          (otherRole === 'hider' ||
            (classicHintsIncludeSeeker && otherRole === 'seeker'))
      );

      const isSpeedExposed = Boolean(fogEnabled && (loc.speedMps ?? 0) >= 2.8);

      if (
        !shouldPlayerBeVisibleOnMap({
          isSpectator,
          myRole,
          otherRole,
          hidersCanSeeSeekers,
          seekersCanSeeHiders,
          hidersCanSeeHiders: Boolean(room.rules.hidersCanSeeHiders),
          isPhotoChallengeActive: isPhotoWindowOrReview,
          stormExposed: Boolean(loc.stormExposed),
          isLocOff,
          isCampExposed: isCampExposed || isRlglExposed,
          isClassicHintRevealed,
          isSpeedExposed,
          fogEnabled,
          distanceToOtherM: distToOtherM,
          fogRadiusM,
        })
      ) {
        return;
      }

      const allowedByRule =
        isSpectator ||
        (myRole === 'seeker' && otherRole === 'seeker') ||
        (myRole === 'hider' &&
          otherRole === 'hider' &&
          Boolean(room.rules.hidersCanSeeHiders)) ||
        (isPhotoWindowOrReview && otherRole === 'seeker') ||
        (myRole === 'hider' && otherRole === 'seeker' && hidersCanSeeSeekers) ||
        (myRole === 'seeker' && otherRole === 'hider' && seekersCanSeeHiders);

      const isFollowedBySpectator = isSpectator && spectatorFollowId === p.id;
      const borderColor = isLocOff
        ? '#DC2626'
        : isRlglExposed
        ? '#E11D48'
        : isCampExposed
        ? '#D97706'
        : loc.stormExposed
        ? '#7C3AED'
        : isSpeedExposed
        ? '#06B6D4'
        : !allowedByRule && isClassicHintRevealed
        ? otherRole === 'seeker'
          ? '#E11D48'
          : '#0284C7'
        : otherRole === 'seeker'
        ? '#E11D48'
        : '#047857';

      const badgeLabel = escapeHtml(
        isLocOff
          ? `${p.name} · GPS apagado`
          : isSpectator
          ? `${otherRole === 'seeker' ? '👁️' : isCloaked ? '🫥' : '🛡️'} ${p.name}${
              loc.stormExposed
                ? ' · Tormenta'
                : isRlglExposed
                ? ' · Luz Roja'
                : isCampExposed
                ? ' · Quieto'
                : ''
            }`
          : isRlglExposed
          ? `🔴 ${p.name} · Luz Roja`
          : isCampExposed
          ? `${p.name} · Quieto`
          : loc.stormExposed
          ? '¡En tormenta!'
          : isSpeedExposed
          ? `⚡ ${p.name} corriendo`
          : !allowedByRule && isClassicHintRevealed
          ? otherRole === 'seeker'
            ? '🧭 Buscador'
            : `🧭 ${p.name}`
          : otherRole === 'seeker'
          ? `Buscador · ${p.name}`
          : p.name
      );
      const safeEmoji = escapeHtml(p.emoji);
      const safePhoto = sanitizeAvatarPhoto(
        effectivePlayerCosmetics[p.id]?.avatarPhoto
      );
      const markerContent = safePhoto
        ? `<img src="${escapeHtml(safePhoto)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />`
        : safeEmoji;
      const followRing = isFollowedBySpectator
        ? 'box-shadow:0 0 0 4px rgba(245,158,11,0.75), 0 3px 10px rgba(15,23,42,0.35);'
        : 'box-shadow:0 3px 10px rgba(15,23,42,0.3);';

      const icon = L.divIcon({
        className: 'baliza-other-player-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);">
          <div style="display:flex;align-items:center;justify-content:center;overflow:hidden;width:36px;height:36px;border-radius:9999px;background:#ffffff;border:3px solid ${borderColor};${followRing}font-size:18px;">${markerContent}</div>
          <span style="margin-top:3px;padding:1px 6px;border-radius:9999px;background:${borderColor};color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.25);">${badgeLabel}</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      const marker = L.marker([loc.lat, loc.lng], {
        icon,
        interactive: isSpectator,
      }).addTo(othersGroup);
      if (isSpectator) {
        marker.on('click', () => {
          setSpectatorFollowId((prev) => (prev === p.id ? null : p.id));
          mapRef.current?.panTo([loc.lat, loc.lng], { animate: true });
        });
      }
    });

    // Señuelos activos desplegados por fugitivos
    if (isHuntPhase) {
      const activeDecoys = (match?.activeDecoys || []).filter(
        (d) => new Date(d.expiresAt).getTime() > syncedNowMs
      );
      activeDecoys.forEach((decoy) => {
        const distToDecoyM = myPos
          ? distanceMeters(myPos.lat, myPos.lng, decoy.lat, decoy.lng)
          : null;
        const isOwner = decoy.ownerPlayerId === currentPlayerId;
        if (
          !shouldDecoyBeVisibleOnMap({
            isSpectator,
            myRole,
            isOwner,
            fogEnabled,
            distanceToDecoyM: distToDecoyM,
            fogRadiusM,
          })
        ) {
          return;
        }

        const decoyColor = isOwner || isSpectator ? '#7C3AED' : '#0284C7';
        const decoyBadge = isSpectator
          ? `🎭 Señuelo (${escapeHtml(decoy.label)})`
          : isOwner
          ? '🎭 Señuelo activo'
          : `🧭 ${escapeHtml(decoy.label)}`;
        const decoyEmoji = isOwner || isSpectator ? '🎭' : '🏃';

        const icon = L.divIcon({
          className: 'baliza-decoy-marker',
          html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);opacity:${isOwner ? '0.85' : '1'};">
            <div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:9999px;background:#ffffff;border:3px dashed ${decoyColor};box-shadow:0 3px 10px rgba(15,23,42,0.3);font-size:18px;">${decoyEmoji}</div>
            <span style="margin-top:3px;padding:1px 6px;border-radius:9999px;background:${decoyColor};color:#ffffff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.25);">${decoyBadge}</span>
          </div>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        L.marker([decoy.lat, decoy.lng], { icon, interactive: false }).addTo(othersGroup);
      });
    }
  }, [
    players,
    otherLocations,
    currentPlayerId,
    match?.roles,
    match?.activeCloaks,
    match?.activeDecoys,
    syncedNowMs,
    myRole,
    isSpectator,
    spectatorFollowId,
    hidersCanSeeSeekers,
    seekersCanSeeHiders,
    room.rules.hidersCanSeeHiders,
    isPhotoWindowOrReview,
    caughtMap,
    locationGuardEnabled,
    peerLocationStatuses,
    fogEnabled,
    fogRadiusM,
    myPos,
    antiCampEnabled,
    redLightGreenLightEnabled,
    classicHintsEnabled,
    classicHintsIncludeSeeker,
    classicHintRevealUntilMs,
    isHuntPhase,
    nowMs,
    effectivePlayerCosmetics,
  ]);

  // Dibujar mi propia ubicación GPS (o calavera negra pixelada si estoy eliminado)
  useEffect(() => {
    const selfGroup = selfLayerRef.current;
    if (!selfGroup) return;
    selfGroup.clearLayers();
    if (!myPos) return;

    if (myCaughtRecord) {
      const skullIcon = L.divIcon({
        className: 'baliza-self-skull-marker',
        html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#000000;border:2px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.45);">${getPixelSkullSvgHtml(20)}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });

      L.marker([myPos.lat, myPos.lng], {
        icon: skullIcon,
        interactive: false,
      }).addTo(selfGroup);
      return;
    }

    const dotColor = myRole === 'seeker' ? '#E11D48' : '#059669';

    const selfIcon = L.divIcon({
      className: 'baliza-self-marker',
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:${dotColor};border:3px solid #ffffff;box-shadow:0 2px 8px rgba(15,23,42,0.45);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    L.marker([myPos.lat, myPos.lng], {
      icon: selfIcon,
      interactive: false,
    }).addTo(selfGroup);
  }, [myPos, myRole, myCaughtRecord]);

  const handleCenterMyGps = () => {
    setSpectatorFollowId(null);
    if (myPos && mapRef.current) {
      mapRef.current.setView([myPos.lat, myPos.lng], 14.5, { animate: true });
      return;
    }
    if (!isGeolocationSupported() || !mapRef.current) return;
    void getReliableCurrentPosition({
      highAccuracyTimeoutMs: 4500,
      fallbackTimeoutMs: 7500,
      maximumAgeMs: 25000,
    })
      .then((pos) => {
        notifyLocationGuardActive();
        setGpsError(null);
        void onRecheckLocation?.();
        const filtered = applyFilteredGpsFix(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          pos.timestamp || Date.now()
        );
        const target = filtered ?? {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        mapRef.current?.setView([target.lat, target.lng], 14.5, { animate: true });
      })
      .catch((err: unknown) => {
        const failure = err as Partial<GeolocationFailure> | undefined;
        setGpsError(failure?.message || 'No pudimos obtener tu ubicación GPS.');
      });
  };

  const handleRetryGps = () => {
    if (!isGeolocationSupported()) return;
    void getReliableCurrentPosition({
      highAccuracyTimeoutMs: 4500,
      fallbackTimeoutMs: 7500,
      maximumAgeMs: 20000,
    })
      .then((pos) => {
        notifyLocationGuardActive();
        setGpsError(null);
        void onRecheckLocation?.();
        applyFilteredGpsFix(
          pos.coords.latitude,
          pos.coords.longitude,
          pos.coords.accuracy,
          pos.timestamp || Date.now()
        );
      })
      .catch((err: unknown) => {
        const failure = err as Partial<GeolocationFailure> | undefined;
        setGpsError(failure?.message || 'No pudimos obtener tu ubicación GPS.');
        void onRecheckLocation?.();
      });
  };

  const handleCenterZone = () => {
    setSpectatorFollowId(null);
    const map = mapRef.current;
    if (!map) return;
    fitZonePanoramic(
      map,
      snapshot.currentLat,
      snapshot.currentLng,
      snapshot.currentRadius,
      true
    );
  };

  const handleZoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    map.setZoom(map.getZoom() + delta);
  };

  const handleToggleJoystick = () => {
    if (!allowTestJoystick) return;
    if (!canSpectatorPerformAction('joystick', { isSpectator, sandboxUnlocked })) {
      return;
    }
    setJoystickActive((prev) => {
      const next = !prev;
      if (next) {
        setGpsError(null);
        const seedLat =
          myPosRef.current?.lat ?? activeZones[0]?.lat ?? VALENCIA_CENTER.lat;
        const seedLng =
          myPosRef.current?.lng ?? activeZones[0]?.lng ?? VALENCIA_CENTER.lng;
        if (!myPosRef.current) {
          setMyPos({ lat: seedLat, lng: seedLng, accuracy: 3 });
        }
        mapRef.current?.setView([seedLat, seedLng], 14.5, { animate: true });
      } else {
        gpsFilterRef.current = createGpsFilterState();
        setGpsRejectedJumps(0);
        if (isGeolocationSupported()) {
          void getReliableCurrentPosition({
            highAccuracyTimeoutMs: 4500,
            fallbackTimeoutMs: 7000,
            maximumAgeMs: 15000,
          })
            .then((pos) => {
              notifyLocationGuardActive();
              setGpsError(null);
              applyFilteredGpsFix(
                pos.coords.latitude,
                pos.coords.longitude,
                pos.coords.accuracy,
                pos.timestamp || Date.now()
              );
            })
            .catch(() => {});
        }
      }
      return next;
    });
  };

  const handleJoystickMove = (
    dx: number,
    dy: number,
    speedMps: number,
    dtSec: number
  ) => {
    const base = myPosRef.current ?? {
      lat: activeZones[0]?.lat ?? VALENCIA_CENTER.lat,
      lng: activeZones[0]?.lng ?? VALENCIA_CENTER.lng,
      accuracy: 3,
    };
    const eastMeters = dx * speedMps * dtSec;
    const northMeters = dy * speedMps * dtSec;
    const dLat = northMeters / 111320;
    const cosLat = Math.max(0.15, Math.cos((base.lat * Math.PI) / 180));
    const dLng = eastMeters / (111320 * cosLat);
    const nextLat = Math.max(-85, Math.min(85, base.lat + dLat));
    const nextLng = base.lng + dLng;

    setMyPos({ lat: nextLat, lng: nextLng, accuracy: 3 });
    if (joystickFollowMap && mapRef.current) {
      mapRef.current.panTo([nextLat, nextLng], { animate: false });
    }
  };

  const recapRoutes = useMemo<Record<string, PlayerRecapRoute>>(() => {
    const result: Record<string, PlayerRecapRoute> = {};
    players.forEach((p) => {
      const rec = fullPathHistoryRef.current[p.id];
      result[p.id] = {
        playerId: p.id,
        points: rec?.points ? [...rec.points] : [],
        totalMeters: rec?.totalMeters ?? 0,
      };
    });
    return result;
  }, [players, recapVersion, matchWinner]);

  const recapMatchDurationSec = useMemo(() => {
    const endedMs = match?.endedAt
      ? new Date(match.endedAt).getTime()
      : syncedNowMs;
    if (Number.isNaN(endedMs)) return Math.max(10, hideTimeSec + huntElapsedSec);
    return Math.max(10, (endedMs - rouletteEndMs) / 1000);
  }, [match?.endedAt, rouletteEndMs, syncedNowMs, hideTimeSec, huntElapsedSec]);

  const handleCatchPlayer = async (
    targetId: string,
    byId: string | 'storm'
  ) => {
    if (!canSpectatorPerformAction('capture', { isSpectator, sandboxUnlocked })) {
      return;
    }
    unlockRetroAudio();
    setBusyCatchId(targetId);
    try {
      await onMarkCaught(targetId, byId);
      setConfirmCatchId(null);
    } finally {
      setBusyCatchId(null);
    }
  };

  const handleUndo = async (targetId: string) => {
    if (
      !canSpectatorPerformAction('undo_elimination', {
        isSpectator,
        isSelf: targetId === currentPlayerId,
        sandboxUnlocked,
      })
    ) {
      return;
    }
    setBusyCatchId(targetId);
    try {
      await onUndoCaught(targetId);
    } finally {
      setBusyCatchId(null);
    }
  };

  const handleConfirmEnd = async () => {
    setBusyAction(true);
    try {
      await onEndMatch();
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmLeave = async () => {
    setBusyAction(true);
    try {
      await onLeaveRoom();
    } finally {
      setBusyAction(false);
    }
  };

  const phaseTimeline = useMemo(() => {
    let cursor = 0;
    return activeZones.map((zone, idx) => {
      const waitStart = cursor;
      const waitEnd = waitStart + zone.waitTimeSec;
      const next = activeZones[idx + 1] || null;
      const shrinkEnd = next ? waitEnd + next.shrinkTimeSec : waitEnd;
      cursor = shrinkEnd;
      return {
        zone,
        idx,
        waitStart,
        waitEnd,
        shrinkEnd,
        hasNext: Boolean(next),
      };
    });
  }, [activeZones]);

  interface MatchHistoryEvent {
    id: string;
    atMs: number;
    kind:
      | 'phase'
      | 'storm'
      | 'elimination'
      | 'infection'
      | 'beacon'
      | 'drop'
      | 'photo'
      | 'winner';
    title: string;
    detail?: string;
  }

  const matchEvents = useMemo<MatchHistoryEvent[]>(() => {
    if (!hasMatchStarted) return [];
    const list: MatchHistoryEvent[] = [];

    list.push({
      id: 'match-start',
      atMs: startMs,
      kind: 'phase',
      title: 'Partida iniciada',
      detail:
        rouletteDurationMs > 0
          ? 'Sorteo de buscadores en marcha.'
          : 'Comienza la fase para esconderse.',
    });

    if (isHuntPhase) {
      list.push({
        id: 'hunt-start',
        atMs: huntStartMs,
        kind: 'phase',
        title: '¡Empieza la búsqueda!',
        detail: 'Los buscadores ya pueden salir a cazar.',
      });
    }

    phaseTimeline.forEach((step) => {
      if (!step.hasNext) return;
      const nextZone = activeZones[step.idx + 1];
      if (!nextZone) return;

      if (huntElapsedSec >= step.waitEnd) {
        list.push({
          id: `zone-closing-${step.idx}`,
          atMs: huntStartMs + step.waitEnd * 1000,
          kind: 'storm',
          title: `La zona ${step.idx + 1} empezó a cerrarse`,
          detail: `Reduciéndose hacia Zona ${step.idx + 2} (${formatRadius(
            nextZone.radius
          )}).`,
        });
      }

      if (huntElapsedSec >= step.shrinkEnd) {
        list.push({
          id: `zone-closed-${step.idx}`,
          atMs: huntStartMs + step.shrinkEnd * 1000,
          kind: 'storm',
          title: `La zona ${step.idx + 1} se ha cerrado`,
          detail:
            step.idx + 1 === activeZones.length - 1
              ? `Zona final activa (${formatRadius(nextZone.radius)}).`
              : `Nueva zona segura activa (${formatRadius(nextZone.radius)}).`,
        });
      }
    });

    if (extractionBeacon && isHuntPhase && huntElapsedSec >= extractionBeacon.unlockAtSec) {
      list.push({
        id: 'beacon-unlocked',
        atMs: huntStartMs + extractionBeacon.unlockAtSec * 1000,
        kind: 'beacon',
        title: 'Baliza de extracción desbloqueada',
        detail: 'Los fugitivos ya pueden acudir al punto verde para escapar.',
      });
    }

    if (extractionBeacon?.activatedAt) {
      const activatorName =
        players.find((p) => p.id === extractionBeacon.activatedByPlayerId)?.name ||
        'Un fugitivo';
      const activatedMs = new Date(extractionBeacon.activatedAt).getTime();
      if (!Number.isNaN(activatedMs)) {
        list.push({
          id: 'beacon-activated',
          atMs: activatedMs,
          kind: 'beacon',
          title: `${activatorName} activó la baliza`,
          detail: 'Extracción completada.',
        });
      }
    }

    if (photoChallenge?.startedAt) {
      const photoMs = new Date(photoChallenge.startedAt).getTime();
      if (!Number.isNaN(photoMs)) {
        list.push({
          id: `photo-${photoChallenge.id}`,
          atMs: photoMs,
          kind: 'photo',
          title: `Reto foto lanzado (${photoChallenge.windowSec} s)`,
          detail: 'Los fugitivos debían hacerse una foto con el cazador.',
        });
      }
    }

    Object.entries(caughtMap).forEach(([targetId, rec]) => {
      const targetName =
        players.find((p) => p.id === targetId)?.name || 'Un jugador';
      const parsedAt = new Date(rec.at).getTime();
      const atMs = Number.isNaN(parsedAt) ? syncedNowMs : parsedAt;

      let title = `${targetName} fue eliminado`;
      let detail = 'Eliminado durante la ronda.';

      if (rec.byPlayerId === 'late_join') {
        title = `${targetName} entró como espectador`;
        detail = 'Se unió cuando la partida ya estaba en marcha.';
      } else if (rec.byPlayerId === 'storm') {
        title = `${targetName} fue eliminado por la tormenta`;
        detail = 'Pasó demasiado tiempo fuera de la zona segura.';
      } else if (rec.byPlayerId === 'anticheat') {
        title = `${targetName} fue eliminado`;
        detail = 'Desactivó la ubicación GPS durante la partida.';
      } else if (rec.byPlayerId === 'photo') {
        title = `${targetName} fue eliminado`;
        detail = 'No completó el reto foto a tiempo.';
      } else if (rec.byPlayerId === 'camp') {
        title = `${targetName} fue eliminado`;
        detail = 'Se quedó quieto demasiado tiempo.';
      } else if (rec.byPlayerId === 'red_light') {
        title = `${targetName} fue eliminado`;
        detail = 'Se movió durante Luz Roja.';
      } else {
        const hunterName =
          players.find((p) => p.id === rec.byPlayerId)?.name || 'Un buscador';
        title = `${targetName} fue eliminado por ${hunterName}`;
        detail = 'Capturado en la caza.';
      }

      list.push({
        id: `elim-${targetId}-${rec.at}`,
        atMs,
        kind: 'elimination',
        title,
        detail,
      });
    });

    Object.entries(infectedMap).forEach(([targetId, rec]) => {
      const targetName =
        players.find((p) => p.id === targetId)?.name || 'Un jugador';
      const hunterName =
        players.find((p) => p.id === rec.byPlayerId)?.name || 'Un buscador';
      const parsedAt = new Date(rec.at).getTime();
      const atMs = Number.isNaN(parsedAt) ? syncedNowMs : parsedAt;

      list.push({
        id: `inf-${targetId}-${rec.at}`,
        atMs,
        kind: 'infection',
        title: `${targetName} fue infectado por ${hunterName}`,
        detail: 'Pasó al bando de los buscadores.',
      });
    });

    supplyDrops.forEach((drop) => {
      const spawnedMs = new Date(drop.spawnedAt).getTime();
      if (!Number.isNaN(spawnedMs)) {
        list.push({
          id: `drop-spawn-${drop.id}`,
          atMs: spawnedMs,
          kind: 'drop',
          title: 'Drop lanzado en zona accesible',
          detail:
            drop.rewardKind === 'ability_charge'
              ? 'Contiene +1 uso de habilidad.'
              : 'Recompensa pendiente de definir.',
        });
      }
      if (drop.collectedByPlayerId && drop.collectedAt) {
        const pickedMs = new Date(drop.collectedAt).getTime();
        const pickerName =
          players.find((p) => p.id === drop.collectedByPlayerId)?.name ||
          'Un jugador';
        if (!Number.isNaN(pickedMs)) {
          list.push({
            id: `drop-pick-${drop.id}`,
            atMs: pickedMs,
            kind: 'drop',
            title: `${pickerName} recogió un drop`,
            detail:
              drop.rewardKind === 'ability_charge'
                ? 'Ganó +1 uso extra de habilidad.'
                : 'Caja misteriosa recogida.',
          });
        }
      }
    });

    if (matchWinner) {
      const endedMs = match?.endedAt ? new Date(match.endedAt).getTime() : NaN;
      list.push({
        id: `winner-${matchWinner}`,
        atMs: Number.isNaN(endedMs) ? syncedNowMs : endedMs,
        kind: 'winner',
        title:
          matchWinner === 'hiders'
            ? '¡Ganan los Fugitivos!'
            : '¡Ganan los Buscadores!',
        detail:
          matchWinReason === 'beacon_extracted'
            ? 'Se activó la baliza de extracción.'
            : matchWinReason === 'time_expired'
            ? 'Se agotó el tiempo de la partida.'
            : infectionModeEnabled
            ? 'Todos los fugitivos fueron infectados o eliminados.'
            : 'Todos los fugitivos fueron eliminados.',
      });
    }

    return list.sort((a, b) => b.atMs - a.atMs);
  }, [
    hasMatchStarted,
    startMs,
    rouletteDurationMs,
    isHuntPhase,
    huntStartMs,
    phaseTimeline,
    activeZones,
    huntElapsedSec,
    extractionBeacon,
    photoChallenge,
    caughtMap,
    infectedMap,
    infectionModeEnabled,
    supplyDrops,
    players,
    syncedNowMs,
    matchWinner,
    matchWinReason,
    match?.endedAt,
  ]);

  useEffect(() => {
    if (showEventsModal) {
      setSeenEventsCount(matchEvents.length);
    }
  }, [showEventsModal, matchEvents.length]);

  const unreadEventsCount = showEventsModal
    ? 0
    : Math.max(0, matchEvents.length - seenEventsCount);

  const allHidersCaught = hadAnyHiders && hiderStats.activeHiders === 0;

  const eliminationCauseLabel = useMemo(() => {
    if (!myCaughtRecord) return '';
    if (myCaughtRecord.byPlayerId === 'late_join') {
      return 'MODO ESPECTADOR · PARTIDA EN CURSO';
    }
    if (myCaughtRecord.byPlayerId === 'storm') {
      return 'ELIMINADO POR LA TORMENTA';
    }
    if (myCaughtRecord.byPlayerId === 'anticheat') {
      return 'ELIMINADO · UBICACIÓN DESACTIVADA';
    }
    if (myCaughtRecord.byPlayerId === 'photo') {
      return 'ELIMINADO · SIN FOTO CON EL CAZADOR';
    }
    if (myCaughtRecord.byPlayerId === 'camp') {
      return 'ELIMINADO · QUIETUD EXCEDIDA';
    }
    if (myCaughtRecord.byPlayerId === 'red_light') {
      return 'ELIMINADO · SE MOVIÓ EN LUZ ROJA';
    }
    const hunterName =
      players.find((p) => p.id === myCaughtRecord.byPlayerId)?.name ||
      'BUSCADOR';
    return `PILLADO POR ${hunterName.toUpperCase()}`;
  }, [myCaughtRecord, players]);

  const infectionCauseLabel = useMemo(() => {
    if (!myInfectedRecord) return '';
    const hunterName =
      players.find((p) => p.id === myInfectedRecord.byPlayerId)?.name ||
      'BUSCADOR';
    return `INFECTADO POR ${hunterName.toUpperCase()}`;
  }, [myInfectedRecord, players]);

  const handleCloseEliminationOverlay = () => {
    if (myCaughtRecord) {
      const seenKey = `baliza_elim_seen_${room.id}_${currentPlayerId}_${myCaughtRecord.at}`;
      shownEliminationKeysRef.current.add(seenKey);
      safeSessionSet(seenKey, '1');
    }
    setShowEliminationOverlay(false);
  };

  const handleCloseInfectionOverlay = () => {
    if (myInfectedRecord) {
      const seenKey = `baliza_inf_seen_${room.id}_${currentPlayerId}_${myInfectedRecord.at}`;
      shownInfectionKeysRef.current.add(seenKey);
      safeSessionSet(seenKey, '1');
    }
    setShowInfectionOverlay(false);
  };

  // Simulación local de bots en el mapa (solo activa en Modo Test Secreto sin DB)
  const botPlayerIds = useMemo(
    () => players.filter((p) => isBotPlayerId(p.id)).map((p) => p.id),
    [players]
  );
  const botPlayerIdsKey = botPlayerIds.join(',');

  isHuntPhaseRef.current = isHuntPhase;
  isBeaconUnlockedRef.current = isBeaconUnlocked;

  const streetGraphAnchorLat = activeZones[0]?.lat ?? VALENCIA_CENTER.lat;
  const streetGraphAnchorLng = activeZones[0]?.lng ?? VALENCIA_CENTER.lng;
  const streetGraphAnchorRadius = activeZones[0]?.radius ?? 600;
  const hasSandboxBots = sandboxUnlocked && botPlayerIds.length > 0;
  const needsStreetGraph = hasSandboxBots || (supplyDropsEnabled && isHost);

  useEffect(() => {
    if (!needsStreetGraph) return;
    let cancelled = false;
    let retryTimer: number | null = null;
    let fallbackTimer: number | null = null;
    let attempt = 0;

    const zoneKey = `${streetGraphAnchorLat.toFixed(3)}:${streetGraphAnchorLng.toFixed(
      3
    )}:${Math.round(streetGraphAnchorRadius / 100)}`;

    if (botStreetGraphZoneKeyRef.current !== zoneKey) {
      botStreetGraphZoneKeyRef.current = zoneKey;
      botStreetGraphRef.current = null;
    }

    const applyStreetGraph = (graph: StreetGraph) => {
      botStreetGraphRef.current = graph;
      const snappedVectors: Record<string, BotMotionVector> = {};
      Object.entries(botVectorsRef.current).forEach(([id, vec]) => {
        const snapped = snapToStreet(graph, vec.lat, vec.lng);
        snappedVectors[id] = snapped
          ? {
              ...vec,
              lat: snapped.lat,
              lng: snapped.lng,
              routeNodeIds: [],
              routeTargetId: undefined,
              recentNodeIds: [snapped.nearestNodeId],
              replanAtMs: 0,
            }
          : vec;
      });
      botVectorsRef.current = snappedVectors;
    };

    const loadGraph = () => {
      if (cancelled) return;
      if (botStreetGraphRef.current && !botStreetGraphRef.current.isSynthetic) {
        return;
      }
      void fetchStreetGraphForZone(
        streetGraphAnchorLat,
        streetGraphAnchorLng,
        streetGraphAnchorRadius
      ).then((graph) => {
        if (cancelled) return;
        if (graph) {
          if (fallbackTimer !== null) {
            window.clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
          applyStreetGraph(graph);
          return;
        }
        if (!botStreetGraphRef.current) {
          applyStreetGraph(
            buildSyntheticStreetGrid(
              streetGraphAnchorLat,
              streetGraphAnchorLng,
              streetGraphAnchorRadius
            )
          );
        }
        attempt++;
        if (attempt < 6) {
          const delayMs = Math.min(14000, 3500 * attempt);
          retryTimer = window.setTimeout(loadGraph, delayMs);
        }
      });
    };

    // Si Overpass tarda más de 2.2s mientras carga el mapa, activar malla urbana provisional
    // para que los bots no queden congelados y sustituirla por OSM real en cuanto responda.
    fallbackTimer = window.setTimeout(() => {
      fallbackTimer = null;
      if (cancelled || botStreetGraphRef.current) return;
      applyStreetGraph(
        buildSyntheticStreetGrid(
          streetGraphAnchorLat,
          streetGraphAnchorLng,
          streetGraphAnchorRadius
        )
      );
    }, 2200);

    const handleOnlineRetry = () => {
      if (!botStreetGraphRef.current || botStreetGraphRef.current.isSynthetic) {
        attempt = 0;
        loadGraph();
      }
    };

    loadGraph();
    window.addEventListener('online', handleOnlineRetry);

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      window.removeEventListener('online', handleOnlineRetry);
    };
  }, [
    needsStreetGraph,
    streetGraphAnchorLat,
    streetGraphAnchorLng,
    streetGraphAnchorRadius,
  ]);

  useEffect(() => {
    if (!sandboxUnlocked || botPlayerIds.length === 0) return;

    // Si estamos en escritorio sin GPS real, inicializar posición virtual en el centro de la zona
    if (!myPosRef.current) {
      const seedSnap = snapshotRef.current;
      const seedLat = activeZonesRef.current[0]?.lat ?? seedSnap.currentLat ?? VALENCIA_CENTER.lat;
      const seedLng = activeZonesRef.current[0]?.lng ?? seedSnap.currentLng ?? VALENCIA_CENTER.lng;
      setGpsError(null);
      setMyPos({ lat: seedLat, lng: seedLng, accuracy: 3 });
      setJoystickActive(true);
    }

    const tickBots = (nearAnchor = false) => {
      const activeBotIds = botPlayerIds.filter((id) => !caughtMapRef.current[id]);
      if (activeBotIds.length === 0) return;

      const realNow = Date.now();
      const { dtSec, shouldSkip } = computeBotTickDeltaSec(
        lastBotTickAtRef.current,
        realNow
      );
      if (!nearAnchor && shouldSkip) return;
      lastBotTickAtRef.current = realNow;

      const snapNow = snapshotRef.current;
      const anchor = myPosRef.current ?? {
        lat: snapNow.currentLat,
        lng: snapNow.currentLng,
      };
      const syncedNow = realNow + clockOffsetRef.current;
      const { nextVectors, payloads } = stepBotVectors(
        activeBotIds,
        botVectorsRef.current,
        anchor,
        { lat: snapNow.currentLat, lng: snapNow.currentLng },
        snapNow.currentRadius,
        dtSec,
        nearAnchor,
        {
          roles: rolesRef.current,
          caughtMap: caughtMapRef.current,
          activeCloaks: activeCloaksRef.current,
          activeDecoys: activeDecoysRef.current,
          humanPos: myPosRef.current
            ? {
                id: currentPlayerId,
                lat: myPosRef.current.lat,
                lng: myPosRef.current.lng,
                isStill: isMyStealthStillRef.current,
                cloakActive: isMyCloakActiveRef.current,
              }
            : null,
          extractionBeacon: extractionBeaconRef.current,
          beaconUnlocked: isBeaconUnlockedRef.current,
          activeSupplyDrops: activeSupplyDropsRef.current,
          redLightPhase: redLightGreenLightEnabled ? rlglPhaseRef.current : null,
          streetGraph: botStreetGraphRef.current,
          requireStreetGraph: true,
          isHuntPhase: isHuntPhaseRef.current,
          nowMs: syncedNow,
        }
      );
      botVectorsRef.current = nextVectors;

      const mergedLocations: Record<string, PlayerLocationPayload> = {
        ...otherLocationsRef.current,
      };
      payloads.forEach((pl) => {
        mergedLocations[pl.playerId] = pl;
      });
      setOtherLocations(mergedLocations);

      if (canRecordRecapRef.current) {
        const tSec =
          (realNow + clockOffsetRef.current - recapAnchorMsRef.current) / 1000;
        payloads.forEach((pl) => {
          const hidden = computeIsPlayerHidden(pl.playerId, pl.lat, pl.lng);
          recordRecapPoint(pl.playerId, pl.lat, pl.lng, tSec, hidden);
        });
      }

      if (trailEnabledRef.current) {
        const cutoff = realNow - trailDurationSecRef.current * 1000;
        let updatedTrail = false;
        payloads.forEach((pl) => {
          const list = trailHistoryRef.current[pl.playerId] || [];
          const last = list[list.length - 1];
          if (!last || distanceMeters(last.lat, last.lng, pl.lat, pl.lng) >= 4) {
            trailHistoryRef.current[pl.playerId] = [
              ...list.filter((pt) => pt.at >= cutoff),
              { lat: pl.lat, lng: pl.lng, at: realNow },
            ].slice(-90);
            updatedTrail = true;
          }
        });
        if (updatedTrail) setTrailVersion((v) => v + 1);
      }

      // Recogida automática de Drops por bots cercanos
      if (
        supplyDropsEnabled &&
        isHuntPhaseRef.current &&
        !matchWinnerRef.current &&
        onCollectSupplyDrop &&
        activeSupplyDropsRef.current.length > 0
      ) {
        for (const drop of activeSupplyDropsRef.current) {
          if (collectingDropIdsRef.current.has(drop.id)) continue;
          const picker = payloads.find(
            (pl) => distanceMeters(pl.lat, pl.lng, drop.lat, drop.lng) <= drop.radiusM
          );
          if (picker) {
            collectingDropIdsRef.current.add(drop.id);
            void onCollectSupplyDrop(drop.id, picker.playerId).then((ok) => {
              if (!ok) {
                collectingDropIdsRef.current.delete(drop.id);
              }
            });
            break;
          }
        }
      }

      // Captura / infección automática por parte de bots buscadores
      if (
        sandboxBotsAutoPlay &&
        isHuntPhaseRef.current &&
        !matchWinnerRef.current &&
        huntElapsedSecRef.current >= 3.5 &&
        realNow - botStartAtMsRef.current > 3500 &&
        realNow - lastNearAnchorAtRef.current > 3000 &&
        realNow - lastBotCaptureAtRef.current > 4500
      ) {
        const autoHit = findBotAutoCapture({
          players: playersRef.current,
          roles: rolesRef.current,
          caughtMap: caughtMapRef.current,
          locations: mergedLocations,
          humanPlayer: myPosRef.current
            ? {
                id: currentPlayerId,
                lat: myPosRef.current.lat,
                lng: myPosRef.current.lng,
              }
            : null,
          captureRadiusM: 16,
        });
        if (autoHit) {
          lastBotCaptureAtRef.current = realNow;
          void onMarkCaught(autoHit.targetId, autoHit.seekerBotId);
          if (chatAllowedRef.current) {
            const msgPick = pickBotChatMessage({
              players: playersRef.current,
              roles: rolesRef.current,
              caughtMap: caughtMapRef.current,
              infectedMap: infectedMapRef.current,
              eventHint: 'catch',
              actorBotId: autoHit.seekerBotId,
              forceAllChannel: true,
            });
            if (msgPick) {
              void sendRoomChatMessage({
                roomId: room.id,
                roomCode: room.code,
                senderPlayerId: msgPick.bot.id,
                senderName: msgPick.bot.name,
                senderEmoji: msgPick.bot.emoji,
                senderRole: msgPick.role,
                channel: msgPick.channel,
                text: msgPick.text,
                forceLocal: true,
              });
            }
          }
        }
      }
    };

    tickBots(Object.keys(botVectorsRef.current).length === 0);
    if (!sandboxBotsMoving || matchWinner) return;

    const timer = window.setInterval(() => {
      tickBots(false);
    }, 1100);
    return () => window.clearInterval(timer);
  }, [
    sandboxUnlocked,
    sandboxBotsMoving,
    sandboxBotsAutoPlay,
    botPlayerIdsKey,
    matchWinner,
    currentPlayerId,
    room.id,
    room.code,
  ]);

  // Chat y habilidades autónomas de los bots durante la partida en Sandbox
  useEffect(() => {
    if (
      !sandboxUnlocked ||
      !sandboxBotsAutoPlay ||
      botPlayerIds.length === 0 ||
      !hasMatchStarted ||
      isRoulettePhase ||
      matchWinner
    ) {
      return;
    }

    const chatTimer = window.setInterval(() => {
      if (!chatAllowed || matchWinnerRef.current) return;
      const msgPick = pickBotChatMessage({
        players: playersRef.current,
        roles: rolesRef.current,
        caughtMap: caughtMapRef.current,
        infectedMap: infectedMapRef.current,
        eventHint: Math.random() < 0.15 && isBeaconUnlocked ? 'beacon' : 'chatter',
      });
      if (!msgPick) return;
      void sendRoomChatMessage({
        roomId: room.id,
        roomCode: room.code,
        senderPlayerId: msgPick.bot.id,
        senderName: msgPick.bot.name,
        senderEmoji: msgPick.bot.emoji,
        senderRole: msgPick.role,
        channel: msgPick.channel,
        text: msgPick.text,
        forceLocal: true,
      });
    }, 11000);

    const abilityTimer = window.setInterval(() => {
      if (
        !abilitiesEnabled ||
        !isHuntPhaseRef.current ||
        matchWinnerRef.current ||
        !onActivateAbility
      ) {
        return;
      }
      const pick = pickBotAbilityAction({
        players: playersRef.current,
        roles: rolesRef.current,
        caughtMap: caughtMapRef.current,
        abilityUses: abilityUsesRef.current,
        abilitiesMax,
        abilitiesBaseMax,
        dropBonusChargesBy: dropBonusChargesByRef.current,
      });
      if (!pick) return;
      const botLoc =
        botVectorsRef.current[pick.botId] || otherLocationsRef.current[pick.botId];
      const coords = botLoc
        ? { lat: botLoc.lat, lng: botLoc.lng }
        : { lat: snapshot.currentLat, lng: snapshot.currentLng };
      void onActivateAbility(pick.kind, coords, pick.botId).then((ok) => {
        if (!ok) return;
        const label =
          pick.kind === 'decoy'
            ? '🎭 soltó un señuelo'
            : pick.kind === 'cloak'
            ? '🫥 activó silencio de radar'
            : pick.kind === 'sonar'
            ? '📡 lanzó un sonar'
            : '⚡ activó rastreo rápido';
        triggerAbilityToast(`${pick.botName} ${label}`);
        if (chatAllowed && Math.random() < 0.5) {
          void sendRoomChatMessage({
            roomId: room.id,
            roomCode: room.code,
            senderPlayerId: pick.botId,
            senderName: pick.botName,
            senderEmoji:
              playersRef.current.find((p) => p.id === pick.botId)?.emoji || '🤖',
            senderRole: pick.role,
            channel: 'all',
            text:
              pick.role === 'seeker'
                ? '📡 ¡Habilidad de rastreo activada!'
                : '🎭 ¡Señuelo / sigilo activado!',
            forceLocal: true,
          });
        }
      });
    }, 13500);

    return () => {
      window.clearInterval(chatTimer);
      window.clearInterval(abilityTimer);
    };
  }, [
    sandboxUnlocked,
    sandboxBotsAutoPlay,
    botPlayerIds.length,
    hasMatchStarted,
    isRoulettePhase,
    matchWinner,
    chatAllowed,
    abilitiesEnabled,
    abilitiesMax,
    isBeaconUnlocked,
    room.id,
    room.code,
    snapshot.currentLat,
    snapshot.currentLng,
  ]);

  // Participación automática de los bots en el Reto Foto
  useEffect(() => {
    if (
      !sandboxUnlocked ||
      !sandboxBotsAutoPlay ||
      !isPhotoChallengeActive ||
      !photoChallenge
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      const botHiders = playersRef.current.filter(
        (p) =>
          isBotPlayerId(p.id) &&
          (rolesRef.current[p.id] ?? 'hider') === 'hider' &&
          !caughtMapRef.current[p.id]
      );
      botHiders.forEach((b, idx) => {
        if (!photoChallenge.completedBy?.[b.id]) {
          sendPhotoProofRef.current?.({
            challengeId: photoChallenge.id,
            playerId: b.id,
            playerName: b.name,
            dataUrl: '',
            at: new Date().toISOString(),
          });
          if (idx === 0) {
            void onSetPhotoChallengeStatus(
              photoChallenge.id,
              b.id,
              'submitted',
              undefined,
              b.name
            );
          }
        }
      });
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [
    sandboxUnlocked,
    sandboxBotsAutoPlay,
    isPhotoChallengeActive,
    photoChallenge?.id,
  ]);

  const handleBringBotsNearMe = () => {
    const activeBotIds = botPlayerIds.filter((id) => !caughtMap[id]);
    if (activeBotIds.length === 0) return;
    lastNearAnchorAtRef.current = Date.now();
    const anchor = myPos ?? { lat: snapshot.currentLat, lng: snapshot.currentLng };
    const { nextVectors, payloads } = stepBotVectors(
      activeBotIds,
      botVectorsRef.current,
      anchor,
      { lat: snapshot.currentLat, lng: snapshot.currentLng },
      snapshot.currentRadius,
      1.0,
      true,
      {
        roles: rolesRef.current,
        caughtMap: caughtMapRef.current,
        beaconUnlocked: isBeaconUnlockedRef.current,
        activeSupplyDrops: activeSupplyDropsRef.current,
        redLightPhase: redLightGreenLightEnabled ? rlglPhaseRef.current : null,
        streetGraph: botStreetGraphRef.current,
        isHuntPhase: isHuntPhaseRef.current,
      }
    );
    botVectorsRef.current = nextVectors;
    setOtherLocations((prev) => {
      const next = { ...prev };
      payloads.forEach((pl) => {
        next[pl.playerId] = pl;
      });
      return next;
    });
  };

  const handleDebugMoveBotsDistance = (targetDistM: number) => {
    const activeBotIds = botPlayerIds.filter((id) => !caughtMap[id]);
    if (activeBotIds.length === 0) {
      showVoiceNotice('No hay bots activos en la partida.');
      return;
    }
    lastNearAnchorAtRef.current = Date.now();
    const anchor = myPos ?? { lat: snapshot.currentLat, lng: snapshot.currentLng };
    const metersPerDegLng = Math.max(
      20000,
      111320 * Math.cos((anchor.lat * Math.PI) / 180)
    );
    const nextVectors = { ...botVectorsRef.current };
    const nextPayloads: Record<string, PlayerLocationPayload> = {};
    const now = Date.now();
    const graph = botStreetGraphRef.current;

    activeBotIds.forEach((botId, idx) => {
      const angle = (idx / Math.max(1, activeBotIds.length)) * Math.PI * 2 + 0.4;
      const jitterDist = targetDistM + (idx % 3) * 4;
      let lat = anchor.lat + (Math.sin(angle) * jitterDist) / 111320;
      let lng = anchor.lng + (Math.cos(angle) * jitterDist) / metersPerDegLng;
      if (graph) {
        const snapped = snapToStreet(graph, lat, lng);
        if (snapped) {
          lat = snapped.lat;
          lng = snapped.lng;
        }
      }
      const prevVec = nextVectors[botId];
      nextVectors[botId] = {
        ...prevVec,
        lat,
        lng,
        headingRad: angle + Math.PI / 2,
        speedMps: BOT_WALK_SPEED_MPS,
        routeNodeIds: [],
        routeTargetId: undefined,
        replanAtMs: 0,
      };
      nextPayloads[botId] = {
        playerId: botId,
        lat,
        lng,
        accuracy: 6,
        speedMps: BOT_WALK_SPEED_MPS,
        isStill: false,
        inStorm: false,
        stormExposed: false,
        updatedAt: now,
      };
    });

    botVectorsRef.current = nextVectors;
    setOtherLocations((prev) => ({ ...prev, ...nextPayloads }));
    showVoiceNotice(
      targetDistM <= radioClearRangeM
        ? `📍 Bots situados a ~${Math.round(targetDistM)} m (señal nítida)`
        : `📡 Bots alejados a ~${Math.round(targetDistM)} m (con estática)`
    );
  };

  const handleDebugTriggerBotSpeech = async () => {
    const manager = voiceManagerRef.current;
    if (!voiceChannel || !manager) {
      showVoiceNotice('No tienes canal de llamada activo (estás eliminado).');
      return;
    }
    unlockRetroAudio();
    manager.unlockAudio();

    const aliveBots = players.filter(
      (p) => isBotPlayerId(p.id) && !caughtMap[p.id]
    );
    if (aliveBots.length === 0) {
      showVoiceNotice('No hay bots vivos en la partida para hablar.');
      return;
    }

    let targetChannel: VoiceChannelId = voiceChannel;
    let nextRadioEnabled = effectiveRadioModeEnabled;
    let botsForChannel = aliveBots.filter((p) => {
      const role: PlayerRole = match?.roles?.[p.id] ?? 'hider';
      const botCh: VoiceChannelId =
        targetChannel === 'all'
          ? 'all'
          : role === 'seeker'
          ? 'seekers'
          : 'hiders';
      return botCh === targetChannel;
    });

    // Si estás solo en tu bando (ej. eres el único Buscador contra bots Fugitivos), cambia a Radio: Todos para que puedan hablar contigo al instante
    if (botsForChannel.length === 0) {
      nextRadioEnabled = true;
      targetChannel = 'all';
      setDebugRadioOverride({ enabled: true, audience: 'all' });
      manager.updateRadioConfig({
        radioModeEnabled: true,
        radioClearRangeM,
        radioMaxRangeM,
      });
      manager.updateChannel('all');
      botsForChannel = aliveBots;
    }

    manager.setSimulatedPeers(
      botsForChannel.map((p) => ({
        playerId: p.id,
        name: p.name,
        role: match?.roles?.[p.id] ?? 'hider',
        channel: targetChannel,
      }))
    );

    if (!voiceSnapshot.joined || voiceSnapshot.channel !== targetChannel) {
      const ok = await manager.join(targetChannel, {
        allowNoMic: true,
      });
      if (!ok) {
        showVoiceNotice('No se pudo abrir el canal de voz local.');
        return;
      }
      usedVoiceCallRef.current = true;
      playVoiceCallJoinSound(nextRadioEnabled);
    }

    const res = manager.triggerSimulatedSpeech();
    if (!res) {
      showVoiceNotice('No hay ningún bot vivo disponible para hablar.');
      return;
    }
    const distLabel =
      res.signal.distanceM !== null ? ` (${Math.round(res.signal.distanceM)}m)` : '';
    showVoiceNotice(`🎙️ ${res.botName}${distLabel}: «${res.line}»`);
  };

  const handleDebugCatchBot = async (targetBotId: string) => {
    const targetRole: PlayerRole = match?.roles?.[targetBotId] ?? 'hider';
    const actorId =
      targetRole === 'seeker'
        ? 'storm'
        : players.find(
            (p) =>
              p.id !== targetBotId &&
              (match?.roles?.[p.id] ?? 'hider') === 'seeker' &&
              !caughtMap[p.id]
          )?.id || 'debug_hunter';
    await onMarkCaught(targetBotId, actorId);
  };

  const handleSandboxForceBotChat = async () => {
    const pick = pickBotChatMessage({
      players,
      roles: match?.roles || {},
      caughtMap,
      infectedMap,
      forceAllChannel: true,
    });
    if (!pick) return;
    await sendRoomChatMessage({
      roomId: room.id,
      roomCode: room.code,
      senderPlayerId: pick.bot.id,
      senderName: pick.bot.name,
      senderEmoji: pick.bot.emoji,
      senderRole: pick.role,
      channel: 'all',
      text: pick.text,
      forceLocal: true,
    });
    triggerAbilityToast(`💬 ${pick.bot.name}: "${pick.text}"`);
  };

  const handleSandboxForceBotAbility = async () => {
    if (!onActivateAbility) return;
    const pick = pickBotAbilityAction({
      players,
      roles: match?.roles || {},
      caughtMap,
      abilityUses: match?.abilityUses || {},
      abilitiesMax: Math.max(abilitiesMax, 99),
    });
    if (!pick) return;
    const botLoc =
      botVectorsRef.current[pick.botId] || otherLocations[pick.botId];
    const coords = botLoc
      ? { lat: botLoc.lat, lng: botLoc.lng }
      : myPos ?? { lat: snapshot.currentLat, lng: snapshot.currentLng };
    const ok = await onActivateAbility(pick.kind, coords, pick.botId);
    if (ok) {
      triggerAbilityToast(`🤖 ${pick.botName} usó ${pick.kind.toUpperCase()}`);
    }
  };

  const handleSandboxRunFeatureTests = async () => {
    setSandboxTestingBusy(true);
    try {
      const report = await runAllBalizaFeatureTests();
      setSandboxTestReport(report);
    } finally {
      setSandboxTestingBusy(false);
    }
  };

  // Caza por Objetivos (Contratos)
  const myContractTargetId =
    contractHuntEnabled && myRole === 'seeker' && !isSpectator
      ? match?.contractTargets?.[currentPlayerId] ?? null
      : null;
  const myContractPlayer = myContractTargetId
    ? players.find((p) => p.id === myContractTargetId) ?? null
    : null;
  const myContractsCompleted = match?.contractsCompletedBy?.[currentPlayerId] ?? 0;

  // Señuelos y Habilidades activas
  const myAbilityUses = match?.abilityUses?.[currentPlayerId] ?? 0;
  const abilitiesRemaining = Math.max(0, abilitiesMax - myAbilityUses);
  const myCloakUntilMs = match?.activeCloaks?.[currentPlayerId]
    ? new Date(match.activeCloaks[currentPlayerId]).getTime()
    : 0;
  const isMyCloakActive = myCloakUntilMs > syncedNowMs;
  isMyStealthStillRef.current = isMyStealthStill;
  isMyCloakActiveRef.current = isMyCloakActive;
  syncedNowMsRef.current = syncedNowMs;
  isStormExposedRef.current = isStormExposed;
  isMyCampExposedRef.current = isMyCampExposed;
  isPhotoWindowOrReviewRef.current = isPhotoWindowOrReview;

  useEffect(() => {
    if (!myPos || !canRecordRecapRef.current || myCaughtRecord || matchWinner) return;
    const tSec = (Date.now() + clockOffsetRef.current - recapAnchorMsRef.current) / 1000;
    const hidden = computeIsPlayerHidden(currentPlayerId, myPos.lat, myPos.lng);
    recordRecapPoint(currentPlayerId, myPos.lat, myPos.lng, tSec, hidden);
  }, [
    isMyCloakActive,
    isMyStealthStill,
    isStormExposed,
    isMyCampExposed,
    isPhotoWindowOrReview,
    classicHintRevealUntilMs,
    radarBlips.length,
    isHuntPhase,
  ]);
  const myCloakRemainingSec = Math.max(
    0,
    Math.ceil((myCloakUntilMs - syncedNowMs) / 1000)
  );
  const isQuickScanActive = quickScanUntilMs > syncedNowMs;

  const triggerAbilityToast = (msg: string) => {
    setAbilityToast(msg);
    window.setTimeout(() => {
      setAbilityToast((cur) => (cur === msg ? null : cur));
    }, 3600);
  };

  // Efectos de sonido para Sigilo activo/roto, Contratos y Habilidades activadas en sala
  useEffect(() => {
    const activeNow = Boolean(
      stealthStillEnabled &&
        isHuntPhase &&
        !matchWinner &&
        !myCaughtRecord &&
        myRole === 'hider' &&
        isMyStealthStill
    );
    if (activeNow && !prevStealthActiveRef.current) {
      playStealthEngageSound();
    } else if (!activeNow && prevStealthActiveRef.current && isHuntPhase && !matchWinner && !myCaughtRecord) {
      playStealthBreakSound();
    }
    prevStealthActiveRef.current = activeNow;
  }, [stealthStillEnabled, isHuntPhase, matchWinner, myCaughtRecord, myRole, isMyStealthStill]);

  useEffect(() => {
    if (!contractHuntEnabled || !isHuntPhase || matchWinner || myRole !== 'seeker' || isSpectator) {
      prevContractTargetIdRef.current = myContractTargetId;
      prevContractsCompletedRef.current = myContractsCompleted;
      return;
    }
    if (myContractsCompleted > prevContractsCompletedRef.current) {
      playContractCompletedFanfare();
    } else if (myContractTargetId && myContractTargetId !== prevContractTargetIdRef.current) {
      playContractAssignedChime();
    }
    prevContractsCompletedRef.current = myContractsCompleted;
    prevContractTargetIdRef.current = myContractTargetId;
  }, [
    contractHuntEnabled,
    isHuntPhase,
    matchWinner,
    myRole,
    isSpectator,
    myContractTargetId,
    myContractsCompleted,
  ]);

  useEffect(() => {
    const decoys = match?.activeDecoys || [];
    const cloaks = match?.activeCloaks || {};
    const uses = match?.abilityUses || {};

    if (seenRemoteDecoyIdsRef.current === null) {
      seenRemoteDecoyIdsRef.current = new Set(decoys.map((d) => d.id));
      seenRemoteCloakValsRef.current = { ...cloaks };
      seenRemoteAbilityUsesRef.current = { ...uses };
      return;
    }

    const prevDecoyIds = seenRemoteDecoyIdsRef.current;
    const prevCloaks = seenRemoteCloakValsRef.current || {};
    const prevUses = seenRemoteAbilityUsesRef.current || {};

    const newDecoy = decoys.find(
      (d) => !prevDecoyIds.has(d.id) && d.ownerPlayerId !== currentPlayerId
    );
    const newCloakOwner = Object.keys(cloaks).find(
      (pid) => pid !== currentPlayerId && cloaks[pid] && cloaks[pid] !== prevCloaks[pid]
    );
    const anyRemoteUseInc = Object.keys(uses).some(
      (pid) => pid !== currentPlayerId && (uses[pid] ?? 0) > (prevUses[pid] ?? 0)
    );

    seenRemoteDecoyIdsRef.current = new Set(decoys.map((d) => d.id));
    seenRemoteCloakValsRef.current = { ...cloaks };
    seenRemoteAbilityUsesRef.current = { ...uses };

    if (!isHuntPhase || matchWinner) return;
    if (Date.now() - lastLocalAbilitySoundAtRef.current < 350) return;

    if (newDecoy) {
      playAbilitySound('decoy');
    } else if (newCloakOwner) {
      playAbilitySound('cloak');
    } else if (anyRemoteUseInc) {
      playAbilitySound('scan');
    }
  }, [match?.activeDecoys, match?.activeCloaks, match?.abilityUses, currentPlayerId, isHuntPhase, matchWinner]);

  const handleUseAbility = async (
    kind: 'decoy' | 'cloak' | 'sonar' | 'scan'
  ) => {
    if (
      !canSpectatorPerformAction('ability', { isSpectator, sandboxUnlocked }) ||
      abilityBusy ||
      !abilitiesEnabled ||
      abilitiesRemaining <= 0
    ) {
      return;
    }
    if ((kind === 'decoy' || kind === 'sonar') && !myPos) {
      triggerAbilityToast('Esperando señal GPS para activar habilidad.');
      return;
    }
    setAbilityBusy(true);
    try {
      const ok = onActivateAbility
        ? await onActivateAbility(
            kind,
            myPos ? { lat: myPos.lat, lng: myPos.lng } : undefined
          )
        : true;
      if (!ok) return;
      lastLocalAbilitySoundAtRef.current = Date.now();
      recordAbilityUsed({
        isDebugMode: debugUsedInMatchRef.current || isDebugModeNow,
      });
      triggerHaptic([24, 30, 24]);

      if (kind === 'decoy') {
        usedAbilityKindsRef.current.decoy = true;
        playAbilitySound('decoy');
        triggerAbilityToast('🎭 Señuelo desplegado (25 s).');
      } else if (kind === 'cloak') {
        usedAbilityKindsRef.current.cloak = true;
        playAbilitySound('cloak');
        triggerAbilityToast('🫥 Silencio de radar activo (20 s).');
      } else if (kind === 'sonar') {
        lastTechAbilityAtMsRef.current = Date.now();
        if (myPos) {
          const now = Date.now();
          const range = Math.max(250, radarRangeM);
          const cloaks = match?.activeCloaks || {};
          const found: Array<{
            playerId: string;
            name: string;
            lat: number;
            lng: number;
            atMs: number;
          }> = [];
          players.forEach((p) => {
            if ((match?.roles?.[p.id] ?? 'hider') !== 'hider' || caughtMap[p.id]) {
              return;
            }
            const cloakUntil = cloaks[p.id] ? new Date(cloaks[p.id]).getTime() : 0;
            if (cloakUntil > syncedNowMs) return;
            const loc = otherLocations[p.id];
            if (!loc || now - loc.updatedAt > 40000) return;
            if (distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng) <= range) {
              found.push({
                playerId: p.id,
                name: p.name,
                lat: loc.lat,
                lng: loc.lng,
                atMs: now,
              });
            }
          });
          (match?.activeDecoys || [])
            .filter((d) => new Date(d.expiresAt).getTime() > syncedNowMs)
            .forEach((d) => {
              if (distanceMeters(myPos.lat, myPos.lng, d.lat, d.lng) <= range) {
                found.push({
                  playerId: d.id,
                  name: d.label,
                  lat: d.lat,
                  lng: d.lng,
                  atMs: now,
                });
              }
            });
          radarSweepOriginsRef.current = [{ lat: myPos.lat, lng: myPos.lng }];
          radarSweepStartMsRef.current = now;
          setRadarBlips(found);
          playAbilitySound('sonar', found.length);
          triggerAbilityToast(
            found.length > 0
              ? `📡 Sonar detectó ${found.length} señal(es) en ${range}m.`
              : `📡 Sonar sin señales en ${range}m.`
          );
        }
      } else if (kind === 'scan') {
        lastTechAbilityAtMsRef.current = Date.now();
        setQuickScanUntilMs(syncedNowMs + 7000);
        playAbilitySound('scan');
        triggerAbilityToast('⚡ Rastreo rápido activo (7 s).');
      }
    } finally {
      setAbilityBusy(false);
    }
  };

  // Orientación del móvil para Brújula táctica, Modo Bolsillo y rotación del mapa
  useEffect(() => {
    const needsCompass =
      pocketCompassOn || appPrefs.mapOrientation === 'heading';
    if (!needsCompass) {
      setDeviceHeadingDeg(null);
      return;
    }
    const handleOrientation = (ev: DeviceOrientationEvent) => {
      const webkitHeading = (ev as DeviceOrientationEvent & {
        webkitCompassHeading?: number;
      }).webkitCompassHeading;
      if (typeof webkitHeading === 'number' && !Number.isNaN(webkitHeading)) {
        setDeviceHeadingDeg(webkitHeading);
        return;
      }
      if (typeof ev.alpha === 'number' && !Number.isNaN(ev.alpha)) {
        setDeviceHeadingDeg((360 - ev.alpha) % 360);
      }
    };
    window.addEventListener('deviceorientationabsolute', handleOrientation as EventListener);
    window.addEventListener('deviceorientation', handleOrientation);
    return () => {
      window.removeEventListener('deviceorientationabsolute', handleOrientation as EventListener);
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, [pocketCompassOn, appPrefs.mapOrientation]);

  const handleToggleMapOrientation = async () => {
    const currentPrefs = loadPreferences();
    const nextOrientation =
      currentPrefs.mapOrientation === 'heading' ? 'north' : 'heading';
    if (nextOrientation === 'heading') {
      const DOE = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (DOE && typeof DOE.requestPermission === 'function') {
        try {
          await DOE.requestPermission();
        } catch {
          // Seguir permitiendo alternar incluso si iOS deniega el sensor
        }
      }
    }
    savePreferences({ ...currentPrefs, mapOrientation: nextOrientation });
    triggerHaptic(12);
    const refreshAfterRotate = () => {
      mapRef.current?.invalidateSize({ animate: false, pan: false });
      tileControllerRef.current?.forceRefresh();
      updateZoneEdgeIndicator();
    };
    refreshAfterRotate();
    window.setTimeout(refreshAfterRotate, 100);
    window.setTimeout(refreshAfterRotate, 320);
  };

  const handleTogglePocketCompass = async () => {
    if (!canSpectatorPerformAction('compass', { isSpectator, sandboxUnlocked })) {
      return;
    }
    const next = !pocketCompassOn;
    if (next) {
      const DOE = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (DOE && typeof DOE.requestPermission === 'function') {
        try {
          await DOE.requestPermission();
        } catch {
          // Seguir usando cálculo relativo al norte si deniega giroscopio
        }
      }
    }
    setPocketCompassOn(next);
  };

  const pocketCompassTarget = useMemo(() => {
    if (!myPos) return null;
    const now = Date.now();
    if (myRole === 'hider') {
      if (isInStorm) {
        const exitPt = getClosestSafePoint(
          snapshot.currentLat,
          snapshot.currentLng,
          snapshot.currentRadius,
          myPos.lat,
          myPos.lng
        );
        return { label: 'Salida de tormenta', lat: exitPt.lat, lng: exitPt.lng };
      }
      if (extractionBeacon && isHuntPhase) {
        return {
          label: isBeaconUnlocked ? 'Baliza activa' : 'Baliza verde',
          lat: extractionBeacon.lat,
          lng: extractionBeacon.lng,
        };
      }
      return {
        label: 'Centro seguro',
        lat: snapshot.currentLat,
        lng: snapshot.currentLng,
      };
    }

    // Buscador: prioriza Contrato si hay posición visible/rastreo, si no blip de radar o fugitivo expuesto
    const cloaks = match?.activeCloaks || {};
    if (myContractPlayer && !caughtMap[myContractPlayer.id]) {
      const cloakUntil = cloaks[myContractPlayer.id]
        ? new Date(cloaks[myContractPlayer.id]).getTime()
        : 0;
      const loc = otherLocations[myContractPlayer.id];
      const isVisible =
        loc &&
        now - loc.updatedAt <= 40000 &&
        cloakUntil <= syncedNowMs &&
        (isQuickScanActive ||
          seekersCanSeeHiders ||
          loc.stormExposed ||
          loc.campExposed ||
          (classicHintsEnabled && classicHintRevealUntilMs > now));
      if (isVisible && loc) {
        return {
          label: `🎯 ${myContractPlayer.name}`,
          lat: loc.lat,
          lng: loc.lng,
        };
      }
    }

    if (radarBlips.length > 0) {
      let bestBlip = radarBlips[0];
      let bestDist = Infinity;
      radarBlips.forEach((b) => {
        const d = distanceMeters(myPos.lat, myPos.lng, b.lat, b.lng);
        if (d < bestDist) {
          bestDist = d;
          bestBlip = b;
        }
      });
      return { label: `📡 ${bestBlip.name}`, lat: bestBlip.lat, lng: bestBlip.lng };
    }

    if (isQuickScanActive || seekersCanSeeHiders) {
      let bestP: { name: string; lat: number; lng: number } | null = null;
      let bestDist = Infinity;
      players.forEach((p) => {
        if ((match?.roles?.[p.id] ?? 'hider') !== 'hider' || caughtMap[p.id]) return;
        const cloakUntil = cloaks[p.id] ? new Date(cloaks[p.id]).getTime() : 0;
        if (cloakUntil > syncedNowMs) return;
        const loc = otherLocations[p.id];
        if (!loc || now - loc.updatedAt > 40000) return;
        const d = distanceMeters(myPos.lat, myPos.lng, loc.lat, loc.lng);
        if (d < bestDist) {
          bestDist = d;
          bestP = { name: p.name, lat: loc.lat, lng: loc.lng };
        }
      });
      if (bestP) return bestP;
    }

    if (extractionBeacon && isBeaconUnlocked) {
      return {
        label: 'Vigilar Baliza',
        lat: extractionBeacon.lat,
        lng: extractionBeacon.lng,
      };
    }

    return {
      label: 'Centro de zona',
      lat: snapshot.currentLat,
      lng: snapshot.currentLng,
    };
  }, [
    myPos,
    myRole,
    isInStorm,
    snapshot.currentLat,
    snapshot.currentLng,
    snapshot.currentRadius,
    extractionBeacon,
    isHuntPhase,
    isBeaconUnlocked,
    match?.activeCloaks,
    match?.roles,
    myContractPlayer,
    caughtMap,
    otherLocations,
    syncedNowMs,
    isQuickScanActive,
    seekersCanSeeHiders,
    classicHintsEnabled,
    classicHintRevealUntilMs,
    radarBlips,
    players,
  ]);

  const pocketGuidance = useMemo(() => {
    if (!myPos || !pocketCompassTarget) return null;
    const distM = Math.round(
      distanceMeters(
        myPos.lat,
        myPos.lng,
        pocketCompassTarget.lat,
        pocketCompassTarget.lng
      )
    );
    const bearingDeg = computeBearingDeg(
      myPos.lat,
      myPos.lng,
      pocketCompassTarget.lat,
      pocketCompassTarget.lng
    );
    const relDeg = normalizeRelativeAngleDeg(bearingDeg, deviceHeadingDeg);
    const isAligned =
      deviceHeadingDeg !== null ? Math.abs(relDeg) <= 28 : true;
    const pulse = getPocketPulseSpec(distM, isAligned);
    return {
      label: pocketCompassTarget.label,
      distM,
      bearingDeg,
      cardinal: getCardinalLabel(bearingDeg),
      relDeg,
      isAligned,
      pulse,
    };
  }, [myPos, pocketCompassTarget, deviceHeadingDeg]);

  const pocketGuidanceRef = useRef(pocketGuidance);
  pocketGuidanceRef.current = pocketGuidance;
  const pocketVoiceRef = useRef(pocketVoiceOn);
  pocketVoiceRef.current = pocketVoiceOn;

  // Cadencia háptica y voz opcional en Modo Bolsillo
  useEffect(() => {
    if (!pocketCompassOn || matchWinner || myCaughtRecord) return;
    let timerId = 0;
    let cancelled = false;

    const tickPulse = () => {
      if (cancelled) return;
      const g = pocketGuidanceRef.current;
      let nextDelay = 3000;
      if (g) {
        triggerHaptic(g.pulse.pattern);
        nextDelay = g.pulse.intervalMs;
        if (
          pocketVoiceRef.current &&
          Date.now() - lastPocketVoiceAtRef.current >= 12000
        ) {
          lastPocketVoiceAtRef.current = Date.now();
          speakPocketCue(`${g.label} a ${g.distM} metros, rumbo ${g.cardinal}`);
        }
      }
      timerId = window.setTimeout(tickPulse, nextDelay);
    };

    timerId = window.setTimeout(tickPulse, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [pocketCompassOn, matchWinner, myCaughtRecord]);

  const isHeadingMap = appPrefs.mapOrientation === 'heading';
  const headingRotDeg = isHeadingMap ? Math.round(deviceHeadingDeg ?? 0) : 0;
  const showLowBatteryBanner = Boolean(
    !matchWinner &&
      myBatteryState &&
      myBatteryState.level <= 20 &&
      !myBatteryState.charging &&
      !lowBatteryBannerDismissed &&
      (appPrefs.keepScreenAwake || !appPrefs.reducedMotion)
  );

  const handleApplyBatterySaver = () => {
    const cur = loadPreferences();
    savePreferences({
      ...cur,
      keepScreenAwake: false,
      reducedMotion: true,
    });
    setLowBatteryBannerDismissed(true);
    triggerAbilityToast('🔋 Ahorro activado: pantalla libre y animaciones suaves.');
  };

  return (
    <div className="fixed inset-0 z-30 flex h-[100dvh] w-full flex-col overflow-hidden bg-slate-100">
      {/* Mapa a pantalla completa */}
      <div
        ref={mapContainerRef}
        className={
          isHeadingMap
            ? 'baliza-heading-map z-0'
            : 'absolute inset-0 z-0 h-full w-full'
        }
        style={
          isHeadingMap
            ? ({
                transform: `translate(-50%, -50%) rotate(${-headingRotDeg}deg)`,
                '--baliza-marker-rot': `${headingRotDeg}deg`,
              } as React.CSSProperties)
            : undefined
        }
        aria-label="Mapa en vivo de la partida"
      />

      {redLightGreenLightEnabled && rlglPhase === 'red' && !matchWinner && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 bg-rose-600/18 transition-colors duration-500 animate-pulse"
        />
      )}

      {/* Viñeta térmica pulsante cuando el rival está muy cerca en Frío / Caliente */}
      {hotColdInfo && hotColdInfo.heatPercent >= 75 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-10 animate-pulse"
          style={{
            boxShadow:
              hotColdInfo.tone === 'burn'
                ? 'inset 0 0 70px 16px rgba(225, 29, 72, 0.55)'
                : 'inset 0 0 54px 10px rgba(249, 115, 22, 0.42)',
          }}
        />
      )}

      {/* Cabecera flotante mínima (prioridad total al mapa) */}
      <header className="pointer-events-none relative z-20 px-2 pt-2 sm:px-4 sm:pt-3">
        <div className="pointer-events-auto mx-auto max-w-xl space-y-1">
          {/* Barra superior compacta de 1 sola línea */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-2 py-1 shadow-sm backdrop-blur-md">
            {/* Rol + libres */}
            <div className="flex min-w-0 items-center gap-1.5">
              <div
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                  myCaughtRecord
                    ? 'bg-slate-900 text-white'
                    : myInfectedRecord
                    ? 'bg-emerald-600 text-white'
                    : myRole === 'seeker'
                    ? 'bg-rose-50 text-rose-600'
                    : 'bg-emerald-50 text-emerald-600'
                }`}
              >
                {myCaughtRecord ? (
                  <PixelSkull className="h-3.5 w-3.5" />
                ) : myRole === 'seeker' ? (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </div>
              <span className="font-display truncate text-xs font-bold text-slate-900">
                {myCaughtRecord
                  ? 'Espectador'
                  : myInfectedRecord
                  ? 'Infectado'
                  : myRole === 'seeker'
                  ? 'Buscador'
                  : 'Fugitivo'}
              </span>
              <span className="font-mono text-[11px] font-semibold text-slate-500 tabular-nums shrink-0">
                {hiderStats.activeHiders}/
                {hiderStats.totalHiders + (infectionModeEnabled ? infectedCount : 0)}
              </span>
            </div>

            {/* Reloj, Zona y Eventos */}
            <div className="flex items-center gap-2 shrink-0">
              {isHuntPhase && timeVictoryEnabled && (
                <span
                  className={`font-mono text-xs font-bold tabular-nums ${
                    roundRemainingSec <= 30 && !matchWinner
                      ? 'text-rose-600 animate-pulse'
                      : 'text-slate-900'
                  }`}
                  title={myRole === 'hider' ? 'Tiempo para ganar' : 'Tiempo restante'}
                >
                  {formatDurationSec(roundRemainingSec)}
                </span>
              )}

              <span className="font-mono text-[11px] font-semibold tabular-nums text-violet-700">
                {isHidePhase
                  ? `⏳ ${Math.ceil(hideRemainingSec)}s`
                  : snapshot.stage === 'final'
                  ? `Final ${formatRadius(snapshot.currentRadius)}`
                  : `Z${snapshot.phaseIndex + 1} ${formatDurationSec(
                      snapshot.remainingSec
                    )} · ${formatRadius(snapshot.currentRadius)}`}
              </span>

              {typeof playerLatencies[currentPlayerId] === 'number' && (
                <span
                  title="Tu latencia de red"
                  className={`font-mono text-[10px] font-semibold tabular-nums ${getLatencyColorClass(
                    playerLatencies[currentPlayerId]
                  )}`}
                >
                  {Math.round(playerLatencies[currentPlayerId])}ms
                </span>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowMapTools(false);
                  setShowEventsModal(true);
                }}
                aria-label={`Historial (${matchEvents.length})`}
                title="Historial"
                className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 transition-colors"
              >
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                {unreadEventsCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-rose-600 px-1 font-mono text-[9px] font-bold text-white">
                    {unreadEventsCount > 9 ? '9+' : unreadEventsCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Contadores en vivo de modificadores activos */}
          {!matchWinner && !isRoulettePhase && modifierCountdowns.length > 0 && (
            <div
              aria-label="Contadores de modificadores activos"
              className="flex items-center gap-1 overflow-x-auto rounded-lg border border-slate-200/80 bg-white/90 px-1.5 py-0.5 shadow-xs backdrop-blur-sm"
            >
              {modifierCountdowns.map((item) => {
                const toneClass =
                  item.status === 'done'
                    ? 'bg-slate-100 text-slate-400'
                    : item.status === 'active'
                    ? item.tone === 'rose'
                      ? 'bg-rose-600 text-white'
                      : item.tone === 'emerald'
                      ? 'bg-emerald-600 text-white'
                      : item.tone === 'sky'
                      ? 'bg-sky-600 text-white'
                      : 'bg-amber-400 text-slate-950'
                    : item.tone === 'rose'
                    ? 'bg-rose-50 text-rose-700'
                    : item.tone === 'emerald'
                    ? 'bg-emerald-50 text-emerald-700'
                    : item.tone === 'sky'
                    ? 'bg-sky-50 text-sky-700'
                    : 'bg-amber-50 text-amber-800';
                return (
                  <span
                    key={item.id}
                    title={`${item.label}: ${
                      item.status === 'done'
                        ? 'completado'
                        : item.status === 'active'
                        ? item.remainingSec !== null
                          ? `activo (${item.remainingSec}s)`
                          : 'activo'
                        : item.remainingSec !== null
                        ? `en ${item.remainingSec}s`
                        : 'pendiente'
                    }`}
                    className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums leading-none ${toneClass}`}
                  >
                    {formatModifierCountdownChip(item)}
                  </span>
                );
              })}
            </div>
          )}

          {/* Única franja prioritaria: compacta y sin duplicados */}
          {matchWinner && resultDismissed ? (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/95 px-2.5 py-1 text-[11px] font-semibold text-amber-950 shadow-sm backdrop-blur-xs"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Trophy className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                <span>
                  {matchWinner === 'hiders'
                    ? '¡Ganan Fugitivos!'
                    : '¡Ganan Buscadores!'}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setResultDismissed(false)}
                className="rounded-lg bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-slate-800 shrink-0"
              >
                Ver resultado
              </button>
            </div>
          ) : spectatorAntiCheatNotice ? (
            <div
              role="alert"
              onClick={() => setSpectatorAntiCheatNotice(null)}
              title="Pulsa para cerrar"
              className="flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:opacity-95"
            >
              <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{spectatorAntiCheatNotice}</span>
            </div>
          ) : isActiveSpectator ? (
            <div
              role="status"
              className="inline-flex max-w-full items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm backdrop-blur-xs"
            >
              <Eye className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
              <span className="truncate">
                {spectatorFollowId
                  ? `Siguiendo a ${
                      players.find((p) => p.id === spectatorFollowId)?.name || 'jugador'
                    }`
                  : 'Espectador · Chat aislado · Anti-trampas'}
              </span>
            </div>
          ) : !myCaughtRecord && isInStorm && stormOverflowMeters !== null ? (
            <div
              role="alert"
              className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm ${
                isStormExposed ? 'bg-rose-600' : 'bg-violet-600'
              }`}
            >
              <span className="flex items-center gap-1.5 truncate">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {isStormExposed
                    ? `Visible · ${Math.ceil(stormGraceRemainingSec)}s`
                    : `Zona en ${Math.ceil(stormGraceRemainingSec)}s`}
                </span>
              </span>
              <span className="font-mono tabular-nums shrink-0">
                +{Math.round(stormOverflowMeters)}m
              </span>
            </div>
          ) : locationTamperingPlayers.length > 0 ? (
            <div
              role="alert"
              className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm"
            >
              <MapPinOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {locationTamperingPlayers.map((p) => p.name).join(', ')} sin GPS
              </span>
            </div>
          ) : allHidersCaught && (!matchWinner || !resultWaitDone) ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {matchWinner
                  ? `Fin de cacería · Resultado en ${
                      waitDeadlineMsRef.current
                        ? Math.max(
                            1,
                            Math.ceil((waitDeadlineMsRef.current - nowMs) / 1000)
                          )
                        : 1
                    }s...`
                  : 'Calculando resultado...'}
              </span>
            </div>
          ) : batteryOrOfflineAlerts.length > 0 ? (
            <div
              role="alert"
              className="flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50/95 px-2.5 py-1 text-[11px] font-semibold text-amber-950 shadow-sm"
            >
              <span aria-hidden="true">
                {batteryOrOfflineAlerts[0].kind === 'offline' ? '📵' : '🪫'}
              </span>
              <span className="truncate">
                {batteryOrOfflineAlerts
                  .map((a) => `${a.name} (${a.detail})`)
                  .join(' · ')}
              </span>
            </div>
          ) : isPhotoWindowOrReview && photoChallenge ? (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold shadow-sm ${
                isPhotoReviewPhase
                  ? 'border border-indigo-200 bg-indigo-50/95 text-indigo-950'
                  : myRole === 'hider' &&
                    !myCaughtRecord &&
                    myPhotoStatus !== 'accepted' &&
                    myPhotoStatus !== 'submitted'
                  ? 'border border-amber-200 bg-amber-50/95 text-amber-950'
                  : 'border border-slate-200 bg-white/95 text-slate-900'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {isPhotoReviewPhase
                    ? myRole === 'seeker'
                      ? `Revisa las fotos · ${Math.ceil(photoReviewRemainingSec)}s`
                      : myPhotoStatus === 'rejected'
                      ? `Foto rechazada · Reenvía (${Math.ceil(photoReviewRemainingSec)}s)`
                      : `Revisión del cazador · ${Math.ceil(photoReviewRemainingSec)}s`
                    : myRole === 'seeker'
                    ? `Reto foto · ${Math.ceil(photoChallengeRemainingSec)}s`
                    : myPhotoStatus === 'accepted'
                    ? `Foto aceptada ✅ (${Math.ceil(photoChallengeRemainingSec)}s)`
                    : myPhotoStatus === 'submitted'
                    ? `Foto enviada · En revisión (${Math.ceil(photoChallengeRemainingSec)}s)`
                    : myPhotoStatus === 'rejected'
                    ? `Foto rechazada · Repítela (${Math.ceil(photoChallengeRemainingSec)}s)`
                    : `Selfie con cazador (${Math.ceil(photoChallengeRemainingSec)}s)`}
                </span>
              </span>

              {myRole === 'hider' &&
                !myCaughtRecord &&
                myPhotoStatus !== 'accepted' &&
                (isPhotoChallengeActive || myPhotoStatus === 'rejected') && (
                  <label className="inline-flex min-h-[28px] cursor-pointer items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-slate-800 shrink-0">
                    <Camera className="h-3 w-3" aria-hidden="true" />
                    <span>
                      {photoUploading
                        ? 'Subiendo...'
                        : myPhotoStatus === 'submitted'
                        ? 'Cambiar'
                        : 'Hacer foto'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="user"
                      disabled={photoUploading}
                      className="sr-only"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file || !photoChallenge) return;
                        setPhotoUploading(true);
                        try {
                          const dataUrl = await compressSelfieFile(file);
                          playCameraShutterSound();
                          const proof: PhotoProofPayload = {
                            challengeId: photoChallenge.id,
                            playerId: currentPlayerId,
                            playerName: currentPlayer?.name || 'Jugador',
                            dataUrl,
                            at: new Date().toISOString(),
                          };
                          setPhotoProofs((prev) => ({
                            ...prev,
                            [`${proof.challengeId}:${proof.playerId}`]: proof,
                          }));
                          sendPhotoProofRef.current?.(proof);
                          await onSetPhotoChallengeStatus(
                            photoChallenge.id,
                            currentPlayerId,
                            'submitted',
                            dataUrl,
                            currentPlayer?.name || 'Jugador'
                          );
                        } finally {
                          setPhotoUploading(false);
                        }
                      }}
                    />
                  </label>
                )}

              {myRole === 'seeker' && (
                <button
                  type="button"
                  onClick={() => setShowPhotoModal(true)}
                  className="min-h-[28px] rounded-lg bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-slate-800 shrink-0"
                >
                  Fotos ({photoSubmittedOrAcceptedCount}/{hiderStats.activeHiders})
                </button>
              )}
            </div>
          ) : !matchWinner && isHuntPhase && isCapturingBeacon ? (
            <div
              role="status"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm"
            >
              <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Baliza · {Math.ceil(beaconHoldRemainingSec)}s</span>
            </div>
          ) : isHidePhase && myRole === 'hider' ? (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Shield className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>¡Escóndete!</span>
              </span>
              <span className="font-mono font-bold tabular-nums shrink-0">
                {Math.ceil(hideRemainingSec)}s
              </span>
            </div>
          ) : captureToast || abilityToast ? (
            <div
              role="status"
              onClick={() => {
                setCaptureToast(null);
                setAbilityToast(null);
              }}
              title="Pulsa para cerrar"
              className="inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-xl bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm hover:opacity-95"
            >
              <PixelSkull className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{captureToast || abilityToast}</span>
            </div>
          ) : !matchWinner &&
            isHuntPhase &&
            redLightGreenLightEnabled &&
            rlglEval &&
            (rlglEval.phase !== 'green' || myRole === 'hider') ? (
            <div
              role={rlglEval.phase === 'red' ? 'alert' : 'status'}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold shadow-sm ${
                rlglEval.phase === 'red'
                  ? 'bg-rose-600 text-white animate-pulse'
                  : rlglEval.phase === 'warning'
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              <span className="truncate">
                {rlglEval.phase === 'red'
                  ? myRole === 'hider'
                    ? isMyRlglExposed
                      ? '🔴 ¡Te moviste en Luz Roja! Revelado'
                      : `🔴 ¡LUZ ROJA! No te muevas (${Math.max(1, Math.ceil(rlglEval.phaseRemainingSec))}s)`
                    : `🔴 Luz Roja · Fugitivos quietos (${Math.max(1, Math.ceil(rlglEval.phaseRemainingSec))}s)`
                  : rlglEval.phase === 'warning'
                  ? `🟡 ¡Atención! Luz Roja en ${Math.max(1, Math.ceil(rlglEval.phaseRemainingSec))}s`
                  : `🟢 Luz Verde · Muévete (${Math.max(1, Math.ceil(rlglEval.phaseRemainingSec))}s)`}
              </span>
            </div>
          ) : antiCampWarningSec !== null || isMyCampExposed ? (
            <div
              role="alert"
              className={`inline-flex max-w-full items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold shadow-sm ${
                isMyCampExposed
                  ? 'bg-rose-600 text-white'
                  : 'bg-amber-400 text-slate-950'
              }`}
            >
              <span className="truncate">
                🚨{' '}
                {isMyCampExposed
                  ? antiCampEliminate
                    ? 'Eliminado por quietud'
                    : 'Visible por quietud'
                  : antiCampEliminate
                  ? `¡Muévete! ${antiCampWarningSec}s`
                  : `Muévete en ${antiCampWarningSec}s`}
              </span>
            </div>
          ) : !matchWinner && contractHuntEnabled && myRole === 'seeker' && myContractPlayer ? (
            <div
              role="status"
              className="inline-flex max-w-full items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/95 px-2.5 py-1 text-[11px] font-semibold text-rose-950 shadow-sm"
            >
              <Target className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-hidden="true" />
              <span className="truncate">
                {myContractPlayer.emoji} {myContractPlayer.name}
              </span>
              {myContractsCompleted > 0 && (
                <span className="font-mono text-[10px] font-bold text-rose-700 shrink-0">
                  · {myContractsCompleted}
                </span>
              )}
            </div>
          ) : !matchWinner && isHuntPhase && extractionBeacon && (isBeaconUnlocked || myRole === 'seeker') ? (
            <div
              role="status"
              className={`inline-flex max-w-full items-center gap-2 rounded-xl border px-2.5 py-1 text-[11px] font-semibold shadow-sm ${
                isBeaconUnlocked
                  ? 'border-emerald-200 bg-emerald-50/95 text-emerald-950'
                  : 'border-amber-200 bg-amber-50/95 text-amber-950'
              }`}
            >
              <Radio
                className={`h-3.5 w-3.5 shrink-0 ${
                  isBeaconUnlocked ? 'text-emerald-600' : 'text-amber-600'
                }`}
                aria-hidden="true"
              />
              <span className="truncate">
                {isBeaconUnlocked
                  ? myRole === 'hider'
                    ? `Baliza ${beaconHoldSec}s`
                    : 'Vigila baliza'
                  : `Protege futura baliza (${formatDurationSec(beaconUnlockRemainingSec)})`}
              </span>
              {beaconDistanceMeters !== null && (
                <span className="font-mono tabular-nums shrink-0">
                  {Math.round(beaconDistanceMeters)}m
                </span>
              )}
            </div>
          ) : !matchWinner && isHuntPhase && classicHintsEnabled && classicHintRevealUntilMs > nowMs ? (
            <div
              role="status"
              className="inline-flex max-w-full items-center gap-1.5 rounded-xl bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm"
            >
              <span>🧭</span>
              <span className="truncate">
                {classicHintLabel ||
                  `Pista (${Math.max(
                    1,
                    Math.ceil((classicHintRevealUntilMs - nowMs) / 1000)
                  )}s)`}
              </span>
            </div>
          ) : !matchWinner && isHuntPhase && isPanicActive ? (
            <div
              role="status"
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm"
            >
              <span>⚡ Recta final</span>
              {myRole === 'seeker' && panicTargetDistM !== null && (
                <span className="font-mono tabular-nums">
                  {panicTargetDistM}m
                </span>
              )}
            </div>
          ) : !matchWinner && isHuntPhase && hotColdInfo ? (
            <div
              role="status"
              className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1 text-[11px] font-semibold shadow-sm ${
                hotColdInfo.tone === 'burn'
                  ? 'bg-rose-600 text-white'
                  : hotColdInfo.tone === 'hot'
                  ? 'bg-orange-500 text-white'
                  : hotColdInfo.tone === 'warm'
                  ? 'bg-amber-400 text-slate-950'
                  : 'border border-slate-200 bg-white/95 text-slate-800'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="truncate">{hotColdInfo.label}</span>
                <div className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-black/20">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${hotColdInfo.heatPercent}%`,
                      background:
                        'linear-gradient(90deg, #38BDF8 0%, #FACC15 55%, #F43F5E 100%)',
                    }}
                  />
                </div>
                <span className="font-mono text-[10px] tabular-nums shrink-0">
                  {hotColdTrend === 'approaching'
                    ? '📈'
                    : hotColdTrend === 'receding'
                    ? '📉'
                    : '•'}{' '}
                  {Math.round(hotColdInfo.dist)}m
                </span>
              </div>
              <button
                type="button"
                onClick={() => setThermalSoundOn((v) => !v)}
                aria-label={thermalSoundOn ? 'Silenciar pulso térmico' : 'Activar pulso térmico'}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-black/15 hover:bg-black/25"
              >
                {thermalSoundOn ? (
                  <Volume2 className="h-3 w-3" />
                ) : (
                  <VolumeX className="h-3 w-3 opacity-70" />
                )}
              </button>
            </div>
          ) : null}

          {/* Brújula táctica (solo si el usuario la enciende) */}
          {pocketCompassOn && pocketGuidance && !matchWinner && !myCaughtRecord && (
            <div
              role="status"
              className="flex items-center justify-between gap-2.5 rounded-xl bg-slate-900/95 px-3 py-1.5 text-xs text-white shadow-md backdrop-blur-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-300">
                  <Navigation
                    className="h-3.5 w-3.5 transition-transform duration-150"
                    style={{
                      transform: `rotate(${Math.round(pocketGuidance.relDeg)}deg)`,
                    }}
                    aria-hidden="true"
                  />
                </div>
                <div className="min-w-0 flex items-baseline gap-1.5">
                  <span className="truncate font-semibold">{pocketGuidance.label}</span>
                  <span className="font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
                    · {pocketGuidance.distM}m {pocketGuidance.cardinal}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setPocketVoiceOn((v) => !v)}
                  aria-label={
                    pocketVoiceOn ? 'Silenciar voz' : 'Activar avisos por voz'
                  }
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  {pocketVoiceOn ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5 text-slate-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setPocketCompassOn(false)}
                  aria-label="Desactivar brújula"
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {showLowBatteryBanner && myBatteryState && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50/95 px-2.5 py-1.5 text-xs font-semibold text-amber-950 shadow-sm backdrop-blur-xs"
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                <BatteryLow className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span className="truncate">
                  Batería baja ({myBatteryState.level}%)
                </span>
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleApplyBatterySaver}
                  className="rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                >
                  Ahorrar batería
                </button>
                <button
                  type="button"
                  onClick={() => setLowBatteryBannerDismissed(true)}
                  aria-label="Cerrar aviso de batería"
                  className="flex h-6 w-6 items-center justify-center rounded-md text-amber-800 hover:bg-amber-200/60"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {gpsError && activeTab === 'map' && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/95 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-xs">
              <span>{gpsError}</span>
              <button
                type="button"
                onClick={handleRetryGps}
                className="shrink-0 rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
              >
                Reintentar
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Controles flotantes del mapa en zona de pulgar */}
      <div className="pointer-events-none relative z-10 flex-1">
        {activeTab === 'map' && (
          <>
            {/* Indicador direccional en el borde cuando la zona de juego queda fuera de pantalla */}
            {zoneEdgeIndicator && (
              <button
                type="button"
                onClick={handleCenterZone}
                aria-label={`Ir a la zona segura (${formatRadius(zoneEdgeIndicator.distanceM)})`}
                title="Ir a la zona de juego"
                style={{
                  left: `${zoneEdgeIndicator.x}px`,
                  top: `${zoneEdgeIndicator.y}px`,
                  transform: 'translate(-50%, -50%)',
                }}
                className="pointer-events-auto absolute z-20 inline-flex items-center gap-1 rounded-full border border-violet-300 bg-violet-600/95 px-2 py-1 text-[10px] font-bold text-white shadow-lg backdrop-blur-xs hover:bg-violet-700"
              >
                <span
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white/20"
                  style={{
                    transform: `rotate(${zoneEdgeIndicator.angleDeg}deg)`,
                  }}
                >
                  <ArrowUp className="h-3 w-3" aria-hidden="true" />
                </span>
                <span className="font-mono tabular-nums">
                  {zoneEdgeIndicator.distanceM >= 1000
                    ? `${(zoneEdgeIndicator.distanceM / 1000).toFixed(1)}km`
                    : `${zoneEdgeIndicator.distanceM}m`}
                </span>
              </button>
            )}

            {/* Esquina inferior izquierda: Habilidades, Captura y/o Espectador/Joystick */}
            <div className="pointer-events-auto absolute left-2.5 bottom-2.5 sm:left-4 sm:bottom-3.5 z-20 flex flex-col items-start gap-1.5">
              {nearestCatchableHider && (
                <button
                  type="button"
                  disabled={busyCatchId === nearestCatchableHider.player.id}
                  onClick={() => {
                    if (
                      confirmProximityCatchId === nearestCatchableHider.player.id
                    ) {
                      setConfirmProximityCatchId(null);
                      void handleCatchPlayer(
                        nearestCatchableHider.player.id,
                        currentPlayerId
                      );
                    } else {
                      setConfirmProximityCatchId(nearestCatchableHider.player.id);
                    }
                  }}
                  className={`inline-flex h-8 max-w-[215px] items-center gap-1.5 rounded-xl px-2.5 text-[11px] font-bold text-white shadow-md transition-colors ${
                    confirmProximityCatchId === nearestCatchableHider.player.id
                      ? 'bg-amber-600 hover:bg-amber-700 animate-pulse'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <span className="shrink-0">{nearestCatchableHider.player.emoji}</span>
                  <span className="truncate">
                    {confirmProximityCatchId === nearestCatchableHider.player.id
                      ? `¿${infectionModeEnabled ? 'Infectar' : 'Pillar'} a ${nearestCatchableHider.player.name}?`
                      : `⚡ ${nearestCatchableHider.player.name} · ${nearestCatchableHider.distM}m`}
                  </span>
                </button>
              )}

              {myRole === 'seeker' && !allHidersCaught && !isSpectator && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMapTools(false);
                    setActiveTab('players');
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-rose-600 px-2.5 text-[11px] font-semibold text-white shadow-md hover:bg-rose-700"
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {infectionModeEnabled ? 'Infectar' : 'Capturar'} ({hiderStats.activeHiders})
                  </span>
                </button>
              )}

              {isActiveSpectator && (() => {
                const followedPlayer = spectatorFollowId
                  ? players.find((p) => p.id === spectatorFollowId)
                  : null;
                const liveSpectateTargets = players.filter(
                  (p) => !caughtMap[p.id] && Boolean(otherLocations[p.id])
                );
                return (
                  <div className="relative flex flex-col items-start gap-1">
                    {showSpectatorCamMenu && (
                      <div className="w-40 max-h-40 overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-1 shadow-lg backdrop-blur-xs space-y-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setSpectatorFollowId(null);
                            setShowSpectatorCamMenu(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[11px] font-semibold transition-colors ${
                            !spectatorFollowId
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span>👁️ Vista libre</span>
                        </button>
                        {liveSpectateTargets.map((p) => {
                          const pRole = match?.roles?.[p.id] ?? 'hider';
                          const active = spectatorFollowId === p.id;
                          const loc = otherLocations[p.id];
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                setSpectatorFollowId(p.id);
                                setShowSpectatorCamMenu(false);
                                if (loc && mapRef.current) {
                                  mapRef.current.panTo([loc.lat, loc.lng], { animate: true });
                                }
                              }}
                              className={`flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[11px] font-semibold transition-colors ${
                                active
                                  ? 'bg-amber-50 text-amber-950'
                                  : 'text-slate-800 hover:bg-slate-100'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                  pRole === 'seeker' ? 'bg-rose-500' : 'bg-emerald-500'
                                }`}
                                aria-hidden="true"
                              />
                              <span className="shrink-0 text-xs leading-none">{p.emoji}</span>
                              <span className="truncate">{p.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setShowSpectatorCamMenu((cur) => !cur)}
                        className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold shadow-sm backdrop-blur-xs transition-colors ${
                          followedPlayer
                            ? 'border-amber-300 bg-amber-50/95 text-amber-950'
                            : 'border-slate-200/90 bg-white/95 text-slate-800 hover:bg-slate-50'
                        }`}
                      >
                        <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="max-w-[82px] truncate">
                          {followedPlayer
                            ? `${followedPlayer.emoji} ${followedPlayer.name}`
                            : `Vista libre (${liveSpectateTargets.length})`}
                        </span>
                      </button>
                      {followedPlayer && (
                        <button
                          type="button"
                          title="Volver a vista libre"
                          aria-label="Volver a vista libre"
                          onClick={() => {
                            setSpectatorFollowId(null);
                            setShowSpectatorCamMenu(false);
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200/90 bg-white/95 text-[11px] font-bold text-slate-700 shadow-sm hover:bg-slate-100"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {!matchWinner &&
                isHuntPhase &&
                !myCaughtRecord &&
                abilitiesEnabled &&
                !(allowTestJoystick && joystickActive) && (
                  <div className="flex flex-wrap items-center gap-1">
                    {myRole === 'hider' ? (
                      <>
                        {stealthStillEnabled && (
                          <button
                            type="button"
                            onClick={() => {
                              setMyCrouchMode((prev) => {
                                const next = !prev;
                                playStealthToggleSound(next);
                                if (next && slowStealthSinceRef.current === null) {
                                  slowStealthSinceRef.current = Date.now();
                                }
                                return next;
                              });
                            }}
                            title="Caminar despacio / modo sigilo"
                            className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-[11px] font-semibold shadow-sm backdrop-blur-xs transition-colors ${
                              isMyStealthStill
                                ? 'border-emerald-500 bg-emerald-600 text-white'
                                : myCrouchMode
                                ? 'border-amber-300 bg-amber-50/95 text-amber-950'
                                : 'border-slate-200 bg-white/95 text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <span>
                              {isMyStealthStill
                                ? '🥷 Sigilo ON'
                                : myCrouchMode
                                ? '🥷 Sigilo...'
                                : '🥷 Paso sigilo'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={abilityBusy || abilitiesRemaining <= 0}
                          onClick={() => void handleUseAbility('decoy')}
                          title={`Señuelo (${abilitiesRemaining}/${abilitiesMax})`}
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-violet-200 bg-white/95 px-2.5 text-[11px] font-semibold text-violet-900 shadow-sm backdrop-blur-xs hover:bg-violet-50 disabled:opacity-45"
                        >
                          <span>🎭 Señuelo</span>
                          <span className="font-mono text-[10px] text-violet-600 tabular-nums">
                            {abilitiesRemaining}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={abilityBusy || abilitiesRemaining <= 0 || isMyCloakActive}
                          onClick={() => void handleUseAbility('cloak')}
                          title="Silencio de radar"
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-sky-200 bg-white/95 px-2.5 text-[11px] font-semibold text-sky-900 shadow-sm backdrop-blur-xs hover:bg-sky-50 disabled:opacity-45"
                        >
                          <span>
                            {isMyCloakActive ? `🫥 ${myCloakRemainingSec}s` : '🫥 Silencio'}
                          </span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={abilityBusy || abilitiesRemaining <= 0}
                          onClick={() => void handleUseAbility('sonar')}
                          title={`Sonar (${abilitiesRemaining}/${abilitiesMax})`}
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-rose-200 bg-white/95 px-2.5 text-[11px] font-semibold text-rose-900 shadow-sm backdrop-blur-xs hover:bg-rose-50 disabled:opacity-45"
                        >
                          <span>📡 Sonar</span>
                          <span className="font-mono text-[10px] text-rose-600 tabular-nums">
                            {abilitiesRemaining}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={abilityBusy || abilitiesRemaining <= 0 || isQuickScanActive}
                          onClick={() => void handleUseAbility('scan')}
                          title="Rastreo rápido"
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-amber-200 bg-white/95 px-2.5 text-[11px] font-semibold text-amber-900 shadow-sm backdrop-blur-xs hover:bg-amber-50 disabled:opacity-45"
                        >
                          <span>
                            {isQuickScanActive ? '⚡ Activo' : '⚡ Rastreo'}
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                )}

              {allowTestJoystick && joystickActive && (
                <VirtualJoystick
                  initialSpeedId={testJoystickDefaultSpeed}
                  followMap={joystickFollowMap}
                  onToggleFollowMap={() => setJoystickFollowMap((v) => !v)}
                  onMove={handleJoystickMove}
                  onClose={handleToggleJoystick}
                />
              )}
            </div>

            {/* Esquina inferior derecha: barra compacta de iconos + panel agrupado */}
            <div className="pointer-events-auto absolute right-2.5 bottom-2.5 sm:right-4 sm:bottom-3.5 z-20 flex flex-col items-end gap-1.5">
              <VoiceCallWidget
                channel={voiceChannel}
                radioModeEnabled={effectiveRadioModeEnabled}
                radioAudience={effectiveRadioAudience}
                snapshot={voiceSnapshot}
                callNotice={voiceCallNotice}
                onDismissNotice={() => setVoiceCallNotice(null)}
                onJoin={() => void handleJoinVoiceCall(false)}
                onJoinListenOnly={() => void handleJoinVoiceCall(true)}
                onLeave={handleLeaveVoiceCall}
                onToggleMute={handleToggleVoiceMute}
                onToggleSpeaker={handleToggleVoiceSpeaker}
                onTogglePttMode={handleToggleVoicePttMode}
                onPttChange={handleVoicePttChange}
                onUnlockAudio={handleUnlockVoiceAudio}
                onReconnect={handleReconnectVoice}
              />

              {showMapTools && (
                <div className="w-52 rounded-2xl border border-slate-200 bg-white/95 p-2.5 shadow-xl backdrop-blur-md space-y-2 text-[11px]">
                  <div className="grid grid-cols-2 gap-1.5">
                    {!isSpectator && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleTogglePocketCompass();
                          setShowMapTools(false);
                        }}
                        className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2 font-semibold transition-colors ${
                          pocketCompassOn
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Brújula</span>
                      </button>
                    )}

                    {allowTestJoystick && (!isSpectator || sandboxUnlocked) && (
                      <button
                        type="button"
                        onClick={() => {
                          handleToggleJoystick();
                          setShowMapTools(false);
                        }}
                        className={`flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2 font-semibold transition-colors ${
                          joystickActive
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Gamepad2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Mando</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleZoom(-1)}
                      aria-label="Alejar mapa"
                      className="flex h-8 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Alejar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleZoom(1)}
                      aria-label="Acercar mapa"
                      className="flex h-8 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Acercar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleMapOrientation()}
                      className={`flex h-8 items-center justify-center gap-1 rounded-xl border px-2 font-semibold transition-colors ${
                        isHeadingMap
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{isHeadingMap ? 'Hacia mí' : 'Norte'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cur = loadPreferences();
                        savePreferences({
                          ...cur,
                          voiceAlertsEnabled: !cur.voiceAlertsEnabled,
                        });
                      }}
                      className={`flex h-8 items-center justify-center gap-1 rounded-xl border px-2 font-semibold transition-colors ${
                        appPrefs.voiceAlertsEnabled
                          ? 'border-sky-600 bg-sky-50 text-sky-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {appPrefs.voiceAlertsEnabled ? (
                        <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{appPrefs.voiceAlertsEnabled ? 'Voz ON' : 'Voz OFF'}</span>
                    </button>
                  </div>

                  {abilitiesEnabled &&
                    isHuntPhase &&
                    !myCaughtRecord &&
                    allowTestJoystick &&
                    joystickActive && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-100">
                        {myRole === 'hider' ? (
                          <>
                            <button
                              type="button"
                              disabled={abilityBusy || abilitiesRemaining <= 0}
                              onClick={() => void handleUseAbility('decoy')}
                              className="h-8 rounded-xl border border-violet-200 bg-violet-50 px-2 font-semibold text-violet-900 disabled:opacity-45"
                            >
                              🎭 Señuelo ({abilitiesRemaining})
                            </button>
                            <button
                              type="button"
                              disabled={abilityBusy || abilitiesRemaining <= 0 || isMyCloakActive}
                              onClick={() => void handleUseAbility('cloak')}
                              className="h-8 rounded-xl border border-sky-200 bg-sky-50 px-2 font-semibold text-sky-900 disabled:opacity-45"
                            >
                              {isMyCloakActive ? `🫥 ${myCloakRemainingSec}s` : '🫥 Silencio'}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={abilityBusy || abilitiesRemaining <= 0}
                              onClick={() => void handleUseAbility('sonar')}
                              className="h-8 rounded-xl border border-rose-200 bg-rose-50 px-2 font-semibold text-rose-900 disabled:opacity-45"
                            >
                              📡 Sonar ({abilitiesRemaining})
                            </button>
                            <button
                              type="button"
                              disabled={abilityBusy || abilitiesRemaining <= 0 || isQuickScanActive}
                              onClick={() => void handleUseAbility('scan')}
                              className="h-8 rounded-xl border border-amber-200 bg-amber-50 px-2 font-semibold text-amber-900 disabled:opacity-45"
                            >
                              {isQuickScanActive ? '⚡ Activo' : '⚡ Rastreo'}
                            </button>
                          </>
                        )}
                      </div>
                    )}

                  {sandboxUnlocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowMapTools(false);
                        setShowSandboxModal(true);
                      }}
                      className="flex w-full h-8 items-center justify-center gap-1.5 rounded-xl bg-violet-600 px-2 font-semibold text-white hover:bg-violet-700"
                    >
                      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Lab Solo</span>
                    </button>
                  )}

                  {(extractionBeacon ||
                    fogEnabled ||
                    radarEnabled ||
                    trailEnabled ||
                    isMyStealthStill ||
                    classicHintsEnabled) && (
                    <div className="border-t border-slate-100 pt-1.5 text-[10px] text-slate-500 flex flex-wrap gap-x-2 gap-y-0.5">
                      {extractionBeacon &&
                        !isBeaconUnlocked &&
                        isHuntPhase &&
                        (myRole === 'seeker' || isSpectator) && (
                          <span className="font-semibold text-slate-700">
                            🚩 {formatDurationSec(beaconUnlockRemainingSec)}
                            {beaconDistanceMeters !== null
                              ? ` · ${Math.round(beaconDistanceMeters)}m`
                              : ''}
                          </span>
                        )}
                      {classicHintsEnabled && isHuntPhase && (
                        <span>
                          🧭{' '}
                          {Math.max(
                            1,
                            Math.ceil(
                              classicHintIntervalSec -
                                (huntElapsedSec % classicHintIntervalSec)
                            )
                          )}
                          s
                        </span>
                      )}
                      {fogEnabled && <span>⚡ Pulso {fogRadiusM}m</span>}
                      {radarEnabled && <span>📡 {radarIntervalSec}s</span>}
                      {trailEnabled && <span>👣 {trailDurationSec}s</span>}
                      {isMyStealthStill && <span>🥷 Sigilo ON</span>}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowMapTools((v) => !v)}
                aria-label="Herramientas del mapa"
                aria-expanded={showMapTools}
                title="Herramientas"
                className={`relative flex h-9 w-9 items-center justify-center rounded-xl border shadow-md transition-colors ${
                  showMapTools || pocketCompassOn || joystickActive
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200/90 bg-white/95 text-slate-700 hover:bg-white'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
                {sandboxUnlocked && !showMapTools && (
                  <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-violet-500" />
                )}
              </button>

              {chatAllowed && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMapTools(false);
                    setShowChatDrawer(true);
                  }}
                  aria-label="Chat de sala"
                  title="Chat"
                  className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-white/95 text-slate-700 shadow-md hover:bg-white"
                >
                  <MessageSquare className="h-4 w-4" />
                  {unreadChatCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-emerald-600 px-1 font-mono text-[9px] font-bold text-white">
                      {unreadChatCount > 9 ? '9+' : unreadChatCount}
                    </span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleToggleMapOrientation()}
                aria-label={
                  isHeadingMap
                    ? 'Mapa hacia donde miro (pulsar para Norte arriba)'
                    : 'Mapa Norte arriba (pulsar para orientar hacia donde miro)'
                }
                title={
                  isHeadingMap
                    ? 'Orientación: hacia donde miras (pulsar para Norte arriba)'
                    : 'Orientación: Norte arriba (pulsar para girar con tu móvil)'
                }
                className={`relative flex h-9 w-9 items-center justify-center rounded-xl border shadow-md transition-colors ${
                  isHeadingMap
                    ? 'border-slate-900 bg-slate-900 text-emerald-300'
                    : 'border-slate-200/90 bg-white/95 text-slate-700 hover:bg-white'
                }`}
              >
                <Compass
                  className="h-4 w-4 transition-transform duration-150"
                  style={
                    isHeadingMap
                      ? { transform: `rotate(${-headingRotDeg}deg)` }
                      : undefined
                  }
                  aria-hidden="true"
                />
                {!isHeadingMap && (
                  <span className="pointer-events-none absolute -top-1 -right-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-slate-800 px-0.5 font-mono text-[8px] font-bold text-white">
                    N
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleCenterZone}
                aria-label="Ver zona de juego"
                title="Ver zona"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/90 bg-white/95 text-violet-600 shadow-md hover:bg-white"
              >
                <Target className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={handleCenterMyGps}
                aria-label="Mi ubicación"
                title="Mi ubicación"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md hover:bg-emerald-700"
              >
                <LocateFixed className="h-4 w-4" />
              </button>
            </div>
          </>
        )}

        {/* Paneles de las pestañas inferiores */}
        {activeTab !== 'map' && (
          <div className="pointer-events-auto absolute inset-x-0 bottom-0 top-2 flex items-end justify-center px-2 sm:px-4 pb-2">
            <section
              aria-label={
                activeTab === 'players'
                  ? 'Jugadores en partida'
                  : activeTab === 'storm'
                  ? 'Fases de tormenta'
                  : 'Opciones de partida'
              }
              className="flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 shrink-0">
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {activeTab === 'players'
                      ? `Jugadores (${players.length})`
                      : activeTab === 'storm'
                      ? 'Zonas de tormenta'
                      : 'Opciones'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {activeTab === 'players'
                      ? infectionModeEnabled && infectedCount > 0
                        ? `${hiderStats.activeHiders} fugitivos libres · ${infectedCount} infectados`
                        : `${hiderStats.activeHiders} de ${hiderStats.totalHiders} fugitivos libres`
                      : activeTab === 'storm'
                      ? `Tiempo restante: ${formatDurationSec(roundRemainingSec)}`
                      : `Sala ${room.code} · ${room.rules.roundDuration} min`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('map')}
                  aria-label="Volver al mapa"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="overflow-y-auto">
                {/* PESTAÑA JUGADORES */}
                {activeTab === 'players' && (
                  <ul className="divide-y divide-slate-100">
                    {players.map((p) => {
                      const isSelf = p.id === currentPlayerId;
                      const pRole = match?.roles?.[p.id] ?? 'hider';
                      const caughtInfo = caughtMap[p.id];
                      const infectedInfo = infectedMap[p.id];
                      const catcherName =
                        caughtInfo &&
                        caughtInfo.byPlayerId !== 'storm' &&
                        caughtInfo.byPlayerId !== 'anticheat' &&
                        caughtInfo.byPlayerId !== 'photo' &&
                        caughtInfo.byPlayerId !== 'camp' &&
                        caughtInfo.byPlayerId !== 'red_light' &&
                        caughtInfo.byPlayerId !== 'late_join'
                          ? players.find((x) => x.id === caughtInfo.byPlayerId)
                              ?.name || 'Buscador'
                          : null;
                      const infectorName = infectedInfo
                        ? players.find((x) => x.id === infectedInfo.byPlayerId)
                            ?.name || 'Buscador'
                        : null;
                      const loc = otherLocations[p.id];
                      const otherExposed = Boolean(
                        !caughtInfo &&
                          loc &&
                          Date.now() - loc.updatedAt <= 35000 &&
                          loc.stormExposed
                      );
                      const otherLocOff = Boolean(
                        locationGuardEnabled &&
                          !caughtInfo &&
                          ((isSelf &&
                            (myLocationStatus === 'disabled' || Boolean(gpsError))) ||
                            (!isSelf &&
                              (peerLocationStatuses[p.id] === 'disabled' ||
                                (loc &&
                                  Date.now() - loc.updatedAt <= 45000 &&
                                  loc.locationDisabled))))
                      );
                      const seekerCanCatchThis =
                        !isSpectator &&
                        myRole === 'seeker' &&
                        !isSelf &&
                        pRole === 'hider' &&
                        !caughtInfo;
                      const hiderCanReportSelf =
                        isSelf && myRole === 'hider' && !caughtInfo;

                      const pCosmetics = effectivePlayerCosmetics[p.id];

                      return (
                        <li
                          key={p.id}
                          className={`px-4 py-3 space-y-2 ${
                            caughtInfo ? 'bg-slate-50/70' : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <PlayerAvatar
                                emoji={p.emoji}
                                color={p.color}
                                size="sm"
                                name={p.name}
                                eliminated={Boolean(caughtInfo)}
                                photoUrl={pCosmetics?.avatarPhoto}
                                avatarEffectId={pCosmetics?.avatarEffectId}
                                platinumAvatar={pCosmetics?.platinumAvatar}
                              />
                              <div className="min-w-0">
                                <PlayerCosmeticName
                                  name={p.name}
                                  cosmetics={pCosmetics}
                                  eliminated={Boolean(caughtInfo)}
                                  compactTitle
                                />
                                <p className="text-xs text-slate-500">
                                  {p.is_host && (
                                    <span className="inline-flex items-center gap-0.5 text-amber-600 mr-1.5">
                                      <Crown className="h-3 w-3" aria-hidden="true" />
                                      Anfitrión ·
                                    </span>
                                  )}
                                  {isSelf && (
                                    <span className="font-medium text-emerald-700 mr-1.5">
                                      Tú ({isSpectator ? 'Espectador' : myRole === 'seeker' ? 'Buscador' : 'Fugitivo'})
                                    </span>
                                  )}
                                  {isSpectator && !isSelf && !caughtInfo && (
                                    <span
                                      className={`font-semibold mr-1.5 ${
                                        pRole === 'seeker'
                                          ? 'text-rose-600'
                                          : 'text-emerald-700'
                                      }`}
                                    >
                                      {pRole === 'seeker' ? 'Buscador' : 'Fugitivo'}
                                    </span>
                                  )}
                                  {caughtInfo && (
                                    <span className="text-slate-600">
                                      {caughtInfo.byPlayerId === 'late_join'
                                        ? 'Espectador · Entró tarde'
                                        : caughtInfo.byPlayerId === 'storm'
                                        ? 'Eliminado · Tormenta'
                                        : caughtInfo.byPlayerId === 'anticheat'
                                        ? 'Eliminado · GPS apagado'
                                        : caughtInfo.byPlayerId === 'photo'
                                        ? 'Eliminado · Sin foto'
                                        : caughtInfo.byPlayerId === 'camp'
                                        ? 'Eliminado · Quietud'
                                        : caughtInfo.byPlayerId === 'red_light'
                                        ? 'Eliminado · Luz Roja'
                                        : `Eliminado · Pillado por ${catcherName}`}
                                    </span>
                                  )}
                                  {!caughtInfo && myContractTargetId === p.id && (
                                    <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-700 mr-1.5">
                                      🎯 Tu objetivo
                                    </span>
                                  )}
                                  {!caughtInfo && infectedInfo && (
                                    <span className="font-medium text-rose-600">
                                      Buscador · Infectado por {infectorName}
                                    </span>
                                  )}
                                  {!caughtInfo && otherExposed && (
                                    <span className="text-violet-700 ml-1">
                                      · En tormenta
                                    </span>
                                  )}
                                  {otherLocOff && (
                                    <span className="text-rose-600 ml-1">
                                      · GPS apagado
                                    </span>
                                  )}
                                  {(() => {
                                    const bAlert = batteryOrOfflineAlerts.find(
                                      (a) => a.id === p.id
                                    );
                                    if (!bAlert) return null;
                                    return (
                                      <span className="text-amber-700 font-semibold ml-1">
                                        · {bAlert.kind === 'offline' ? '📵' : '🪫'}{' '}
                                        {bAlert.detail}
                                      </span>
                                    );
                                  })()}
                                  {!isBotPlayerId(p.id) &&
                                    typeof playerLatencies[p.id] === 'number' && (
                                      <span
                                        className={`font-mono tabular-nums ml-1 ${getLatencyColorClass(
                                          playerLatencies[p.id]
                                        )}`}
                                        title="Latencia de red"
                                      >
                                        · {formatLatencyMs(playerLatencies[p.id])}
                                      </span>
                                    )}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isActiveSpectator && !caughtInfo && loc && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSpectatorFollowId(p.id);
                                    setActiveTab('map');
                                    mapRef.current?.panTo([loc.lat, loc.lng], {
                                      animate: true,
                                    });
                                  }}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
                                >
                                  <Eye className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                                  <span>Seguir</span>
                                </button>
                              )}

                              {seekerCanCatchThis && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmCatchId(
                                      confirmCatchId === p.id ? null : p.id
                                    )
                                  }
                                  disabled={busyCatchId === p.id}
                                  className="min-h-[36px] rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap"
                                >
                                  {infectionModeEnabled ? 'Infectar' : 'Pillado'}
                                </button>
                              )}

                              {sandboxUnlocked &&
                                isBotPlayerId(p.id) &&
                                !caughtInfo &&
                                !matchWinner &&
                                !seekerCanCatchThis && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDebugCatchBot(p.id)}
                                    disabled={busyCatchId === p.id}
                                    title="Cazar o eliminar este bot desde Debug sin importar tu bando"
                                    className="min-h-[36px] rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-900 hover:bg-violet-100 whitespace-nowrap"
                                  >
                                    {pRole === 'seeker'
                                      ? '💀 Eliminar (Debug)'
                                      : infectionModeEnabled
                                      ? '🧟 Infectar (Debug)'
                                      : '🎯 Cazar (Debug)'}
                                  </button>
                                )}

                              {hiderCanReportSelf && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmCatchId(
                                      confirmCatchId === p.id ? null : p.id
                                    )
                                  }
                                  disabled={busyCatchId === p.id}
                                  className="min-h-[36px] rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
                                >
                                  Me han pillado
                                </button>
                              )}

                              {(caughtInfo || infectedInfo) &&
                                caughtInfo?.byPlayerId !== 'late_join' &&
                                isHost &&
                                canSpectatorPerformAction('undo_elimination', {
                                  isSpectator,
                                  isSelf,
                                  sandboxUnlocked,
                                }) && (
                                  <button
                                    type="button"
                                    onClick={() => handleUndo(p.id)}
                                    disabled={busyCatchId === p.id}
                                    title={
                                      infectedInfo
                                        ? 'Deshacer infección'
                                        : 'Deshacer eliminación'
                                    }
                                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    <span>Deshacer</span>
                                  </button>
                                )}
                            </div>
                          </div>

                          {confirmCatchId === p.id && (
                            <div className="flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs">
                              <span className="font-semibold text-rose-900">
                                {isSelf
                                  ? infectionModeEnabled
                                    ? '¿Confirmar que te han pillado? Pasarás a ser buscador.'
                                    : '¿Confirmar que te han pillado?'
                                  : infectionModeEnabled
                                  ? `¿Confirmas que infectaste a ${p.name}? Pasará a ser buscador.`
                                  : `¿Confirmas que pillaste a ${p.name}?`}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setConfirmCatchId(null)}
                                  className="min-h-[32px] rounded-lg border border-slate-200 bg-white px-2.5 font-semibold text-slate-700"
                                >
                                  No
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCatchPlayer(
                                      p.id,
                                      isSelf
                                        ? players.find(
                                            (x) =>
                                              (match?.roles?.[x.id] ??
                                                'hider') === 'seeker'
                                          )?.id || currentPlayerId
                                        : currentPlayerId
                                    )
                                  }
                                  disabled={busyCatchId === p.id}
                                  className="min-h-[32px] rounded-lg bg-rose-600 px-2.5 font-semibold text-white hover:bg-rose-700"
                                >
                                  Confirmar
                                </button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* PESTAÑA TORMENTA */}
                {activeTab === 'storm' && (
                  <ol className="divide-y divide-slate-100">
                    {phaseTimeline.map((item) => {
                      const isCurrent = item.idx === snapshot.phaseIndex;
                      const isDone = item.idx < snapshot.phaseIndex;
                      return (
                        <li
                          key={item.zone.id}
                          className={`flex items-center justify-between gap-3 px-4 py-3 ${
                            isCurrent
                              ? 'bg-violet-50/60'
                              : isDone
                              ? 'opacity-50'
                              : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex h-8 w-8 items-center justify-center rounded-lg font-mono text-xs font-bold ${
                                isCurrent
                                  ? 'bg-violet-600 text-white'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              Z{item.idx + 1}
                            </span>
                            <div>
                              <p className="text-sm font-semibold text-slate-900">
                                Radio {formatRadius(item.zone.radius)}
                              </p>
                              <p className="text-xs text-slate-500">
                                Espera {formatDurationSec(item.zone.waitTimeSec)}
                                {item.hasNext
                                  ? ` · Cierre ${formatDurationSec(
                                      activeZones[item.idx + 1].shrinkTimeSec
                                    )}`
                                  : ' · Zona final'}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`text-xs font-semibold shrink-0 ${
                              isCurrent
                                ? 'rounded-md bg-violet-100 px-2 py-0.5 text-violet-800'
                                : isDone
                                ? 'text-slate-400'
                                : 'text-slate-500'
                            }`}
                          >
                            {isCurrent
                              ? 'Activa'
                              : isDone
                              ? 'Completada'
                              : 'Pendiente'}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {/* PESTAÑA OPCIONES */}
                {activeTab === 'match' && (
                  <div className="p-4 space-y-4">
                    <dl className="divide-y divide-slate-100 text-sm">
                      <div className="flex items-center justify-between gap-3 py-2">
                        <dt className="text-slate-500">Tu rol</dt>
                        <dd className="font-semibold text-slate-900 text-right">
                          {isSpectator
                            ? 'Espectador (Eliminado · Anti-trampas)'
                            : myRole === 'seeker'
                            ? 'Buscador'
                            : 'Fugitivo'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3 py-2">
                        <dt className="text-slate-500">Señal GPS</dt>
                        <dd className="font-mono text-xs font-semibold text-slate-900 text-right">
                          {isSpectator
                            ? 'Oculta (Modo Espectador)'
                            : joystickActive
                            ? 'Mando virtual'
                            : myPos
                            ? `Suavizado (±${Math.round(myPos.accuracy)}m${
                                gpsRejectedJumps > 0
                                  ? ` · ${gpsRejectedJumps} saltos filtrados`
                                  : ''
                              })`
                            : gpsError || 'Buscando...'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3 py-2">
                        <dt className="text-slate-500">Fuera de zona</dt>
                        <dd className="font-mono text-xs font-semibold text-slate-900 text-right">
                          {stormGraceMaxSec} s
                        </dd>
                      </div>
                    </dl>

                    <div className="space-y-2 border-t border-slate-100 pt-3">
                      {hunterPhotoEnabled &&
                        !isSpectator &&
                        (isHost || myRole === 'seeker') &&
                        isHuntPhase &&
                        !matchWinner &&
                        !isPhotoWindowOrReview && (
                          <button
                            type="button"
                            onClick={() => void onStartPhotoChallenge(hunterPhotoWindowSec)}
                            className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Reto foto ({hunterPhotoWindowSec} s)</span>
                          </button>
                        )}

                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await startBackgroundKeepAlive();
                          setBgKeepAliveOn(ok);
                          const perm = await requestBackgroundNotificationPermission();
                          setNotifPerm(perm);
                        }}
                        className={`flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                          bgKeepAliveOn && notifPerm === 'granted'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {bgKeepAliveOn && notifPerm === 'granted'
                            ? 'Avisos en 2.º plano activos'
                            : 'Activar avisos en 2.º plano'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowSettingsModal(true)}
                        className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Ajustes de app</span>
                      </button>

                      {isHost &&
                        (confirmAction === 'end' ? (
                          <div className="rounded-xl bg-slate-100 p-3 space-y-2">
                            <p className="text-xs font-semibold text-slate-900">
                              ¿Terminar la partida?
                            </p>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmAction(null)}
                                disabled={busyAction}
                                className="min-h-[36px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={handleConfirmEnd}
                                disabled={busyAction}
                                className="min-h-[36px] flex-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
                              >
                                {busyAction ? 'Finalizando...' : 'Terminar'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmAction('end')}
                            className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            <Flag className="h-4 w-4" aria-hidden="true" />
                            <span>Terminar partida</span>
                          </button>
                        ))}

                      {confirmAction === 'leave' ? (
                        <div className="rounded-xl bg-rose-50 p-3 space-y-2">
                          <p className="text-xs font-semibold text-rose-900">
                            {isHost
                              ? '¿Cerrar la sala para todos?'
                              : '¿Salir de la partida?'}
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmAction(null)}
                              disabled={busyAction}
                              className="min-h-[36px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={handleConfirmLeave}
                              disabled={busyAction}
                              className="min-h-[36px] flex-1 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700"
                            >
                              {busyAction ? 'Saliendo...' : 'Salir'}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmAction('leave')}
                          className="flex w-full min-h-[40px] items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          <LogOut className="h-4 w-4" aria-hidden="true" />
                          <span>{isHost ? 'Cerrar sala' : 'Salir'}</span>
                        </button>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-400">
                        <span className="font-mono">v{APP_VERSION}</span>
                        <span>{APP_AUTHOR}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Navegación inferior compacta */}
      <nav
        aria-label="Pestañas de partida"
        className="relative z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-4 gap-1 px-2 py-0.5 pb-safe">
          {(
            [
              { id: 'map', label: 'Mapa', Icon: MapIcon },
              {
                id: 'players',
                label: `Jugadores (${players.length})`,
                Icon: Users,
              },
              { id: 'storm', label: 'Zonas', Icon: Compass },
              { id: 'match', label: 'Ajustes', Icon: Settings },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setConfirmAction(null);
                  setConfirmCatchId(null);
                  setShowMapTools(false);
                  setActiveTab(id);
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {isMyLocationTampered && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Ubicación desactivada"
          className="fixed inset-0 z-[48] flex h-[100dvh] w-full flex-col items-center justify-center bg-slate-900/80 px-6 text-center backdrop-blur-xs select-none"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
              <MapPinOff className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-bold text-slate-900">
                Ubicación apagada
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Tu último punto GPS se mostró a la sala. Activa el permiso de ubicación para seguir jugando.
              </p>
            </div>
            {myRole === 'hider' && (
              <div className="rounded-xl bg-rose-50 px-4 py-3">
                <p className="text-xs font-medium text-rose-800">
                  Eliminación automática en
                </p>
                <p className="font-mono text-3xl font-bold tabular-nums text-rose-600 mt-0.5">
                  {Math.ceil(locGraceRemainingSec)} s
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                handleCenterMyGps();
                void onRecheckLocation?.();
              }}
              className="w-full min-h-[44px] rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700"
            >
              Activar ubicación
            </button>
          </div>
        </div>
      )}

      {showEliminationOverlay && myCaughtRecord && (
        <EliminationOverlay
          playerName={currentPlayer?.name || 'Jugador'}
          playerEmoji={currentPlayer?.emoji || '🏃'}
          playerColor={currentPlayer?.color || '#059669'}
          causeLabel={eliminationCauseLabel}
          autoCloseAfterDone={Boolean(matchWinner)}
          onClose={handleCloseEliminationOverlay}
        />
      )}

      {showInfectionOverlay && myInfectedRecord && (
        <InfectionOverlay
          playerName={currentPlayer?.name || 'Jugador'}
          playerEmoji={currentPlayer?.emoji || '🏃'}
          playerColor={currentPlayer?.color || '#059669'}
          causeLabel={infectionCauseLabel}
          autoCloseAfterDone={Boolean(matchWinner)}
          onClose={handleCloseInfectionOverlay}
        />
      )}

      {sandboxUnlocked && showSandboxModal && onSandboxUpdateMatchState && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Laboratorio secreto de pruebas"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md max-h-[88dvh] flex flex-col overflow-hidden rounded-2xl border border-violet-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 shrink-0">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-violet-600" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-sm sm:text-base font-bold text-slate-900">
                    Laboratorio Solo (Sin DB)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Prueba animaciones, infección, bots y fases en solitario.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSandboxModal(false)}
                aria-label="Cerrar laboratorio"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 space-y-4 text-xs">
              {/* Acciones de infección y eliminación */}
              <div className="space-y-2">
                <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                  Animaciones, bando e infección
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      unlockRetroAudio();
                      setShowSandboxModal(false);
                      const hunterId =
                        players.find(
                          (p) =>
                            p.id !== currentPlayerId &&
                            (match?.roles?.[p.id] ?? 'hider') === 'seeker'
                        )?.id ||
                        players.find((p) => p.id !== currentPlayerId)?.id ||
                        'bot_solo';
                      await onSandboxUpdateMatchState((prev, baseRules) => {
                        const nextInfected = { ...(prev.infected || {}) };
                        const nextCaught = { ...(prev.caught || {}) };
                        delete nextCaught[currentPlayerId];
                        nextInfected[currentPlayerId] = {
                          at: new Date().toISOString(),
                          byPlayerId: hunterId,
                        };
                        return {
                          ...prev,
                          roles: {
                            ...(prev.roles || {}),
                            [currentPlayerId]: 'seeker',
                          },
                          caught: nextCaught,
                          infected: nextInfected,
                          winner: null,
                          winReason: null,
                          endedAt: null,
                        };
                      });
                    }}
                    className="min-h-[38px] rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white hover:bg-emerald-700"
                  >
                    🧟 Simular que me infectan
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      unlockRetroAudio();
                      setShowSandboxModal(false);
                      const hunterId =
                        players.find(
                          (p) =>
                            p.id !== currentPlayerId &&
                            (match?.roles?.[p.id] ?? 'hider') === 'seeker'
                        )?.id ||
                        players.find((p) => p.id !== currentPlayerId)?.id ||
                        'bot_solo';
                      await onSandboxUpdateMatchState((prev) => {
                        const nextCaught = { ...(prev.caught || {}) };
                        nextCaught[currentPlayerId] = {
                          at: new Date().toISOString(),
                          byPlayerId: hunterId,
                        };
                        return {
                          ...prev,
                          caught: nextCaught,
                        };
                      });
                    }}
                    className="min-h-[38px] rounded-xl bg-rose-600 px-3 py-2 font-bold text-white hover:bg-rose-700"
                  >
                    💀 Simular eliminación
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const nextRole: PlayerRole =
                        myRole === 'seeker' ? 'hider' : 'seeker';
                      await onSandboxUpdateMatchState((prev) => {
                        const prevInitial =
                          prev.initialSeekers ?? prev.seekerOrder ?? [];
                        const nextInitial =
                          nextRole === 'seeker'
                            ? Array.from(new Set([...prevInitial, currentPlayerId]))
                            : prevInitial.filter((id) => id !== currentPlayerId);
                        const nextInfected = { ...(prev.infected || {}) };
                        if (nextRole === 'seeker') {
                          delete nextInfected[currentPlayerId];
                        }
                        return {
                          ...prev,
                          roles: {
                            ...(prev.roles || {}),
                            [currentPlayerId]: nextRole,
                          },
                          initialSeekers: nextInitial,
                          infected: nextInfected,
                        };
                      });
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold text-slate-800 hover:bg-slate-100"
                  >
                    🔄 Cambiar a {myRole === 'seeker' ? 'Fugitivo' : 'Buscador'}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await onSandboxUpdateMatchState((prev) => {
                        const nextCaught = { ...(prev.caught || {}) };
                        const nextInfected = { ...(prev.infected || {}) };
                        delete nextCaught[currentPlayerId];
                        delete nextInfected[currentPlayerId];
                        return {
                          ...prev,
                          caught: nextCaught,
                          infected: nextInfected,
                          winner: null,
                          winReason: null,
                          endedAt: null,
                        };
                      });
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ♻️ Revivir / Limpiar estado
                  </button>
                </div>
              </div>

              {/* Simulación de bots */}
              {botPlayerIds.length > 0 && (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                    IA y simulación de bots ({botPlayerIds.length})
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setSandboxBotsMoving((v) => !v)}
                      className={`min-h-[36px] rounded-xl border px-3 py-2 font-semibold ${
                        sandboxBotsMoving
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {sandboxBotsMoving ? '🤖 Bots moviéndose' : '⏸️ Bots quietos'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setSandboxBotsAutoPlay((v) => !v)}
                      className={`min-h-[36px] rounded-xl border px-3 py-2 font-semibold ${
                        sandboxBotsAutoPlay
                          ? 'border-violet-200 bg-violet-50 text-violet-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {sandboxBotsAutoPlay
                        ? '🧠 IA autónoma: ON'
                        : '🧠 IA autónoma: OFF'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        handleBringBotsNearMe();
                        setShowSandboxModal(false);
                      }}
                      className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      📍 Traer bots aquí
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSandboxForceBotChat()}
                      className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      💬 Bot habla en chat
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleSandboxForceBotAbility()}
                      className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      🪄 Bot usa habilidad
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        const targetBot = players.find(
                          (p) =>
                            isBotPlayerId(p.id) &&
                            (match?.roles?.[p.id] ?? 'hider') === 'hider' &&
                            !caughtMap[p.id]
                        );
                        if (!targetBot) return;
                        const seekerId =
                          players.find(
                            (p) =>
                              (match?.roles?.[p.id] ?? 'hider') === 'seeker' &&
                              p.id !== targetBot.id
                          )?.id || currentPlayerId;
                        await onMarkCaught(targetBot.id, seekerId);
                      }}
                      className="min-h-[36px] rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 font-semibold text-violet-900 hover:bg-violet-100"
                    >
                      🎯 {infectionModeEnabled ? 'Bot infecta Bot' : 'Bot caza Bot'}
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        const seekerBot = players.find(
                          (p) =>
                            isBotPlayerId(p.id) &&
                            (match?.roles?.[p.id] ?? 'hider') === 'seeker'
                        );
                        const hidersLeft = players.filter(
                          (p) =>
                            (match?.roles?.[p.id] ?? 'hider') === 'hider' &&
                            !caughtMap[p.id]
                        );
                        if (hidersLeft.length === 0) return;
                        const nowIso = new Date().toISOString();
                        const actorId = seekerBot?.id || currentPlayerId;
                        await onSandboxUpdateMatchState((prev, baseRules) => {
                          const nextRoles = { ...(prev.roles || {}) };
                          const nextInfected = { ...(prev.infected || {}) };
                          const nextCaught = { ...(prev.caught || {}) };
                          const isInf = Boolean(
                            baseRules.modifiers?.infectionModeEnabled
                          );
                          hidersLeft.forEach((h) => {
                            if (isInf) {
                              nextRoles[h.id] = 'seeker';
                              nextInfected[h.id] = { at: nowIso, byPlayerId: actorId };
                            } else {
                              nextCaught[h.id] = { at: nowIso, byPlayerId: actorId };
                            }
                          });
                          return {
                            ...prev,
                            roles: nextRoles,
                            infected: nextInfected,
                            caught: nextCaught,
                            winner: 'seekers',
                            winReason: 'all_caught',
                            endedAt: nowIso,
                          };
                        });
                        setShowSandboxModal(false);
                      }}
                      className="col-span-2 min-h-[36px] rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-900 hover:bg-rose-100"
                    >
                      🧟 Infectar/cazar a TODOS (probar victoria Paciente Cero)
                    </button>
                  </div>
                </div>
              )}

              {/* Llamada de voz y Modo Radio (Debug local) */}
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                  Llamada de voz y Modo Radio (Debug)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDebugRadioOverride((prev) => ({
                        ...prev,
                        enabled: !effectiveRadioModeEnabled,
                      }))
                    }
                    className={`min-h-[36px] rounded-xl border px-3 py-2 font-semibold ${
                      effectiveRadioModeEnabled
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {effectiveRadioModeEnabled
                      ? '📻 Modo Radio: ON'
                      : '📞 Llamada Normal'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setDebugRadioOverride((prev) => ({
                        ...prev,
                        enabled: true,
                        audience:
                          effectiveRadioAudience === 'all' ? 'team' : 'all',
                      }))
                    }
                    className={`min-h-[36px] rounded-xl border px-3 py-2 font-semibold ${
                      effectiveRadioModeEnabled && effectiveRadioAudience === 'all'
                        ? 'border-amber-200 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {effectiveRadioAudience === 'all'
                      ? '🌐 Radio: Todos'
                      : '🛡️ Radio: Equipos'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDebugTriggerBotSpeech()}
                    className="min-h-[36px] rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white hover:bg-emerald-700"
                  >
                    🎙️ Bot habla ahora
                  </button>

                  <button
                    type="button"
                    onClick={() => setSandboxBotsVoiceAuto((v) => !v)}
                    className={`min-h-[36px] rounded-xl border px-3 py-2 font-semibold ${
                      sandboxBotsVoiceAuto
                        ? 'border-violet-200 bg-violet-50 text-violet-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {sandboxBotsVoiceAuto
                      ? '🗣️ Voz auto: ON'
                      : '🔇 Voz auto: OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDebugMoveBotsDistance(15)}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    📍 Bots cerca (15 m)
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDebugMoveBotsDistance(195)}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    📡 Bots lejos (195 m)
                  </button>

                  {botPlayerIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const targetSeekerBot = players.find(
                          (p) =>
                            isBotPlayerId(p.id) &&
                            (match?.roles?.[p.id] ?? 'hider') === 'seeker' &&
                            !caughtMap[p.id]
                        );
                        if (!targetSeekerBot) {
                          showVoiceNotice('No quedan bots buscadores vivos.');
                          return;
                        }
                        void handleDebugCatchBot(targetSeekerBot.id);
                      }}
                      className="col-span-2 min-h-[36px] rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-900 hover:bg-rose-100"
                    >
                      💀 Eliminar bot buscador (probar corte de llamada)
                    </button>
                  )}
                </div>
                {sandboxVoiceFeedback && (
                  <p className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-2 text-[11px] font-semibold text-emerald-950">
                    {sandboxVoiceFeedback}
                  </p>
                )}
              </div>

              {/* Suite automática de tests */}
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                    Tests de todas las funciones
                  </p>
                  {sandboxTestReport && (
                    <span
                      className={`font-mono text-[11px] font-bold ${
                        sandboxTestReport.failed === 0
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                      }`}
                    >
                      {sandboxTestReport.passed}/{sandboxTestReport.total} OK
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={sandboxTestingBusy}
                  onClick={() => void handleSandboxRunFeatureTests()}
                  className="w-full min-h-[38px] rounded-xl bg-slate-900 px-3 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {sandboxTestingBusy
                    ? 'Ejecutando tests...'
                    : '🧪 Ejecutar Suite completa de Tests (17 funciones)'}
                </button>
                {sandboxTestReport && (
                  <ul className="max-h-40 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 py-1">
                    {sandboxTestReport.results.map((t) => (
                      <li key={t.id} className="py-1.5 text-[11px]">
                        <p
                          className={`font-semibold ${
                            t.passed ? 'text-emerald-800' : 'text-rose-700'
                          }`}
                        >
                          {t.passed ? '✅' : '❌'} {t.name}
                        </p>
                        <p className="text-[10px] text-slate-500">{t.detail}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Fases, tormenta, baliza y resultado */}
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <p className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
                  Tiempo, zonas y eventos
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onSandboxUpdateMatchState((prev) => ({
                        ...prev,
                        rouletteDurationMs: 0,
                        startedAt: new Date(
                          Date.now() - ((prev.hideTimeSec ?? 30) + 2) * 1000
                        ).toISOString(),
                      }));
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    ⏩ Saltar a Caza
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await onSandboxUpdateMatchState((prev) => ({
                        ...prev,
                        startedAt: new Date(
                          new Date(prev.startedAt).getTime() - 60000
                        ).toISOString(),
                      }));
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    🌪️ Avanzar +60 s
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await onSandboxUpdateMatchState((prev) => {
                        const baseBeacon = prev.extractionBeacon ?? {
                          lat: snapshot.currentLat,
                          lng: snapshot.currentLng,
                          radiusM: 25,
                          unlockAtSec: 0,
                        };
                        return {
                          ...prev,
                          extractionBeacon: {
                            ...baseBeacon,
                            unlockAtSec: 0,
                          },
                        };
                      });
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    📡 Desbloquear Baliza
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!extractionBeacon) return;
                      setJoystickActive(true);
                      setGpsError(null);
                      setMyPos({
                        lat: extractionBeacon.lat,
                        lng: extractionBeacon.lng,
                        accuracy: 3,
                      });
                      mapRef.current?.setView(
                        [extractionBeacon.lat, extractionBeacon.lng],
                        17,
                        { animate: true }
                      );
                      setShowSandboxModal(false);
                    }}
                    disabled={!extractionBeacon}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    📍 Ir a la Baliza
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await onStartPhotoChallenge(hunterPhotoWindowSec || 45);
                      setShowSandboxModal(false);
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    📸 Reto Foto ya
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setJoystickActive((v) => !v);
                      setShowSandboxModal(false);
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    🕹️ {joystickActive ? 'Apagar Joystick' : 'Encender Joystick'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const base = myPos ?? {
                        lat: snapshot.currentLat,
                        lng: snapshot.currentLng,
                        accuracy: 8,
                      };
                      gpsFilterRef.current = filterGpsSample(createGpsFilterState(), {
                        lat: base.lat,
                        lng: base.lng,
                        accuracy: 8,
                        timestampMs: Date.now() - 2000,
                      }).state;
                      const spike = filterGpsSample(gpsFilterRef.current, {
                        lat: base.lat + 0.015,
                        lng: base.lng + 0.015,
                        accuracy: 12,
                        timestampMs: Date.now(),
                      });
                      gpsFilterRef.current = spike.state;
                      setGpsRejectedJumps(spike.state.rejectedJumps);
                      triggerAbilityToast(
                        spike.reason === 'jump_filtered'
                          ? `🛡️ Salto GPS imposible filtrado (${spike.state.rejectedJumps}).`
                          : 'Filtro GPS actualizado.'
                      );
                      setShowSandboxModal(false);
                    }}
                    className="min-h-[36px] rounded-xl border border-slate-200 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    🛰️ Probar anti-salto GPS
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSandboxModal(false);
                      void onDeclareWinner('seekers', 'all_caught');
                    }}
                    className="min-h-[36px] rounded-xl bg-slate-900 px-3 py-2 font-semibold text-white hover:bg-slate-800"
                  >
                    🏆 Ganan Buscadores
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowSandboxModal(false);
                      void onDeclareWinner('hiders', 'time_expired');
                    }}
                    className="col-span-2 min-h-[36px] rounded-xl bg-emerald-700 px-3 py-2 font-semibold text-white hover:bg-emerald-800"
                  >
                    🏆 Ganan Fugitivos
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-100 pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setSecretSandboxUnlocked(false);
                    setShowSandboxModal(false);
                  }}
                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 underline underline-offset-2"
                >
                  Ocultar modo secreto
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {matchWinner &&
        matchWinReason &&
        resultWaitDone &&
        !showEliminationOverlay &&
        !showInfectionOverlay &&
        !resultDismissed && (
          <MatchResultOverlay
            winner={matchWinner}
            winReason={matchWinReason}
            myRole={myRole}
            isHost={isHost}
            currentPlayerId={currentPlayerId}
            matchKey={`${room.id}_${match?.startedAt ?? ''}`}
            contractsCompletedBy={match?.contractsCompletedBy || {}}
            players={players}
            roles={match?.roles || {}}
            caughtMap={caughtMap}
            infectedMap={infectedMap}
            initialSeekers={match?.initialSeekers ?? match?.seekerOrder}
            infectionModeEnabled={infectionModeEnabled}
            extractionBeacon={extractionBeacon}
            recapRoutes={recapRoutes}
            activeZones={activeZones}
            matchDurationSec={recapMatchDurationSec}
            matchStartedAt={match?.startedAt}
            rouletteDurationMs={match?.rouletteDurationMs ?? 0}
            playerCosmetics={effectivePlayerCosmetics}
            achievementContext={{
              antiCampEliminate,
              hadAntiCampWarning: hadAntiCampWarningRef.current,
              fogEnabled,
              fogRadiusM,
              radarEnabled,
              photoCompletedByMe: myPhotoStatus === 'accepted',
              nearestSeekerDistAtEndM:
                endSnapshotTelemetryRef.current.nearestSeekerDistM,
              reachedFinalZone: reachedFinalZoneRef.current,
              stormOutsideTotalSec: Math.round(
                stormOutsideTotalMsRef.current / 1000
              ),
              timeRemainingAtEndSec:
                endSnapshotTelemetryRef.current.timeRemainingSec,
              panicEndgameEnabled,
              myAbilityUses,
              usedDecoy: usedAbilityKindsRef.current.decoy,
              usedCloak: usedAbilityKindsRef.current.cloak,
              hadTechHunterCatch: hadTechHunterCatchRef.current,
              pocketCompassRatio:
                pocketTotalMsRef.current > 0
                  ? pocketActiveMsRef.current / pocketTotalMsRef.current
                  : 0,
              trailEnabled,
              hotColdEnabled,
              radioModeEnabled: effectiveRadioModeEnabled,
              usedVoiceCall: usedVoiceCallRef.current,
            }}
            isDebugMode={debugUsedInMatchRef.current || isDebugModeNow}
            onEndMatch={onEndMatch}
            onDismiss={() => setResultDismissed(true)}
          />
        )}

      {chatAllowed && (
        <MatchChatDrawer
          isOpen={showChatDrawer}
          onClose={() => setShowChatDrawer(false)}
          roomId={room.id}
          roomCode={room.code}
          currentPlayerId={currentPlayerId}
          playerName={currentPlayer?.name || 'Jugador'}
          playerEmoji={currentPlayer?.emoji || '🦊'}
          myRole={myRole}
          isSpectator={isSpectator}
          matchEnded={Boolean(matchWinner)}
          sandboxUnlocked={sandboxUnlocked}
          onUnreadCountChange={setUnreadChatCount}
        />
      )}

      {isRoulettePhase && (
        <SeekerRouletteOverlay
          players={players}
          seekerOrder={seekerOrder}
          currentPlayerId={currentPlayerId}
          startMs={startMs}
          totalDurationMs={rouletteDurationMs}
          clockOffsetMs={clockOffsetMs}
          playerCosmetics={effectivePlayerCosmetics}
        />
      )}

      {showPhotoModal && photoChallenge && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Fotos del reto"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 p-4 backdrop-blur-xs"
        >
          <div className="flex w-full max-w-md max-h-[85dvh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 shrink-0">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Fotos con el cazador
                </h2>
                <p className="text-xs text-slate-500">
                  Rechaza una foto si no sale contigo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPhotoModal(false)}
                aria-label="Cerrar fotos"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 overflow-y-auto">
              {players
                .filter((p) => (match?.roles?.[p.id] ?? 'hider') === 'hider' && !caughtMap[p.id])
                .map((p) => {
                  const sub = photoChallenge.completedBy?.[p.id];
                  const proofDataUrl =
                    photoProofs[`${photoChallenge.id}:${p.id}`]?.dataUrl ||
                    photoChallenge.proofs?.[p.id]?.dataUrl;
                  return (
                    <div key={p.id} className="p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">
                          {p.emoji} {p.name}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            sub?.status === 'accepted'
                              ? 'bg-emerald-50 text-emerald-700'
                              : sub?.status === 'submitted'
                              ? 'bg-indigo-50 text-indigo-700'
                              : sub?.status === 'rejected'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {sub?.status === 'accepted'
                            ? 'Aceptada'
                            : sub?.status === 'submitted'
                            ? 'Enviada (por revisar)'
                            : sub?.status === 'rejected'
                            ? 'Rechazada'
                            : 'Pendiente'}
                        </span>
                      </div>
                      {proofDataUrl && (
                        <img
                          src={proofDataUrl}
                          alt={`Foto de ${p.name}`}
                          className="w-full max-h-52 rounded-xl object-cover border border-slate-200"
                        />
                      )}
                      {!isSpectator &&
                        isPhotoWindowOrReview &&
                        (sub?.status === 'submitted' || sub?.status === 'accepted') && (
                          <div className="flex items-center gap-2">
                            {sub?.status === 'submitted' && (
                              <button
                                type="button"
                                onClick={() => {
                                  playPhotoVerdictSound(true);
                                  void onSetPhotoChallengeStatus(
                                    photoChallenge.id,
                                    p.id,
                                    'accepted'
                                  );
                                }}
                                className="flex-1 min-h-[38px] rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                ✅ Aceptar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                playPhotoVerdictSound(false);
                                void onSetPhotoChallengeStatus(
                                  photoChallenge.id,
                                  p.id,
                                  'rejected'
                                );
                              }}
                              className="flex-1 min-h-[38px] rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              ❌ Rechazar
                            </button>
                          </div>
                        )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {isHidePhase && myRole === 'seeker' && (
        <SeekerHoldOverlay
          remainingSec={hideRemainingSec}
          totalHideSec={hideTimeSec}
          seekerTeammates={players.filter(
            (p) => p.id !== currentPlayerId && match?.roles?.[p.id] === 'seeker'
          )}
        />
      )}
      {showEventsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Historial de eventos de la partida"
          className="fixed inset-0 z-[54] flex items-end sm:items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[82dvh]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  Historial de eventos
                </h2>
                <p className="text-xs text-slate-500">
                  {matchEvents.length}{' '}
                  {matchEvents.length === 1
                    ? 'suceso registrado'
                    : 'sucesos registrados'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEventsModal(false)}
                aria-label="Cerrar historial de eventos"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-3">
              {matchEvents.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Todavía no hay eventos registrados en esta partida.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {matchEvents.map((ev) => {
                    const relSec = Math.max(
                      0,
                      Math.floor((ev.atMs - startMs) / 1000)
                    );
                    return (
                      <li
                        key={ev.id}
                        className="flex items-start justify-between gap-3 py-3"
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <div
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                              ev.kind === 'elimination' || ev.kind === 'infection'
                                ? 'bg-rose-50 text-rose-600'
                                : ev.kind === 'storm'
                                ? 'bg-violet-50 text-violet-700'
                                : ev.kind === 'beacon'
                                ? 'bg-emerald-50 text-emerald-700'
                                : ev.kind === 'drop'
                                ? 'bg-amber-50 text-amber-700'
                                : ev.kind === 'photo' || ev.kind === 'winner'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {ev.kind === 'elimination' ? (
                              <PixelSkull className="h-4 w-4" />
                            ) : ev.kind === 'infection' ? (
                              <UserCheck className="h-4 w-4" aria-hidden="true" />
                            ) : ev.kind === 'storm' ? (
                              <Compass className="h-4 w-4" aria-hidden="true" />
                            ) : ev.kind === 'beacon' ? (
                              <Radio className="h-4 w-4" aria-hidden="true" />
                            ) : ev.kind === 'drop' ? (
                              <Package className="h-4 w-4" aria-hidden="true" />
                            ) : ev.kind === 'photo' ? (
                              <Camera className="h-4 w-4" aria-hidden="true" />
                            ) : ev.kind === 'winner' ? (
                              <Trophy className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Clock className="h-4 w-4" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 leading-snug">
                              {ev.title}
                            </p>
                            {ev.detail && (
                              <p className="mt-0.5 text-xs text-slate-500">
                                {ev.detail}
                              </p>
                            )}
                          </div>
                        </div>

                        <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-slate-500 pt-0.5">
                          {formatDurationSec(relSec)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
      {showSettingsModal && (
        <SettingsPanel asModal onClose={() => setShowSettingsModal(false)} />
      )}
    </div>
  );
};
