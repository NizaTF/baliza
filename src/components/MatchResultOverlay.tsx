import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Clock,
  Eye,
  Flag,
  Flame,
  Footprints,
  MapPin,
  Radio,
  Route,
  Share2,
  Shield,
  Trophy,
  Volume2,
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
  playMatchResultTheme,
  RetroPlaybackHandle,
  unlockRetroAudio,
} from '../lib/retroAudio';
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
} from '../types/game';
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
  onEndMatch: () => Promise<void>;
  onDismiss: () => void;
}

const CINEMATIC_DURATION_MS = 8200;
const playedVictoryThemeKeys = new Set<string>();

const RESULT_PIXEL_FONT: Record<string, string[]> = {
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
};

// Trofeo dorado pixel-art 16x16 para VICTORIA
const TROPHY_SPRITE_16: string[] = [
  '....OOOOOOOO....',
  '...OYYYYYYYYO...',
  '.OOOYWWWWYYYO...',
  'OYYOYWWYYYYYYOYO',
  'OYOYOYYYYYYYYOYO',
  'OO.OYYYYYYYYO.OO',
  '...OYYGGGYYYO...',
  '....OYYYYYYO....',
  '.....OYYYYO.....',
  '......OYYO......',
  '......OYYO......',
  '.....OYYYYO.....',
  '....OYYYYYYO....',
  '...OOBBBBBBOO...',
  '...OBBBBBBBBO...',
  '...OOOOOOOOOO...',
];

// Calavera cibernética pixel-art 16x16 para DERROTA con visor óptico carmesí y circuitos de fallo
const DEFEAT_CYBERSKULL_SPRITE_16: string[] = [
  '...OOOOOOOOOO...',
  '..OSSSSSSSSSSO..',
  '.OSWWWWWWWWWWSO.',
  '.OSWDDDDDDDDWSO.',
  'OSWDEEDDDDEEDWSO', // EE = Ojos láser ópticos carmesí
  'OSWDEEDDDDEEDWSO',
  'OSWDDDDDDDDDDWSO',
  '.OSWDDDRRDDDWSO.', // RR = Sensor nasal cibernético
  '..OSWDDDDDDWSO..',
  '...OSWDRRDWSO...',
  '..OOSWEEEEWSOO..', // EEEE = Dientes de rejilla de energía neón
  '.OSDDWWWWWWDDSO.',
  '.OSD..WWWW..DSO.',
  '..OSD.WWWW.DSO..',
  '...OSD....DSO...',
  '....OOOOOOOO....',
];

function buildWordRects(word: string): {
  width: number;
  height: number;
  rects: Array<{ x: number; y: number; key: string }>;
} {
  const rects: Array<{ x: number; y: number; key: string }> = [];
  let cursorX = 0;
  for (let i = 0; i < word.length; i++) {
    const glyph = RESULT_PIXEL_FONT[word[i]];
    if (!glyph) {
      cursorX += 4;
      continue;
    }
    for (let r = 0; r < glyph.length; r++) {
      for (let c = 0; c < glyph[r].length; c++) {
        if (glyph[r][c] === '1') {
          rects.push({ x: cursorX + c, y: r, key: `${i}-${r}-${c}` });
        }
      }
    }
    cursorX += 6;
  }
  return { width: Math.max(1, cursorX - 1), height: 7, rects };
}

