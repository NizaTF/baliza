import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Clock,
  Eye,
  Flag,
  Flame,
  Footprints,
  Headphones,
  MapPin,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  RefreshCw,
  Route,
  Share2,
  Shield,
  Trophy,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AchievementDef, recordMatchOutcome } from '../lib/achievements';
import {
  computeMatchActivityStats,
  formatActivityCalories,
  formatActivityDistance,
  formatActivityDuration,
} from '../lib/activityStats';
import { cosmeticKindLabel, getCosmeticsForAchievement } from '../lib/cosmetics';
import { saveMatchToHistory } from '../lib/matchHistory';
import { didPlayerWinMatch } from '../lib/matchOutcome';
import {
  generateMatchShareCardBlob,
  shareOrDownloadMatchCard,
} from '../lib/shareCardCanvas';
import {
  CaughtRecord,
  ExtractionBeacon,
  InfectedRecord,
  MatchWinReason,
  MatchWinner,
  PlayerCosmetics,
  PlayerRecapRoute,
  PlayerRecord,
  PlayerRole,
  StormZonePhase,
  VoiceChannelId,
} from '../types/game';
import { VoiceCallSnapshot } from '../lib/voiceCall';
import { MatchRecapMap } from './MatchRecapMap';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayerCosmeticName } from './PlayerCosmeticName';

export interface MatchAchievementContext {
  antiCampEliminate?: boolean;
  hadAntiCampWarning?: boolean;
  fogEnabled?: boolean;
  fogRadiusM?: number;
  radarEnabled?: boolean;
  photoCompletedByMe?: boolean;
  nearestSeekerDistAtEndM?: number | null;
  reachedFinalZone?: boolean;
  stormOutsideTotalSec?: number;
  timeRemainingAtEndSec?: number | null;
  panicEndgameEnabled?: boolean;
  myAbilityUses?: number;
  usedDecoy?: boolean;
  usedCloak?: boolean;
  hadTechHunterCatch?: boolean;
  pocketCompassRatio?: number;
  trailEnabled?: boolean;
  hotColdEnabled?: boolean;
  radioModeEnabled?: boolean;
  usedVoiceCall?: boolean;
}

interface MatchResultOverlayProps {
  winner: MatchWinner;
  winReason: MatchWinReason;
  myRole: PlayerRole;
  isHost: boolean;
  currentPlayerId?: string;
  matchKey?: string;
  contractsCompletedBy?: Record<string, number>;
  players: PlayerRecord[];
  roles: Record<string, PlayerRole>;
  caughtMap: Record<string, CaughtRecord>;
  infectedMap?: Record<string, InfectedRecord>;
  initialSeekers?: string[];
  infectionModeEnabled?: boolean;
  extractionBeacon?: ExtractionBeacon | null;
  recapRoutes?: Record<string, PlayerRecapRoute>;
  activeZones?: StormZonePhase[];
  matchDurationSec?: number;
  matchStartedAt?: string | null;
  rouletteDurationMs?: number;
  playerCosmetics?: Record<string, PlayerCosmetics>;
  achievementContext?: MatchAchievementContext;
  isDebugMode?: boolean;
  unreadChatCount?: number;
  onOpenChat?: () => void;
  voiceChannel?: VoiceChannelId | null;
  voiceSnapshot?: VoiceCallSnapshot;
  voiceCallNotice?: string | null;
  onDismissVoiceNotice?: () => void;
  onJoinVoice?: () => void;
  onJoinVoiceListenOnly?: () => void;
  onLeaveVoice?: () => void;
  onToggleVoiceMute?: () => void;
  onToggleVoiceSpeaker?: () => void;
  onUnlockVoiceAudio?: () => void;
  onReconnectVoice?: () => void;
  onEndMatch: () => Promise<void>;
  onDismiss: () => void;
}

const CINEMATIC_DURATION_MS = 2800;

export const MatchResultOverlay: React.FC<MatchResultOverlayProps> = ({
  winner,
  winReason,
  myRole,
  isHost,
  currentPlayerId,
  matchKey = '',
  contractsCompletedBy = {},
  players,
  roles,
  caughtMap,
  infectedMap = {},
  initialSeekers = [],
  infectionModeEnabled = false,
  extractionBeacon,
  recapRoutes = {},
  activeZones = [],
  matchDurationSec = 60,
  matchStartedAt = null,
  rouletteDurationMs = 0,
  playerCosmetics = {},
  achievementContext = {},
  isDebugMode = false,
  unreadChatCount = 0,
  onOpenChat,
  voiceChannel = 'all',
  voiceSnapshot,
  voiceCallNotice = null,
  onDismissVoiceNotice,
  onJoinVoice,
  onJoinVoiceListenOnly,
  onLeaveVoice,
  onToggleVoiceMute,
  onToggleVoiceSpeaker,
  onUnlockVoiceAudio,
  onReconnectVoice,
  onEndMatch,
  onDismiss,
}) => {
  const isLateJoinSpectator = Boolean(
    currentPlayerId && caughtMap[currentPlayerId]?.byPlayerId === 'late_join'
  );

  const [phase, setPhase] = useState<'cinematic' | 'summary'>(() =>
    isLateJoinSpectator ? 'summary' : 'cinematic'
  );
  const [summaryTab, setSummaryTab] = useState<'scoreboard' | 'recap'>('scoreboard');
  const [busy, setBusy] = useState(false);
  const [shareCardState, setShareCardState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [unlockedAchievements, setUnlockedAchievements] = useState<AchievementDef[]>([]);
  const recordedOutcomeRef = useRef(false);

  const effectiveInitialSeekers = useMemo(() => {
    if (initialSeekers.length > 0) return initialSeekers;
    return Object.entries(roles)
      .filter(([id, r]) => r === 'seeker' && !infectedMap[id])
      .map(([id]) => id);
  }, [initialSeekers, roles, infectedMap]);

  const didIWin = didPlayerWinMatch({
    winner,
    myRole,
    currentPlayerId,
    infectionModeEnabled,
    infectedMap,
    initialSeekers: effectiveInitialSeekers,
    roles,
  });

  const myActiveSec = useMemo(() => {
    const fullSec = Math.max(10, Math.round(matchDurationSec));
    if (!currentPlayerId) return fullSec;
    const myCaught = caughtMap[currentPlayerId];
    if (!myCaught || !matchStartedAt) return fullSec;
    const startMs = new Date(matchStartedAt).getTime();
    const caughtMs = new Date(myCaught.at).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(caughtMs)) return fullSec;
    const elapsedSec = Math.round((caughtMs - (startMs + rouletteDurationMs)) / 1000);
    return Math.max(10, Math.min(fullSec, elapsedSec));
  }, [currentPlayerId, caughtMap, matchStartedAt, rouletteDurationMs, matchDurationSec]);

  const myMetersWalked = currentPlayerId
    ? recapRoutes[currentPlayerId]?.totalMeters ?? 0
    : 0;

  const myActivityStats = useMemo(
    () =>
      computeMatchActivityStats({
        metersWalked: myMetersWalked,
        activeSec: myActiveSec,
      }),
    [myMetersWalked, myActiveSec]
  );

  useEffect(() => {
    if (recordedOutcomeRef.current || !currentPlayerId || isLateJoinSpectator) return;
    recordedOutcomeRef.current = true;
    const catchesByMe = Object.values(caughtMap).filter(
      (c) => c.byPlayerId === currentPlayerId
    ).length;
    const infectionsByMe = Object.values(infectedMap).filter(
      (i) => i.byPlayerId === currentPlayerId
    ).length;
    const metersWalked = recapRoutes[currentPlayerId]?.totalMeters ?? 0;
    const activatedBeaconByMe =
      extractionBeacon?.activatedByPlayerId === currentPlayerId;
    const contractsCompletedByMe = contractsCompletedBy[currentPlayerId] ?? 0;

    const myInfectionTimes = Object.values(infectedMap)
      .filter((i) => i.byPlayerId === currentPlayerId)
      .map((i) => new Date(i.at).getTime())
      .filter((t) => !Number.isNaN(t))
      .sort((a, b) => a - b);
    const hadFastDoubleInfection = myInfectionTimes.some(
      (t, idx) => idx > 0 && t - myInfectionTimes[idx - 1] <= 35000
    );

    const nonSystemEvents = [
      ...Object.values(caughtMap),
      ...Object.values(infectedMap),
    ]
      .filter(
        (ev) =>
          ev.byPlayerId !== 'storm' &&
          ev.byPlayerId !== 'anticheat' &&
          ev.byPlayerId !== 'photo' &&
          ev.byPlayerId !== 'camp' &&
          ev.byPlayerId !== 'late_join'
      )
      .map((ev) => ({
        byPlayerId: ev.byPlayerId,
        ms: new Date(ev.at).getTime(),
      }))
      .filter((ev) => !Number.isNaN(ev.ms))
      .sort((a, b) => b.ms - a.ms);
    const caughtLastHiderByMe =
      nonSystemEvents.length > 0 &&
      nonSystemEvents[0].byPlayerId === currentPlayerId;

    const aliveHidersAtEnd = players.filter(
      (p) => (roles[p.id] ?? 'hider') === 'hider' && !caughtMap[p.id]
    ).length;
    const totalSeekersAtEnd = players.filter(
      (p) => (roles[p.id] ?? 'hider') === 'seeker' && !caughtMap[p.id]
    ).length;

    const { newlyUnlocked } = recordMatchOutcome({
      matchKey: matchKey || `${players.length}-${Math.round(matchDurationSec)}`,
      didWin: didIWin,
      myRole,
      winReason,
      metersWalked,
      activeSec: myActiveSec,
      catchesByMe,
      infectionsByMe,
      activatedBeaconByMe,
      contractsCompletedByMe,
      wasEliminated: Boolean(caughtMap[currentPlayerId]),
      infectionModeEnabled,
      isInitialSeeker:
        effectiveInitialSeekers.includes(currentPlayerId) &&
        !infectedMap[currentPlayerId],
      initialSeekersCount: effectiveInitialSeekers.length,
      aliveHidersAtEnd,
      totalSeekersAtEnd,
      hadFastDoubleInfection,
      caughtLastHiderByMe,
      ...achievementContext,
      isDebugMode,
    });
    if (newlyUnlocked.length > 0) {
      setUnlockedAchievements(newlyUnlocked);
    }
    saveMatchToHistory({
      matchKey: matchKey || `${players.length}-${Math.round(matchDurationSec)}`,
      winner,
      winReason,
      didWin: didIWin,
      myRole,
      currentPlayerId,
      infectionModeEnabled,
      players,
      roles,
      caughtMap,
      infectedMap,
      initialSeekers: effectiveInitialSeekers,
      extractionBeacon,
      recapRoutes,
      activeZones,
      matchDurationSec,
      matchStartedAt,
      rouletteDurationMs,
      playerCosmetics,
      activeSec: myActiveSec,
      isDebugMode,
    });
  }, [
    currentPlayerId,
    matchKey,
    winner,
    didIWin,
    myRole,
    winReason,
    caughtMap,
    infectedMap,
    recapRoutes,
    activeZones,
    extractionBeacon,
    contractsCompletedBy,
    players,
    roles,
    infectionModeEnabled,
    effectiveInitialSeekers,
    matchDurationSec,
    matchStartedAt,
    rouletteDurationMs,
    playerCosmetics,
    myActiveSec,
    achievementContext,
    isDebugMode,
  ]);

  useEffect(() => {
    if (isLateJoinSpectator) return;
    const timer = window.setTimeout(() => {
      setPhase('summary');
    }, CINEMATIC_DURATION_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isLateJoinSpectator]);

  const activatorName = extractionBeacon?.activatedByPlayerId
    ? players.find((p) => p.id === extractionBeacon.activatedByPlayerId)?.name
    : undefined;

  const originalWinners = useMemo(
    () =>
      players.filter(
        (p) => effectiveInitialSeekers.includes(p.id) && !infectedMap[p.id]
      ),
    [players, effectiveInitialSeekers, infectedMap]
  );

  const reasonText =
    winReason === 'all_caught'
      ? winner === 'hiders'
        ? 'Todos los buscadores fueron eliminados por quietud.'
        : infectionModeEnabled
        ? 'Todos han sido infectados. Solo gana quien empezó infectado; los infectados pierden.'
        : 'Todos los fugitivos han sido eliminados.'
      : winReason === 'beacon_extracted'
      ? activatorName
        ? `${activatorName} activó la Baliza de Extracción.`
        : 'Los fugitivos activaron la Baliza de Extracción.'
      : 'Los fugitivos sobrevivieron hasta agotarse el tiempo de ronda.';

  const infectionHeadline =
    infectionModeEnabled && winner === 'seekers'
      ? originalWinners.length === 1
        ? `¡Gana ${originalWinners[0].name} (Infectado inicial)!`
        : '¡Ganan los Infectados Iniciales!'
      : null;

  const hiders = players.filter((p) => (roles[p.id] ?? 'hider') === 'hider');
  const seekers = players.filter((p) => (roles[p.id] ?? 'hider') === 'seeker');

  const handleBackToLobby = async () => {
    setBusy(true);
    try {
      await onEndMatch();
    } finally {
      setBusy(false);
    }
  };

  const handleShareCard = async () => {
    if (shareCardState === 'busy') return;
    setShareCardState('busy');
    try {
      const me = players.find((p) => p.id === currentPlayerId) ?? players[0];
      const modeLabel = infectionModeEnabled
        ? 'Infección'
        : achievementContext?.radioModeEnabled
        ? 'Radio'
        : 'Clásico';
      const blob = await generateMatchShareCardBlob({
        didWin: didIWin,
        playerName: me?.name || 'Jugador',
        playerEmoji: me?.emoji || '🦊',
        myRole,
        modeLabel,
        reasonText,
        playedAtIso: matchStartedAt || undefined,
        meters: myActivityStats.meters,
        caloriesKcal: myActivityStats.caloriesKcal,
        estimatedSteps: myActivityStats.estimatedSteps,
        activeSec: myActivityStats.activeSec,
        avgSpeedKmh: myActivityStats.avgSpeedKmh,
        routePoints: currentPlayerId ? recapRoutes[currentPlayerId]?.points : [],
        activeZones,
        extractionBeacon,
      });
      await shareOrDownloadMatchCard(
        blob,
        `baliza-hunt-${didIWin ? 'victoria' : 'resumen'}.png`,
        `${didIWin ? 'Victoria' : 'Partida'} en Baliza Hunt`
      );
      setShareCardState('done');
      window.setTimeout(() => setShareCardState('idle'), 2400);
    } catch {
      setShareCardState('idle');
    }
  };

  if (phase === 'cinematic') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={didIWin ? 'Victoria' : 'Derrota'}
        className="fixed inset-0 z-50 flex h-[100dvh] w-full items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs select-none"
      >
        <div
          className={`w-full max-w-md rounded-2xl border bg-white p-6 sm:p-8 text-center shadow-xl space-y-5 ${
            didIWin ? 'border-emerald-200' : 'border-rose-200'
          }`}
        >
          <div
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${
              didIWin
                ? 'bg-emerald-50 text-emerald-600'
                : 'bg-rose-50 text-rose-600'
            }`}
          >
            {didIWin ? (
              <Trophy className="h-7 w-7" aria-hidden="true" />
            ) : (
              <Shield className="h-7 w-7" aria-hidden="true" />
            )}
          </div>

          <div className="space-y-1.5">
            <h2
              className={`font-display text-3xl sm:text-4xl font-black tracking-tight uppercase ${
                didIWin ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {didIWin ? 'Victoria' : 'Derrota'}
            </h2>
            <p className="text-sm font-semibold text-slate-800">
              {winner === 'hiders'
                ? '¡Ganan los Fugitivos!'
                : infectionHeadline ?? '¡Ganan los Buscadores!'}
            </p>
            <p className="text-xs text-slate-500">{reasonText}</p>
          </div>

          <button
            type="button"
            onClick={() => setPhase('summary')}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 font-display text-sm font-bold text-white hover:bg-slate-800 transition-colors"
          >
            <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <span>Ver marcador y resumen</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Resultado de la partida"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
    >
      <div
        className={`my-auto w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl transition-all ${
          summaryTab === 'recap' ? 'max-w-2xl' : 'max-w-lg'
        }`}
      >
        {/* Cabecera limpia */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                winner === 'hiders'
                  ? 'bg-emerald-50 text-emerald-600'
                  : 'bg-rose-50 text-rose-600'
              }`}
            >
              <Trophy className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p
                className={`text-xs font-semibold ${
                  isLateJoinSpectator
                    ? 'text-amber-700'
                    : didIWin
                    ? 'text-emerald-700'
                    : 'text-rose-600'
                }`}
              >
                {isLateJoinSpectator
                  ? 'Modo espectador'
                  : didIWin
                  ? 'Victoria'
                  : 'Derrota'}
              </p>
              <h2 className="font-display text-xl font-bold tracking-tight text-slate-900">
                {winner === 'hiders'
                  ? '¡Ganan los Fugitivos!'
                  : infectionHeadline ?? '¡Ganan los Buscadores!'}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {/* Comunicación post-partida: Llamada grupal y Chat abierto */}
          {(onOpenChat || (voiceChannel && voiceSnapshot && onJoinVoice)) && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {voiceChannel && voiceSnapshot && onJoinVoice ? (
                  voiceSnapshot.joined ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white shrink-0">
                        <Headphones className="h-3 w-3" aria-hidden="true" />
                        <span>Todos</span>
                      </span>
                      {(() => {
                        const connectedPeers = voiceSnapshot.peers.filter((p) => p.connected);
                        const connectingPeers = voiceSnapshot.peers.filter((p) => !p.connected);
                        const speakingPeers = connectedPeers.filter((p) => p.speaking);
                        const label =
                          voiceSnapshot.peers.length === 0
                            ? 'Llamada activa · Esperando jugadores'
                            : speakingPeers.length > 0
                            ? `Hablando: ${speakingPeers[0].name}${
                                speakingPeers.length > 1 ? ` +${speakingPeers.length - 1}` : ''
                              }`
                            : connectedPeers.length === 0
                            ? 'Conectando audio...'
                            : connectingPeers.length > 0
                            ? `${connectedPeers.length}/${voiceSnapshot.peers.length} audio OK`
                            : connectedPeers.length === 1
                            ? '1 conectado'
                            : `${connectedPeers.length} conectados`;
                        return (
                          <span
                            className={`truncate text-xs font-semibold ${
                              speakingPeers.length > 0
                                ? 'text-emerald-700'
                                : connectingPeers.length > 0
                                ? 'text-amber-700'
                                : 'text-slate-700'
                            }`}
                          >
                            {label}
                          </span>
                        );
                      })()}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={voiceSnapshot.connecting}
                      onClick={onJoinVoice}
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {voiceSnapshot.connecting
                          ? 'Conectando llamada...'
                          : 'Entrar a la llamada'}
                      </span>
                    </button>
                  )
                ) : (
                  <span className="text-xs font-semibold text-slate-700">
                    Sala post-partida
                  </span>
                )}

                {onOpenChat && (
                  <button
                    type="button"
                    onClick={onOpenChat}
                    className="relative inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-100 shrink-0"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span>Chat de sala</span>
                    {unreadChatCount > 0 && (
                      <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-600 px-1 font-mono text-[10px] font-bold text-white">
                        {unreadChatCount > 9 ? '9+' : unreadChatCount}
                      </span>
                    )}
                  </button>
                )}
              </div>

              {voiceCallNotice && (
                <button
                  type="button"
                  onClick={onDismissVoiceNotice}
                  className="block w-full rounded-lg bg-slate-900 px-2.5 py-1.5 text-left text-[11px] font-medium text-white"
                >
                  {voiceCallNotice}
                </button>
              )}

              {voiceSnapshot && !voiceSnapshot.joined && voiceSnapshot.error && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-800">
                  <span>{voiceSnapshot.error}</span>
                  {onJoinVoiceListenOnly && (
                    <button
                      type="button"
                      onClick={onJoinVoiceListenOnly}
                      className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-[10px] font-bold text-white hover:bg-slate-800"
                    >
                      <Headphones className="h-3 w-3" aria-hidden="true" />
                      <span>Solo escuchar</span>
                    </button>
                  )}
                </div>
              )}

              {voiceSnapshot?.joined && (
                <>
                  {voiceSnapshot.playbackBlocked && onUnlockVoiceAudio && (
                    <button
                      type="button"
                      onClick={onUnlockVoiceAudio}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-2.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                    >
                      <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Pulsa para activar el audio</span>
                    </button>
                  )}

                  <div className="flex items-center gap-1.5">
                    {onToggleVoiceMute && (
                      <button
                        type="button"
                        onClick={onToggleVoiceMute}
                        disabled={!voiceSnapshot.hasMic}
                        className={`flex-1 inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors disabled:opacity-65 ${
                          !voiceSnapshot.hasMic
                            ? 'border-slate-200 bg-slate-100 text-slate-600'
                            : voiceSnapshot.muted
                            ? 'border-rose-200 bg-rose-50 text-rose-700'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {!voiceSnapshot.hasMic || voiceSnapshot.muted ? (
                          <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {!voiceSnapshot.hasMic
                            ? 'Solo escucha'
                            : voiceSnapshot.muted
                            ? 'Micro OFF'
                            : 'Micro ON'}
                        </span>
                      </button>
                    )}

                    {onToggleVoiceSpeaker && (
                      <button
                        type="button"
                        onClick={onToggleVoiceSpeaker}
                        aria-label={
                          voiceSnapshot.speakerMuted
                            ? 'Activar altavoz'
                            : 'Silenciar altavoz'
                        }
                        title={
                          voiceSnapshot.speakerMuted
                            ? 'Activar audio'
                            : 'Silenciar audio'
                        }
                        className={`flex h-8 w-9 shrink-0 items-center justify-center rounded-lg border ${
                          voiceSnapshot.speakerMuted
                            ? 'border-amber-300 bg-amber-50 text-amber-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {voiceSnapshot.speakerMuted ? (
                          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    {voiceSnapshot.peers.some((p) => !p.connected) &&
                      onReconnectVoice && (
                        <button
                          type="button"
                          onClick={onReconnectVoice}
                          aria-label="Reconectar audio"
                          title="Reintentar conexión de audio"
                          className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}

                    {onLeaveVoice && (
                      <button
                        type="button"
                        onClick={onLeaveVoice}
                        aria-label="Colgar llamada"
                        title="Salir de la llamada"
                        className="flex h-8 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                      >
                        <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {voiceSnapshot.peers.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {voiceSnapshot.peers.map((peer) => (
                        <span
                          key={peer.playerId}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                            peer.speaking
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : !peer.connected
                              ? 'border-amber-200 bg-amber-50 text-amber-900'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                              peer.speaking
                                ? 'bg-emerald-500'
                                : peer.connected
                                ? 'bg-emerald-400'
                                : 'bg-amber-500'
                            }`}
                          />
                          <span className="max-w-[96px] truncate">{peer.name}</span>
                          {peer.muted && (
                            <MicOff className="h-2.5 w-2.5 text-rose-500 shrink-0" aria-hidden="true" />
                          )}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Selector Marcador / Recorridos */}
          <div
            role="tablist"
            aria-label="Vistas del resultado"
            className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={summaryTab === 'scoreboard'}
              onClick={() => setSummaryTab('scoreboard')}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                summaryTab === 'scoreboard'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Marcador</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={summaryTab === 'recap'}
              onClick={() => setSummaryTab('recap')}
              className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                summaryTab === 'recap'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Route className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Recorridos</span>
            </button>
          </div>

          {summaryTab === 'recap' ? (
            <MatchRecapMap
              players={players}
              roles={roles}
              caughtMap={caughtMap}
              infectedMap={infectedMap}
              recapRoutes={recapRoutes}
              activeZones={activeZones}
              extractionBeacon={extractionBeacon}
              matchDurationSec={matchDurationSec}
              matchStartedAt={matchStartedAt}
              rouletteDurationMs={rouletteDurationMs}
              playerCosmetics={playerCosmetics}
            />
          ) : (
            <>
              {/* Motivo de victoria */}
              <div
                className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                  winner === 'hiders'
                    ? 'bg-emerald-50 text-emerald-900'
                    : 'bg-rose-50 text-rose-900'
                }`}
              >
                {winReason === 'beacon_extracted' ? (
                  <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : winReason === 'time_expired' ? (
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{reasonText}</span>
              </div>

              {isDebugMode && (
                <div className="rounded-xl border border-violet-200 bg-violet-50/80 px-3.5 py-2 text-xs font-semibold text-violet-900">
                  🧪 Partida en modo debug: no cuenta para logros ni estadísticas.
                </div>
              )}

              {unlockedAchievements.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                    🏆 Logros desbloqueados (equípalos en Ajustes)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {unlockedAchievements.map((ach) => {
                      const rewards = getCosmeticsForAchievement(ach.id);
                      return (
                        <span
                          key={ach.id}
                          className="inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 shadow-xs"
                        >
                          <span aria-hidden="true">{ach.icon}</span>
                          <span>{ach.title}</span>
                          {rewards.map((rw) => (
                            <span
                              key={rw.id}
                              className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
                            >
                              +{cosmeticKindLabel(rw.kind)}: {rw.label}
                            </span>
                          ))}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {currentPlayerId && !isLateJoinSpectator && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <Activity className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span>Tu actividad en la partida</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-500">
                      {formatActivityDuration(myActivityStats.activeSec)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-slate-200 text-center">
                    <div className="px-1">
                      <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-slate-900">
                        {formatActivityDistance(myActivityStats.meters)}
                      </p>
                      <p className="inline-flex items-center justify-center gap-1 text-[11px] text-slate-500">
                        <Footprints className="h-3 w-3 text-sky-600" aria-hidden="true" />
                        <span>Distancia</span>
                      </p>
                    </div>
                    <div className="px-1">
                      <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-slate-900">
                        {formatActivityCalories(myActivityStats.caloriesKcal)}
                      </p>
                      <p className="inline-flex items-center justify-center gap-1 text-[11px] text-slate-500">
                        <Flame className="h-3 w-3 text-orange-600" aria-hidden="true" />
                        <span>Quemadas</span>
                      </p>
                    </div>
                    <div className="px-1">
                      <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-slate-900">
                        {myActivityStats.estimatedSteps.toLocaleString('es-ES')}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Pasos · {myActivityStats.avgSpeedKmh.toFixed(1)} km/h
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Resumen por equipos */}
              <div className="space-y-4 max-h-[38vh] overflow-y-auto pr-1">
                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                    <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Fugitivos ({hiders.length})</span>
                  </p>
                  <ul className="divide-y divide-slate-100 border-t border-slate-100">
                    {hiders.map((p) => {
                      const caught = caughtMap[p.id];
                      const isActivator = extractionBeacon?.activatedByPlayerId === p.id;
                      const pCosmetics = playerCosmetics[p.id];
                      return (
                        <li
                          key={p.id}
                          className="flex items-center justify-between gap-2 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <PlayerAvatar
                              emoji={p.emoji}
                              color={p.color}
                              size="sm"
                              name={p.name}
                              eliminated={Boolean(caught)}
                              photoUrl={pCosmetics?.avatarPhoto}
                              avatarEffectId={pCosmetics?.avatarEffectId}
                              platinumAvatar={pCosmetics?.platinumAvatar}
                            />
                            <PlayerCosmeticName
                              name={p.name}
                              cosmetics={pCosmetics}
                              eliminated={Boolean(caught)}
                              compactTitle
                            />
                          </div>
                          <span
                            className={`text-xs font-medium shrink-0 ${
                              isActivator
                                ? 'text-amber-700'
                                : caught
                                ? 'text-slate-500'
                                : 'text-emerald-700'
                            }`}
                          >
                            {isActivator
                              ? 'Activó Baliza'
                              : caught
                              ? caught.byPlayerId === 'late_join'
                                ? 'Espectador'
                                : caught.byPlayerId === 'storm'
                                ? 'Tormenta'
                                : caught.byPlayerId === 'anticheat'
                                ? 'GPS apagado'
                                : caught.byPlayerId === 'photo'
                                ? 'Sin foto'
                                : caught.byPlayerId === 'camp'
                                ? 'Quietud'
                                : 'Pillado'
                              : 'A salvo'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div>
                  <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Buscadores ({seekers.length})</span>
                  </p>
                  <ul className="divide-y divide-slate-100 border-t border-slate-100">
                    {seekers.map((p) => {
                      const seekerCaught = caughtMap[p.id];
                      const pCosmetics = playerCosmetics[p.id];
                      const catchesCount =
                        Object.values(caughtMap).filter(
                          (c) => c.byPlayerId === p.id
                        ).length +
                        Object.values(infectedMap).filter(
                          (c) => c.byPlayerId === p.id
                        ).length;
                      const wasInfected = Boolean(infectedMap[p.id]);
                      const isOriginalWinner =
                        infectionModeEnabled &&
                        winner === 'seekers' &&
                        !wasInfected &&
                        effectiveInitialSeekers.includes(p.id);
                      return (
                        <li
                          key={p.id}
                          className="flex items-center justify-between gap-2 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <PlayerAvatar
                              emoji={p.emoji}
                              color={p.color}
                              size="sm"
                              name={p.name}
                              eliminated={Boolean(seekerCaught)}
                              photoUrl={pCosmetics?.avatarPhoto}
                              avatarEffectId={pCosmetics?.avatarEffectId}
                              platinumAvatar={pCosmetics?.platinumAvatar}
                            />
                            <div className="min-w-0">
                              <PlayerCosmeticName
                                name={p.name}
                                cosmetics={pCosmetics}
                                eliminated={Boolean(seekerCaught)}
                                compactTitle
                              />
                              {seekerCaught && (
                                <span className="block text-[11px] font-medium text-slate-500">
                                  Eliminado ·{' '}
                                  {seekerCaught.byPlayerId === 'camp'
                                    ? 'Quietud'
                                    : 'Fuera'}
                                </span>
                              )}
                              {!seekerCaught && wasInfected && (
                                <span className="block text-[11px] font-medium text-rose-600">
                                  {infectionModeEnabled && winner === 'seekers'
                                    ? 'Infectado · Pierde'
                                    : 'Infectado'}
                                </span>
                              )}
                              {!seekerCaught && isOriginalWinner && (
                                <span className="block text-[11px] font-semibold text-emerald-700">
                                  Infectado inicial · ¡Gana!
                                </span>
                              )}
                            </div>
                          </div>
                          <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 shrink-0">
                            {catchesCount} {catchesCount === 1 ? 'captura' : 'capturas'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </>
          )}

          {/* Acciones */}
          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:flex-wrap">
            <button
              type="button"
              onClick={onDismiss}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <MapPin className="h-4 w-4" aria-hidden="true" />
              <span>Ver mapa</span>
            </button>

            <button
              type="button"
              onClick={() => void handleShareCard()}
              disabled={shareCardState === 'busy'}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              <Share2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>
                {shareCardState === 'busy'
                  ? 'Generando...'
                  : shareCardState === 'done'
                  ? 'Tarjeta lista ✓'
                  : 'Compartir tarjeta'}
              </span>
            </button>

            {isHost && (
              <button
                type="button"
                onClick={handleBackToLobby}
                disabled={busy}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Flag className="h-4 w-4" aria-hidden="true" />
                <span>{busy ? 'Volviendo...' : 'Volver a la sala'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