interface AnimParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
}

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
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shareCardState, setShareCardState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [unlockedAchievements, setUnlockedAchievements] = useState<AchievementDef[]>([]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recordedOutcomeRef = useRef(false);
  const playbackRef = useRef<RetroPlaybackHandle | null>(null);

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

  const bannerWord = useMemo(
    () => buildWordRects(didIWin ? 'VICTORIA' : 'DERROTA'),
    [didIWin]
  );

  // Reproducir música de Victoria (una sola vez por partida) o Derrota al aparecer la cinemática
  useEffect(() => {
    if (isLateJoinSpectator) return;
    const victoryKey = `${matchKey || 'default'}:${didIWin ? 'win' : 'lose'}`;
    if (didIWin && playedVictoryThemeKeys.has(victoryKey)) {
      const timer = window.setTimeout(() => {
        setPhase('summary');
      }, CINEMATIC_DURATION_MS);
      return () => {
        window.clearTimeout(timer);
      };
    }

    const playback = playMatchResultTheme(didIWin);
    playbackRef.current = playback;
    setAudioBlocked(playback.wasBlocked);

    const markPlayedTimer =
      didIWin && !playback.wasBlocked
        ? window.setTimeout(() => {
            playedVictoryThemeKeys.add(victoryKey);
          }, 1200)
        : null;

    const timer = window.setTimeout(() => {
      if (didIWin) {
        playedVictoryThemeKeys.add(victoryKey);
      }
      setPhase('summary');
    }, CINEMATIC_DURATION_MS);

    return () => {
      window.clearTimeout(timer);
      if (markPlayedTimer !== null) {
        window.clearTimeout(markPlayedTimer);
      }
      playback.stop();
      playbackRef.current = null;
    };
  }, [didIWin, matchKey]);

  // Animación pixel-art estilo Danganronpa (Juicio Escolar: Bala de la Verdad en Victoria / Veredicto monocromo + tajo magenta en Derrota)
  useEffect(() => {
    if (phase !== 'cinematic') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 160;
    const H = 160;
    const particles: AnimParticle[] = [];
    const shatterShards: Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      color: string;
    }> = [];

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (didIWin) {
      const confettiPalette = ['#00F5D4', '#FACC15', '#FFFFFF', '#10B981', '#FDE047'];
      for (let i = 0; i < 48; i++) {
        particles.push({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: (Math.random() - 0.5) * 44,
          vy: 30 + Math.random() * 58,
          size: i % 3 === 0 ? 3 : 2,
          color: confettiPalette[i % confettiPalette.length],
        });
      }
      // Fragmentos de cristal al impactar la Bala de la Verdad
      for (let i = 0; i < 28; i++) {
        const ang = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.2;
        const spd = 45 + Math.random() * 95;
        shatterShards.push({
          x: W / 2,
          y: H / 2,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          size: i % 2 === 0 ? 4 : 3,
          color: i % 3 === 0 ? '#FF1E6E' : i % 2 === 0 ? '#00F5D4' : '#FFFFFF',
        });
      }
    } else {
      const sparkPalette = ['#FF1E6E', '#FFFFFF', '#A1A1AA', '#52525B'];
      for (let i = 0; i < 38; i++) {
        particles.push({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: (Math.random() - 0.5) * 26,
          vy: -(24 + Math.random() * 48), // chispas y cenizas ascendentes
          size: i % 4 === 0 ? 3 : 2,
          color: sparkPalette[i % sparkPalette.length],
        });
      }
    }

    const startMs = performance.now();
    let lastMs = startMs;
    let rafId = 0;

    const drawRect = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
      lastMs = now;
      const elapsed = prefersReducedMotion ? 1.8 : (now - startMs) / 1000;

      // Movimiento de temblor en impacto de derrota
      const shakeX =
        !didIWin && !prefersReducedMotion && (elapsed < 0.55 || (Math.sin(elapsed * 22) > 0.88 && elapsed < 2.8))
          ? Math.round((Math.random() - 0.5) * 4)
          : 0;
      const shakeY =
        !didIWin && !prefersReducedMotion && (elapsed < 0.55 || (Math.sin(elapsed * 22) > 0.88 && elapsed < 2.8))
          ? Math.round((Math.random() - 0.5) * 4)
          : 0;

      drawRect(0, 0, W, H, didIWin ? '#09090B' : '#0B0407');

      const cx = W / 2;
      const cy = H / 2;

      if (didIWin) {
        // RADAR TÁCTICO DE VICTORIA (Verde/Cian militar con barrido láser)
        ctx.strokeStyle = 'rgba(0, 245, 212, 0.28)';
        ctx.lineWidth = 1;
        for (let r = 16; r < 75; r += 16) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.stroke();
        }

        drawRect(cx - 1, 10, 2, H - 20, 'rgba(0, 245, 212, 0.22)');
        drawRect(10, cy - 1, W - 20, 2, 'rgba(0, 245, 212, 0.22)');

        // Barrido de radar giratorio
        const sweepAngle = elapsed * 2.2;
        ctx.fillStyle = 'rgba(0, 245, 212, 0.14)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, 70, sweepAngle, sweepAngle + 0.65, false);
        ctx.lineTo(cx, cy);
        ctx.fill();

        // Satélites de extracción asegurados
        for (let i = 0; i < 5; i++) {
          const px = cx + Math.cos(i * 1.3 + elapsed * 0.5) * (24 + i * 8);
          const py = cy + Math.sin(i * 1.7 - elapsed * 0.5) * (20 + i * 7);
          const active = Math.floor(elapsed * 4 + i) % 2 === 0;
          drawRect(px - 2, py - 2, 4, 4, active ? '#00F5D4' : '#FACC15');
        }

        // Anillo de bloqueo GPS central
        const lockR = 26 + Math.sin(elapsed * 5) * 3;
        ctx.strokeStyle = '#00F5D4';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, lockR, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // ANIMACIÓN DE DERROTA: ALERTA ROJA, FOCOS DE EMBOSCADA Y ONDAS DE CHOQUE
        // Cuadrícula táctica en alerta roja
        for (let x = 0; x < W; x += 16) {
          drawRect(x, 0, 1, H, 'rgba(255, 30, 110, 0.1)');
        }
        for (let y = 0; y < H; y += 16) {
          drawRect(0, y, W, 1, 'rgba(255, 30, 110, 0.1)');
        }

        // Focos de búsqueda cruzados desde esquinas superiores
        const lightAngle1 = Math.sin(elapsed * 1.8) * 0.45;
        const lightAngle2 = -Math.cos(elapsed * 1.6) * 0.45;
        ctx.fillStyle = 'rgba(255, 30, 110, 0.08)';
        ctx.beginPath();
        ctx.moveTo(10, 10);
        ctx.lineTo(cx + Math.sin(lightAngle1) * 70 - 24, H);
        ctx.lineTo(cx + Math.sin(lightAngle1) * 70 + 24, H);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(W - 10, 10);
        ctx.lineTo(cx + Math.sin(lightAngle2) * 70 - 24, H);
        ctx.lineTo(cx + Math.sin(lightAngle2) * 70 + 24, H);
        ctx.closePath();
        ctx.fill();

        // Ondas de choque concéntricas de alarma expandiéndose
        for (let r = 0; r < 3; r++) {
          const ringProg = (elapsed * 1.4 + r * 0.33) % 1;
          const ringR = 14 + ringProg * 62;
          ctx.strokeStyle = `rgba(255, 30, 110, ${Math.max(0, 0.48 * (1 - ringProg))})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Cinta de precaución superior e inferior estilo peligro
        drawRect(0, 0, W, 4, '#18181B');
        drawRect(0, H - 4, W, 4, '#18181B');
        for (let x = -8; x < W + 8; x += 12) {
          const shift = Math.floor((elapsed * 24) % 12);
          drawRect(x + shift, 0, 6, 4, '#FF1E6E');
          drawRect(x - shift, H - 4, 6, 4, '#FF1E6E');
        }

        // Balizas luminosas parpadeantes en esquinas
        const beaconOn = Math.floor(elapsed * 5) % 2 === 0;
        drawRect(6, 6, 4, 4, beaconOn ? '#FF1E6E' : '#450A0A');
        drawRect(W - 10, 6, 4, 4, beaconOn ? '#FF1E6E' : '#450A0A');
        drawRect(6, H - 10, 4, 4, beaconOn ? '#FF1E6E' : '#450A0A');
        drawRect(W - 10, H - 10, 4, 4, beaconOn ? '#FF1E6E' : '#450A0A');

        // Retículas de esquina tácticas [  ]
        ctx.strokeStyle = '#FF1E6E';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(14, 8); ctx.lineTo(8, 8); ctx.lineTo(8, 14);
        ctx.moveTo(W - 14, 8); ctx.lineTo(W - 8, 8); ctx.lineTo(W - 8, 14);
        ctx.moveTo(8, H - 14); ctx.lineTo(8, H - 8); ctx.lineTo(14, H - 8);
        ctx.moveTo(W - 14, H - 8); ctx.lineTo(W - 8, H - 8); ctx.lineTo(W - 8, H - 14);
        ctx.stroke();
      }

      // Dibujar sprite central (Trofeo en Victoria / Calavera Cibernética en Derrota)
      const sprite = didIWin ? TROPHY_SPRITE_16 : DEFEAT_CYBERSKULL_SPRITE_16;
      const scale = 5;
      const spriteSize = 16 * scale;
      const baseX = Math.floor(W / 2 - spriteSize / 2) + shakeX;
      const baseY = Math.floor(H / 2 - spriteSize / 2) + shakeY;
      const bounceY = didIWin ? Math.round(Math.sin(elapsed * 5) * 3) : 0;

      // Trazador láser horizontal emitido por los ojos de la calavera en Derrota
      if (!didIWin) {
        const laserGlow = Math.sin(elapsed * 8) > 0 ? 'rgba(255, 0, 85, 0.55)' : 'rgba(255, 30, 110, 0.3)';
        drawRect(0, baseY + 4.5 * scale, W, 1, laserGlow);
      }

      for (let row = 0; row < 16; row++) {
        const line = sprite[row];
        for (let col = 0; col < 16; col++) {
          const ch = line[col];
          if (ch === '.') continue;
          let color = '#FFFFFF';
          if (didIWin) {
            color =
              ch === 'O'
                ? '#09090B'
                : ch === 'Y'
                ? '#FACC15'
                : ch === 'W'
                ? '#FFFFFF'
                : ch === 'G'
                ? '#00F5D4'
                : '#10B981';
          } else {
            color =
              ch === 'O'
                ? '#09090B'
                : ch === 'S'
                ? '#64748B'
                : ch === 'W'
                ? '#F1F5F9'
                : ch === 'D'
                ? '#0F172A'
                : ch === 'R'
                ? '#991B1B'
                : Math.sin(elapsed * 10) > 0
                ? '#FF0055'
                : '#FF3366';
          }
          drawRect(baseX + col * scale, baseY + row * scale + bounceY, scale, scale, color);
        }
      }

      // Bandas de estática / glitch en Derrota
      if (!didIWin && !prefersReducedMotion && Math.floor(elapsed * 14) % 4 === 0) {
        const gy = Math.floor((elapsed * 83) % (H - 8));
        drawRect(0, gy, W, 3, 'rgba(255, 30, 110, 0.28)');
        drawRect(0, (gy + 28) % H, W, 1, 'rgba(255, 255, 255, 0.35)');
      }

      // Partículas flotantes de satélite o estática
      for (const p of particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y > H) p.y = 0;
        if (p.y < 0) p.y = H;
        if (p.x > W) p.x = 0;
        if (p.x < 0) p.x = W;
        drawRect(p.x, p.y, p.size, p.size, p.color);
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [phase, didIWin]);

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
    const winningTeamLabel =
      winner === 'hiders'
        ? '¡LOS FUGITIVOS ESCAPARON CON GLORIA!'
        : infectionHeadline
        ? infectionHeadline.toUpperCase()
        : '¡LOS BUSCADORES DOMINAN EL MAPA!';
    const tapeLabel = didIWin
      ? '★ BALIZA HUNT CHAMPIONSHIP ★ EXTRACCIÓN EXITOSA ★ VICTORIA TOTAL ★'
      : '⚠ SEÑAL GPS PERDIDA ⚠ EMBOSCADA CONFIRMADA ⚠ OBJETIVO CAÍDO ⚠ MISIÓN FALLIDA ⚠';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={didIWin ? 'Victoria' : 'Derrota'}
        className={`fixed inset-0 z-50 flex h-[100dvh] w-full flex-col items-center justify-between overflow-hidden bg-black text-white select-none ${
          didIWin ? 'shadow-[inset_0_0_120px_rgba(0,245,212,0.22)]' : 'shadow-[inset_0_0_120px_rgba(255,30,110,0.25)]'
        }`}
      >
        {/* Capas CRT y viñeta inmersiva */}
        <div className="pointer-events-none fixed inset-0 dr-scanlines opacity-50" aria-hidden="true" />
        <div className="pointer-events-none fixed inset-0 dr-halftone opacity-30" aria-hidden="true" />

        {/* Cinta superior continua animada */}
        <div
          className={`relative z-10 w-full overflow-hidden border-y-2 py-1.5 font-mono text-[11px] font-extrabold uppercase tracking-[0.25em] ${
            didIWin
              ? 'border-[#00F5D4] bg-[#00F5D4]/20 text-[#00F5D4] shadow-[0_0_20px_rgba(0,245,212,0.4)]'
              : 'border-[#FF1E6E] bg-[#FF1E6E]/20 text-[#FF1E6E] shadow-[0_0_20px_rgba(255,30,110,0.4)]'
          }`}
        >
          <div className="dr-tape-track">
            <span className="px-4">{tapeLabel}</span>
            <span className="px-4">{tapeLabel}</span>
            <span className="px-4">{tapeLabel}</span>
          </div>
        </div>

        {/* Cabecera impactante */}
        <header className="relative z-10 flex w-full max-w-xl flex-col items-center gap-3 px-4 pt-4 dr-slam-in">
          <div
            className={`-skew-x-12 border-2 px-5 py-1.5 font-mono text-xs font-black uppercase tracking-[0.28em] ${
              didIWin
                ? 'border-[#00F5D4] bg-[#00F5D4] text-black shadow-[6px_6px_0_0_#FACC15]'
                : 'border-[#FF1E6E] bg-[#FF1E6E] text-white shadow-[6px_6px_0_0_#FFFFFF]'
            }`}
          >
            <span className="inline-block skew-x-12">
              {didIWin ? '⚡ ¡MISIÓN CUMPLIDA · VICTORIA MAGISTRAL! ⚡' : '🚨 ¡EMBOSCADA · SEÑAL GPS PERDIDA! 🚨'}
            </span>
          </div>

          <div className="w-full px-2 flex justify-center">
            <svg
              viewBox={`-1 -1 ${bannerWord.width + 3} ${bannerWord.height + 3}`}
              shapeRendering="crispEdges"
              className="h-auto w-full max-w-[360px] sm:max-w-[460px] drop-shadow-[0_0_15px_rgba(255,255,255,0.35)]"
              role="img"
              aria-label={didIWin ? 'VICTORIA' : 'DERROTA'}
            >
              {bannerWord.rects.map((r) => (
                <rect
                  key={`s-${r.key}`}
                  x={r.x + 1}
                  y={r.y + 1}
                  width={1}
                  height={1}
                  fill={didIWin ? '#00F5D4' : '#FF1E6E'}
                />
              ))}
              {bannerWord.rects.map((r) => (
                <rect
                  key={r.key}
                  x={r.x}
                  y={r.y}
                  width={1}
                  height={1}
                  fill="#FFFFFF"
                />
              ))}
            </svg>
          </div>

          <div className="text-center space-y-1.5 px-2">
            <p
              className={`font-display text-base sm:text-lg font-black uppercase tracking-wider drop-shadow-md ${
                didIWin ? 'text-[#FACC15]' : 'text-[#FF1E6E]'
              }`}
            >
              {winningTeamLabel}
            </p>
            <p className="font-mono text-xs text-zinc-300 max-w-md mx-auto">{reasonText}</p>
          </div>
        </header>

        {/* Escenario central con marco holográfico */}
        <main className="relative z-10 flex flex-1 flex-col items-center justify-center w-full max-w-md px-4 my-3">
          <div
            className={`relative flex items-center justify-center border-4 bg-zinc-950 p-2 rounded-2xl ${
              didIWin
                ? 'border-[#00F5D4] shadow-[0_0_35px_rgba(0,245,212,0.45),10px_10px_0_0_#FACC15]'
                : 'border-[#FF1E6E] shadow-[0_0_35px_rgba(255,30,110,0.45),10px_10px_0_0_#52525B]'
            }`}
          >
            <canvas
              ref={canvasRef}
              width={160}
              height={160}
              className="h-[240px] w-[240px] sm:h-[300px] sm:w-[300px] block pixelated rounded-lg"
            />
          </div>
        </main>

        {/* Controles inferiores */}
        <footer className="relative z-10 flex w-full flex-col items-center gap-3 pb-safe">
          <div className="flex w-full max-w-md flex-col gap-2.5 px-4">
            {audioBlocked && (
              <button
                type="button"
                onClick={() => {
                  unlockRetroAudio();
                  setAudioBlocked(false);
                  const victoryKey = `${matchKey || 'default'}:${didIWin ? 'win' : 'lose'}`;
                  if (!(didIWin && playedVictoryThemeKeys.has(victoryKey))) {
                    playbackRef.current?.stop();
                    const nextPlayback = playMatchResultTheme(didIWin);
                    playbackRef.current = nextPlayback;
                    if (didIWin) {
                      playedVictoryThemeKeys.add(victoryKey);
                    }
                  }
                }}
                className={`flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-xl border-2 px-4 py-2.5 font-display text-xs font-extrabold uppercase text-white transition-transform active:scale-95 ${
                  didIWin
                    ? 'border-[#00F5D4] bg-[#00F5D4]/25 hover:bg-[#00F5D4]/35 shadow-[0_0_15px_rgba(0,245,212,0.3)]'
                    : 'border-[#FF1E6E] bg-[#FF1E6E]/25 hover:bg-[#FF1E6E]/35 shadow-[0_0_15px_rgba(255,30,110,0.3)]'
                }`}
              >
                <Volume2 className="h-5 w-5 animate-bounce" aria-hidden="true" />
                <span>Activar música y efectos</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (didIWin) {
                  playedVictoryThemeKeys.add(`${matchKey || 'default'}:win`);
                }
                setPhase('summary');
              }}
              className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-black bg-white px-5 py-3 font-display text-sm font-black uppercase tracking-wider text-black shadow-[4px_4px_0_0_#52525B] hover:bg-zinc-100 active:translate-y-0.5 transition-all`}
            >
              <Trophy className="h-5 w-5 text-amber-500" aria-hidden="true" />
              <span>Ver estadísticas y marcador</span>
            </button>
          </div>

          <div
            className={`w-full overflow-hidden border-t-2 py-1.5 font-mono text-[10px] font-extrabold uppercase tracking-[0.25em] ${
              didIWin
                ? 'border-[#FACC15] bg-black text-[#FACC15]'
                : 'border-white/30 bg-black text-zinc-400'
            }`}
          >
            <div className="dr-tape-track">
              <span className="px-4">{tapeLabel}</span>
              <span className="px-4">{tapeLabel}</span>
              <span className="px-4">{tapeLabel}</span>
            </div>
          </div>
        </footer>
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
