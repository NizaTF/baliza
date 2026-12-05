import {
  CaughtRecord,
  DecoyRecord,
  ExtractionBeacon,
  InfectedRecord,
  PlayerLocationPayload,
  PlayerRecord,
  PlayerRole,
  StormZonePhase,
} from '../types/game';
import { safeLocalGet, safeLocalSet } from './safeStorage';
import { distanceMeters, VALENCIA_CENTER } from './zones';

import {
  advanceAlongStreetRoute,
  findNearestStreetNodeId,
  findStreetPath,
  pickNextNeighborTowardPoint,
  pickStreetEscapeTargetNode,
  pickStreetPatrolTargetNode,
  snapToStreet,
  StreetGraph,
} from './botStreetGraph';

const SECRET_UNLOCK_KEY = 'baliza_secret_sandbox_v1';
const FORCE_LOCAL_KEY = 'baliza_force_local_db_v1';

const BOT_PREFIX = 'bot_solo_';

// Velocidades humanas realistas en entorno urbano (m/s)
export const BOT_WALK_SPEED_MPS = 1.4; // ~5.0 km/h paso normal
export const BOT_JOG_SPEED_MPS = 2.15; // ~7.7 km/h trote sostenido
export const BOT_SPRINT_SPEED_MPS = 3.45; // ~12.4 km/h carrera urbana (con límite de resistencia)
export const BOT_TIRED_SPEED_MPS = 1.2; // ~4.3 km/h recuperando aliento

const STAMINA_DRAIN_PER_SEC = 0.068; // ~14.7 s de sprint continuo máximo
const STAMINA_RECOVER_WALK_PER_SEC = 0.072; // ~13.9 s de recuperación caminando
const STAMINA_RECOVER_JOG_PER_SEC = 0.02;
const STAMINA_RECOVER_REST_PER_SEC = 0.095;
const SPRINT_RESUME_THRESHOLD = 0.34;

export const BOT_TEMPLATES: ReadonlyArray<{
  name: string;
  emoji: string;
  color: string;
}> = [
  { name: 'Bot Alfa', emoji: '🤖', color: '#2563EB' },
  { name: 'Bot Zorro', emoji: '🦊', color: '#D97706' },
  { name: 'Bot Sombra', emoji: '🥷', color: '#7C3AED' },
  { name: 'Bot Eco', emoji: '🦉', color: '#0D9488' },
  { name: 'Bot Pulpo', emoji: '🐙', color: '#E11D48' },
  { name: 'Bot Rayo', emoji: '⚡', color: '#059669' },
  { name: 'Bot Mapache', emoji: '🦝', color: '#2563EB' },
  { name: 'Bot Tibu', emoji: '🦈', color: '#0D9488' },
];

type SandboxListener = (unlocked: boolean) => void;
const listeners = new Set<SandboxListener>();

export function isBotPlayerId(playerId: string): boolean {
  return playerId.startsWith(BOT_PREFIX);
}

export function isSecretSandboxUnlocked(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('lab') === '1' || params.get('test') === '1') {
        safeLocalSet(SECRET_UNLOCK_KEY, '1');
        safeLocalSet(FORCE_LOCAL_KEY, '1');
        return true;
      }
    } catch {
      // Ignore URL parse error
    }
  }
  return safeLocalGet(SECRET_UNLOCK_KEY) === '1';
}

export function setSecretSandboxUnlocked(unlocked: boolean): void {
  safeLocalSet(SECRET_UNLOCK_KEY, unlocked ? '1' : '0');
  if (unlocked) {
    safeLocalSet(FORCE_LOCAL_KEY, '1');
  } else {
    safeLocalSet(FORCE_LOCAL_KEY, '0');
  }
  listeners.forEach((fn) => fn(unlocked));
}

export function subscribeSecretSandbox(listener: SandboxListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isForceLocalSandboxEnabled(): boolean {
  return safeLocalGet(FORCE_LOCAL_KEY) === '1';
}

export function setForceLocalSandboxEnabled(enabled: boolean): void {
  safeLocalSet(FORCE_LOCAL_KEY, enabled ? '1' : '0');
}

export function createBotPlayers(
  count: number,
  existingPlayers: PlayerRecord[],
  roomId: string
): PlayerRecord[] {
  const existingNames = new Set(existingPlayers.map((p) => p.name));
  const now = Date.now();
  const created: PlayerRecord[] = [];
  let templateIdx = 0;

  for (let i = 0; i < count; i++) {
    while (
      templateIdx < BOT_TEMPLATES.length &&
      existingNames.has(BOT_TEMPLATES[templateIdx].name)
    ) {
      templateIdx++;
    }
    const tpl =
      templateIdx < BOT_TEMPLATES.length
        ? BOT_TEMPLATES[templateIdx]
        : {
            name: `Bot #${existingPlayers.length + i + 1}`,
            emoji: '🤖',
            color: '#64748B',
          };
    templateIdx++;
    existingNames.add(tpl.name);

    const id = `${BOT_PREFIX}${now}_${i}_${Math.random().toString(36).slice(2, 6)}`;
    created.push({
      id,
      room_id: roomId,
      name: tpl.name,
      emoji: tpl.emoji,
      color: tpl.color,
      is_host: false,
      joined_at: new Date(now + i + 1).toISOString(),
    });
  }
  return created;
}

export interface BotMotionVector {
  lat: number;
  lng: number;
  headingRad: number;
  speedMps: number;
  stamina?: number; // 0..1
  isSprinting?: boolean;
  routeNodeIds?: string[];
  routeTargetId?: string;
  recentNodeIds?: string[];
  lastIntent?: 'hold' | 'chase' | 'escape' | 'beacon' | 'storm' | 'patrol' | 'drop';
  replanAtMs?: number;
}

export interface BotIntelligenceContext {
  roles?: Record<string, PlayerRole>;
  caughtMap?: Record<string, CaughtRecord>;
  activeCloaks?: Record<string, string>;
  activeDecoys?: DecoyRecord[];
  activeSupplyDrops?: Array<{ id: string; lat: number; lng: number }>;
  redLightPhase?: 'green' | 'warning' | 'red' | null;
  humanPos?: {
    id: string;
    lat: number;
    lng: number;
    isStill?: boolean;
    cloakActive?: boolean;
  } | null;
  extractionBeacon?: ExtractionBeacon | null;
  beaconUnlocked?: boolean;
  streetGraph?: StreetGraph | null;
  requireStreetGraph?: boolean;
  isHuntPhase?: boolean;
  nowMs?: number;
}

function geoBearingRad(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  metersPerDegLng: number
): number {
  const dy = (toLat - fromLat) * 111320;
  const dx = (toLng - fromLng) * metersPerDegLng;
  return Math.atan2(dy, dx);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * Calcula un `dtSec` estable entre ticks reales de bots y descarta ráfagas rápidas (< 420ms)
 * provocadas por renders frecuentes (p. ej. al encoger la zona segura a 10 Hz).
 */
export function computeBotTickDeltaSec(
  lastTickAtMs: number | null,
  nowMs: number,
  maxDtSec = 2.2
): { dtSec: number; shouldSkip: boolean } {
  if (lastTickAtMs === null) {
    return { dtSec: 1.0, shouldSkip: false };
  }
  const elapsedMs = nowMs - lastTickAtMs;
  if (elapsedMs < 420) {
    return { dtSec: 0, shouldSkip: true };
  }
  const dtSec = Math.max(0.45, Math.min(maxDtSec, elapsedMs / 1000));
  return { dtSec, shouldSkip: false };
}

/**
 * Inicializa o actualiza las posiciones virtuales de los bots dentro de la zona segura.
 * Cuando hay grafo de calles OSM, los bots caminan/corren exclusivamente por las calles a velocidades humanas
 * con resistencia (stamina) finita para sprintar, esquivar buscadores o perseguir objetivos.
 */
export function stepBotVectors(
  botIds: string[],
  currentVectors: Record<string, BotMotionVector>,
  anchor: { lat: number; lng: number },
  safeCenter: { lat: number; lng: number },
  safeRadiusM: number,
  dtSec: number,
  nearAnchor = false,
  intelligence?: BotIntelligenceContext
): {
  nextVectors: Record<string, BotMotionVector>;
  payloads: PlayerLocationPayload[];
} {
  const nextVectors: Record<string, BotMotionVector> = {};
  const payloads: PlayerLocationPayload[] = [];
  const now = intelligence?.nowMs ?? Date.now();
  const clampedDt = Math.max(0.2, Math.min(2.5, dtSec));
  const baseLat = anchor?.lat || safeCenter?.lat || VALENCIA_CENTER.lat;
  const baseLng = anchor?.lng || safeCenter?.lng || VALENCIA_CENTER.lng;
  const metersPerDegLat = 111320;
  const metersPerDegLng = Math.max(
    20000,
    111320 * Math.cos((baseLat * Math.PI) / 180)
  );

  const roles = intelligence?.roles || {};
  const caughtMap = intelligence?.caughtMap || {};
  const activeCloaks = intelligence?.activeCloaks || {};
  const activeDecoys = (intelligence?.activeDecoys || []).filter(
    (d) => new Date(d.expiresAt).getTime() > now
  );
  const human = intelligence?.humanPos ?? null;
  const isHunt = Boolean(intelligence?.isHuntPhase);
  const rawStreetGraph = intelligence?.streetGraph ?? null;
  const streetGraph =
    rawStreetGraph &&
    distanceMeters(
      rawStreetGraph.centerLat,
      rawStreetGraph.centerLng,
      safeCenter.lat,
      safeCenter.lng
    ) <= Math.max(2500, rawStreetGraph.radiusM + safeRadiusM + 600)
      ? rawStreetGraph
      : null;
  const requireStreetGraph = Boolean(intelligence?.requireStreetGraph);
  const beacon = intelligence?.extractionBeacon ?? null;
  const beaconUnlocked = Boolean(intelligence?.beaconUnlocked ?? Boolean(beacon));
  const activeSupplyDrops = intelligence?.activeSupplyDrops || [];
  const redLightPhase = intelligence?.redLightPhase ?? null;

  // Construir lista de posiciones actuales conocidas antes de mover cada bot
  const knownPositions: Record<string, { lat: number; lng: number }> = {};
  botIds.forEach((id) => {
    if (currentVectors[id]) {
      knownPositions[id] = {
        lat: currentVectors[id].lat,
        lng: currentVectors[id].lng,
      };
    }
  });
  if (human) {
    knownPositions[human.id] = { lat: human.lat, lng: human.lng };
  }

  const activeSeekerBotIds = botIds.filter(
    (id) => (roles[id] ?? 'hider') === 'seeker' && !caughtMap[id]
  );

  botIds.forEach((botId, index) => {
    const prev = currentVectors[botId];
    const myRole = roles[botId] ?? 'hider';

    let lat = baseLat;
    let lng = baseLng;
    let headingRad = 0;
    let speedMps: number;
    let stamina =
      prev && typeof prev.stamina === 'number' ? clamp01(prev.stamina) : 1;
    let isSprinting = Boolean(prev?.isSprinting);
    let routeNodeIds = prev?.routeNodeIds ? [...prev.routeNodeIds] : [];
    let routeTargetId = prev?.routeTargetId;
    let recentNodeIds = prev?.recentNodeIds ? [...prev.recentNodeIds] : [];
    let lastIntent = prev?.lastIntent ?? 'patrol';
    let replanAtMs = prev?.replanAtMs ?? 0;

    if (!prev || nearAnchor) {
      const angle = ((index * 137.5) % 360) * (Math.PI / 180);
      const spreadM = nearAnchor
        ? 18 + (index % 4) * 11
        : Math.min(Math.max(35, safeRadiusM * 0.45), 40 + index * 22);
      let spawnLat = baseLat + (Math.sin(angle) * spreadM) / metersPerDegLat;
      let spawnLng = baseLng + (Math.cos(angle) * spreadM) / metersPerDegLng;

      if (streetGraph) {
        const snapped = snapToStreet(streetGraph, spawnLat, spawnLng);
        if (snapped) {
          spawnLat = snapped.lat;
          spawnLng = snapped.lng;
          recentNodeIds = [snapped.nearestNodeId];
        }
      }

      lat = spawnLat;
      lng = spawnLng;
      headingRad = angle + Math.PI / 2;
      if (requireStreetGraph && !streetGraph) {
        speedMps = 0;
        lastIntent = 'hold';
      } else {
        speedMps = BOT_WALK_SPEED_MPS + (index % 3) * 0.08;
      }
      stamina = 1;
      isSprinting = false;
      routeNodeIds = [];
      routeTargetId = undefined;
      replanAtMs = 0;
    } else {
      // Si el grafo de calles terminó de cargar después del spawn inicial, alinear bot a la calle más cercana
      let curLat = prev.lat;
      let curLng = prev.lng;
      let currentSnap = streetGraph
        ? snapToStreet(streetGraph, curLat, curLng)
        : null;
      if (currentSnap && currentSnap.distToStreetM > 1.5) {
        curLat = currentSnap.lat;
        curLng = currentSnap.lng;
        currentSnap = streetGraph ? snapToStreet(streetGraph, curLat, curLng) : null;
        routeNodeIds = [];
        routeTargetId = undefined;
      }

      const distFromSafe = distanceMeters(
        curLat,
        curLng,
        safeCenter.lat,
        safeCenter.lng
      );

      // 1. Determinar intención táctica, objetivo y si conviene sprintar o reservar energía
      let intent: NonNullable<BotMotionVector['lastIntent']> = 'patrol';
      let targetPoint: { lat: number; lng: number } | null = null;
      let threatPoint: { lat: number; lng: number; dist: number } | null = null;
      let wantsSprint = false;
      let desiredBaseSpeed = BOT_WALK_SPEED_MPS + (index % 3) * 0.07;

      const nearestDrop = (() => {
        if (activeSupplyDrops.length === 0) return null;
        let best: { id: string; lat: number; lng: number; dist: number } | null = null;
        for (const d of activeSupplyDrops) {
          const dist = distanceMeters(curLat, curLng, d.lat, d.lng);
          if (!best || dist < best.dist) {
            best = { id: d.id, lat: d.lat, lng: d.lng, dist };
          }
        }
        return best;
      })();

      if (isHunt && myRole === 'hider' && redLightPhase === 'red') {
        // En Luz Roja todos los fugitivos se quedan completamente quietos
        intent = 'hold';
        desiredBaseSpeed = 0;
        wantsSprint = false;
      } else if (isHunt && myRole === 'hider' && redLightPhase === 'warning') {
        // Luz ámbar: los bots fugitivos frenan con antelación o caminan muy lento
        if (index % 3 !== 2) {
          intent = 'hold';
          desiredBaseSpeed = 0;
        } else {
          intent = 'patrol';
          desiredBaseSpeed = BOT_TIRED_SPEED_MPS * 0.8;
        }
      } else if (distFromSafe > safeRadiusM * 0.85) {
        intent = 'storm';
        targetPoint = { lat: safeCenter.lat, lng: safeCenter.lng };
        wantsSprint = distFromSafe > safeRadiusM * 0.94;
        desiredBaseSpeed = wantsSprint ? BOT_SPRINT_SPEED_MPS : BOT_JOG_SPEED_MPS;
      } else if (!isHunt && intelligence?.isHuntPhase === false) {
        if (myRole === 'seeker') {
          // En fase de escondite, el buscador espera quieto o patrulla muy despacio
          intent = 'hold';
          desiredBaseSpeed = 0;
        } else {
          // Los fugitivos aprovechan para alejarse por las calles a trote moderado
          intent = 'patrol';
          desiredBaseSpeed = BOT_JOG_SPEED_MPS;
          wantsSprint = stamina > 0.6;
        }
      } else if (isHunt && myRole === 'seeker') {
        // Buscador inteligente: busca fugitivos visibles / señuelos, repartiendo presión si hay varios buscadores
        const candidates: Array<{
          id: string;
          lat: number;
          lng: number;
          dist: number;
          isDecoy: boolean;
        }> = [];

        Object.entries(knownPositions).forEach(([pid, pos]) => {
          if (pid === botId) return;
          if ((roles[pid] ?? 'hider') !== 'hider' || caughtMap[pid]) return;
          const cloakUntil = activeCloaks[pid]
            ? new Date(activeCloaks[pid]).getTime()
            : 0;
          if (cloakUntil > now) return;
          if (human && pid === human.id && (human.isStill || human.cloakActive)) {
            return;
          }
          candidates.push({
            id: pid,
            lat: pos.lat,
            lng: pos.lng,
            dist: distanceMeters(curLat, curLng, pos.lat, pos.lng),
            isDecoy: false,
          });
        });

        activeDecoys.forEach((decoy) => {
          candidates.push({
            id: decoy.id,
            lat: decoy.lat,
            lng: decoy.lng,
            dist: distanceMeters(curLat, curLng, decoy.lat, decoy.lng),
            isDecoy: true,
          });
        });

        candidates.sort((a, b) => a.dist - b.dist);
        const seekerOrderIdx = Math.max(0, activeSeekerBotIds.indexOf(botId));
        const chosen =
          candidates.length > 1 && seekerOrderIdx % 2 === 1
            ? candidates[1]
            : candidates[0] ?? null;

        if (chosen) {
          intent = 'chase';
          targetPoint = { lat: chosen.lat, lng: chosen.lng };
          if (chosen.dist <= 135) {
            wantsSprint = true;
            desiredBaseSpeed = BOT_SPRINT_SPEED_MPS;
          } else {
            desiredBaseSpeed = BOT_JOG_SPEED_MPS;
          }
        } else if (nearestDrop && nearestDrop.dist <= 165) {
          intent = 'drop';
          targetPoint = { lat: nearestDrop.lat, lng: nearestDrop.lng };
          desiredBaseSpeed = BOT_JOG_SPEED_MPS;
        } else if (beacon && beaconUnlocked && seekerOrderIdx % 2 === 1) {
          // Si no ve fugitivos, un buscador vigila la baliza activa
          intent = 'beacon';
          targetPoint = { lat: beacon.lat, lng: beacon.lng };
          desiredBaseSpeed = BOT_JOG_SPEED_MPS;
        } else {
          intent = 'patrol';
          desiredBaseSpeed = BOT_WALK_SPEED_MPS + (index % 2) * 0.12;
        }
      } else if (isHunt && myRole === 'hider') {
        // Fugitivo inteligente: evalúa amenaza más cercana, drops cercanos, zona segura y baliza
        let nearestSeeker: { lat: number; lng: number; dist: number } | null = null;
        for (const [pid, pos] of Object.entries(knownPositions)) {
          if (pid === botId || (roles[pid] ?? 'hider') !== 'seeker') continue;
          const d = distanceMeters(curLat, curLng, pos.lat, pos.lng);
          if (!nearestSeeker || d < nearestSeeker.dist) {
            nearestSeeker = { lat: pos.lat, lng: pos.lng, dist: d };
          }
        }

        if (nearestSeeker && nearestSeeker.dist < 68) {
          threatPoint = nearestSeeker;
          intent = 'escape';
          wantsSprint = true;
          desiredBaseSpeed = BOT_SPRINT_SPEED_MPS;
        } else if (nearestSeeker && nearestSeeker.dist < 115) {
          threatPoint = nearestSeeker;
          intent = 'escape';
          desiredBaseSpeed = BOT_JOG_SPEED_MPS;
        } else if (nearestDrop && nearestDrop.dist <= 190) {
          intent = 'drop';
          targetPoint = { lat: nearestDrop.lat, lng: nearestDrop.lng };
          wantsSprint = nearestDrop.dist <= 65 && stamina >= 0.45;
          desiredBaseSpeed = wantsSprint ? BOT_SPRINT_SPEED_MPS : BOT_JOG_SPEED_MPS;
        } else if (beacon && beaconUnlocked) {
          const distBeacon = distanceMeters(curLat, curLng, beacon.lat, beacon.lng);
          if (distBeacon > beacon.radiusM * 0.75) {
            intent = 'beacon';
            targetPoint = { lat: beacon.lat, lng: beacon.lng };
            wantsSprint = distBeacon < 50 && stamina >= 0.5;
            desiredBaseSpeed = wantsSprint
              ? BOT_SPRINT_SPEED_MPS
              : BOT_JOG_SPEED_MPS;
          } else {
            // Ya dentro de la baliza, mantener posición prudente recuperando energía
            intent = 'hold';
            desiredBaseSpeed = 0.6;
          }
        } else {
          intent = 'patrol';
          desiredBaseSpeed = BOT_WALK_SPEED_MPS;
        }
      }

      // 2. Gestión de resistencia (stamina) con histéresis para no oscilar cada segundo
      if (wantsSprint && desiredBaseSpeed >= BOT_SPRINT_SPEED_MPS - 0.1) {
        if (isSprinting && stamina > 0.03) {
          isSprinting = true;
        } else if (!isSprinting && stamina >= SPRINT_RESUME_THRESHOLD) {
          isSprinting = true;
        } else {
          isSprinting = false;
        }
      } else {
        isSprinting = false;
      }

      if (isSprinting) {
        speedMps = BOT_SPRINT_SPEED_MPS - (index % 3) * 0.08;
        stamina = clamp01(stamina - STAMINA_DRAIN_PER_SEC * clampedDt);
        if (stamina <= 0.03) {
          isSprinting = false;
        }
      } else if (wantsSprint && stamina < SPRINT_RESUME_THRESHOLD) {
        // Sin suficiente energía para sprintar: bajar a paso rápido/recuperación
        speedMps = BOT_TIRED_SPEED_MPS + stamina * 0.8;
        stamina = clamp01(stamina + STAMINA_RECOVER_WALK_PER_SEC * clampedDt);
      } else if (desiredBaseSpeed <= 0.4) {
        speedMps = desiredBaseSpeed;
        stamina = clamp01(stamina + STAMINA_RECOVER_REST_PER_SEC * clampedDt);
      } else if (desiredBaseSpeed <= BOT_WALK_SPEED_MPS + 0.25) {
        speedMps = desiredBaseSpeed;
        stamina = clamp01(stamina + STAMINA_RECOVER_WALK_PER_SEC * clampedDt);
      } else {
        speedMps = desiredBaseSpeed;
        stamina = clamp01(stamina + STAMINA_RECOVER_JOG_PER_SEC * clampedDt);
      }

      const stepM = speedMps * clampedDt;

      // 3. Mover estrictamente por calles cuando existe StreetGraph
      if (streetGraph && currentSnap) {
        if (stepM <= 0.05) {
          lat = curLat;
          lng = curLng;
          headingRad = prev.headingRad;
        } else {
          const safeBoundsOpt = {
            lat: safeCenter.lat,
            lng: safeCenter.lng,
            maxRadiusM: Math.max(30, safeRadiusM * 0.84),
          };
          const avoidOpt =
            myRole === 'hider' && threatPoint
              ? { lat: threatPoint.lat, lng: threatPoint.lng, radiusM: 75 }
              : null;

          const intentChanged = intent !== lastIntent;
          const needsNewRoute =
            routeNodeIds.length === 0 || intentChanged || now >= replanAtMs;
          let movedOnSameSegment = false;

          if (needsNewRoute) {
            let goalNodeId: string | null = null;
            if (intent === 'escape' && threatPoint) {
              goalNodeId = pickStreetEscapeTargetNode(
                streetGraph,
                currentSnap.nearestNodeId,
                threatPoint,
                safeCenter,
                safeRadiusM,
                recentNodeIds
              );
            } else if (
              (intent === 'chase' ||
                intent === 'beacon' ||
                intent === 'storm' ||
                intent === 'drop') &&
              targetPoint
            ) {
              goalNodeId = findNearestStreetNodeId(
                streetGraph,
                targetPoint.lat,
                targetPoint.lng
              );
            } else {
              goalNodeId = pickStreetPatrolTargetNode(
                streetGraph,
                currentSnap.nearestNodeId,
                safeCenter,
                safeRadiusM,
                recentNodeIds,
                index
              );
            }

            if (goalNodeId) {
              const path = findStreetPath(
                streetGraph,
                currentSnap.nearestNodeId,
                goalNodeId,
                {
                  avoidPos: avoidOpt,
                  safeBoundary: safeBoundsOpt,
                }
              );
              if (path.length > 0) {
                routeTargetId = goalNodeId;
                const startNode = streetGraph.nodes[path[0]];
                const dToStart = startNode
                  ? distanceMeters(curLat, curLng, startNode.lat, startNode.lng)
                  : 0;
                const alreadyOnFirstSegment =
                  path.length > 1 &&
                  (dToStart <= 1.2 || path[1] === currentSnap.edgeEndNodeId);
                routeNodeIds = alreadyOnFirstSegment ? path.slice(1) : path;
              }
            }

            // Descartar cabeza trivial si ya estamos encima de ese único nodo de ruta
            if (routeNodeIds.length === 1) {
              const onlyNode = streetGraph.nodes[routeNodeIds[0]];
              if (
                onlyNode &&
                distanceMeters(curLat, curLng, onlyNode.lat, onlyNode.lng) <= 0.35
              ) {
                routeNodeIds = [];
              }
            }

            // Si la ruta quedó vacía y aún debemos movernos, evitar congelamiento en intersección
            if (routeNodeIds.length === 0) {
              if (
                (intent === 'chase' ||
                  intent === 'beacon' ||
                  intent === 'storm' ||
                  intent === 'drop') &&
                targetPoint
              ) {
                const distDirect = distanceMeters(
                  curLat,
                  curLng,
                  targetPoint.lat,
                  targetPoint.lng
                );
                const targetSnap =
                  distDirect <= 36
                    ? snapToStreet(streetGraph, targetPoint.lat, targetPoint.lng)
                    : null;
                const sameSegment =
                  targetSnap &&
                  ((targetSnap.nearestNodeId === currentSnap.nearestNodeId &&
                    targetSnap.edgeEndNodeId === currentSnap.edgeEndNodeId) ||
                    (targetSnap.nearestNodeId === currentSnap.edgeEndNodeId &&
                      targetSnap.edgeEndNodeId === currentSnap.nearestNodeId));
                if (targetSnap && sameSegment) {
                  const dSnap = distanceMeters(
                    curLat,
                    curLng,
                    targetSnap.lat,
                    targetSnap.lng
                  );
                  const moveRatio = dSnap > 0.2 ? Math.min(1, stepM / dSnap) : 1;
                  lat = curLat + (targetSnap.lat - curLat) * moveRatio;
                  lng = curLng + (targetSnap.lng - curLng) * moveRatio;
                  headingRad =
                    dSnap > 0.2
                      ? geoBearingRad(
                          curLat,
                          curLng,
                          targetSnap.lat,
                          targetSnap.lng,
                          metersPerDegLng
                        )
                      : prev.headingRad;
                  movedOnSameSegment = true;
                } else {
                  const nextToward = pickNextNeighborTowardPoint(
                    streetGraph,
                    currentSnap.nearestNodeId,
                    targetPoint.lat,
                    targetPoint.lng,
                    recentNodeIds
                  );
                  if (nextToward) {
                    routeNodeIds = [nextToward];
                    routeTargetId = nextToward;
                  }
                }
              }

              if (!movedOnSameSegment && routeNodeIds.length === 0) {
                const patrolFallback = pickStreetPatrolTargetNode(
                  streetGraph,
                  currentSnap.nearestNodeId,
                  safeCenter,
                  safeRadiusM,
                  recentNodeIds,
                  index
                );
                if (patrolFallback && patrolFallback !== currentSnap.nearestNodeId) {
                  const fallbackPath = findStreetPath(
                    streetGraph,
                    currentSnap.nearestNodeId,
                    patrolFallback,
                    { safeBoundary: safeBoundsOpt }
                  );
                  if (fallbackPath.length > 1) {
                    routeNodeIds = fallbackPath.slice(1);
                    routeTargetId = patrolFallback;
                  } else {
                    const directNbs = streetGraph.adj[currentSnap.nearestNodeId] || [];
                    if (directNbs.length > 0) {
                      routeNodeIds = [directNbs[0].to];
                      routeTargetId = directNbs[0].to;
                    }
                  }
                }
              }
            }

            replanAtMs =
              routeNodeIds.length === 0
                ? now + 450
                : now +
                  (intent === 'chase' || intent === 'escape'
                    ? 2400
                    : intent === 'storm'
                    ? 3000
                    : 4500);
          }

          if (routeNodeIds.length > 0) {
            const moved = advanceAlongStreetRoute(
              streetGraph,
              curLat,
              curLng,
              routeNodeIds,
              stepM,
              prev.headingRad
            );
            lat = moved.lat;
            lng = moved.lng;
            headingRad = moved.headingRad;
            routeNodeIds = moved.remainingRoute;
            if (moved.reachedNodeIds.length > 0) {
              recentNodeIds = [
                ...recentNodeIds,
                ...moved.reachedNodeIds,
              ].slice(-6);
            }
          } else if (movedOnSameSegment) {
            // Posición ya avanzada sobre el tramo de calle compartido hacia el objetivo
          } else if (
            (intent === 'chase' ||
              intent === 'beacon' ||
              intent === 'storm' ||
              intent === 'drop') &&
            targetPoint &&
            distanceMeters(curLat, curLng, targetPoint.lat, targetPoint.lng) <= 32
          ) {
            // Acercamiento final sobre el mismo tramo de calle más próximo al objetivo
            const targetSnap = snapToStreet(
              streetGraph,
              targetPoint.lat,
              targetPoint.lng
            );
            const sameSegment =
              targetSnap &&
              ((targetSnap.nearestNodeId === currentSnap.nearestNodeId &&
                targetSnap.edgeEndNodeId === currentSnap.edgeEndNodeId) ||
                (targetSnap.nearestNodeId === currentSnap.edgeEndNodeId &&
                  targetSnap.edgeEndNodeId === currentSnap.nearestNodeId));
            if (targetSnap && sameSegment) {
              const dSnap = distanceMeters(
                curLat,
                curLng,
                targetSnap.lat,
                targetSnap.lng
              );
              const moveRatio = dSnap > 0.2 ? Math.min(1, stepM / dSnap) : 1;
              lat = curLat + (targetSnap.lat - curLat) * moveRatio;
              lng = curLng + (targetSnap.lng - curLng) * moveRatio;
              headingRad =
                dSnap > 0.2
                  ? geoBearingRad(
                      curLat,
                      curLng,
                      targetSnap.lat,
                      targetSnap.lng,
                      metersPerDegLng
                    )
                  : prev.headingRad;
            } else {
              lat = curLat;
              lng = curLng;
              headingRad = prev.headingRad;
            }
          } else {
            lat = curLat;
            lng = curLng;
            headingRad = prev.headingRad;
          }
        }
      } else if (requireStreetGraph) {
        // Sin grafo de calles aún cargado: mantener bot inmóvil para evitar que atraviese edificios
        lat = curLat;
        lng = curLng;
        headingRad = prev.headingRad;
        speedMps = 0;
        isSprinting = false;
        intent = 'hold';
      } else {
        // Respaldo libre (exclusivo de tests unitarios sin grafo)
        headingRad = prev.headingRad + (Math.random() - 0.5) * 0.45;
        if (intent === 'chase' || intent === 'beacon' || intent === 'storm') {
          if (targetPoint) {
            headingRad =
              geoBearingRad(
                curLat,
                curLng,
                targetPoint.lat,
                targetPoint.lng,
                metersPerDegLng
              ) + (Math.random() - 0.5) * 0.22;
          }
        } else if (intent === 'escape' && threatPoint) {
          headingRad =
            geoBearingRad(
              curLat,
              curLng,
              threatPoint.lat,
              threatPoint.lng,
              metersPerDegLng
            ) +
            Math.PI +
            (Math.random() - 0.5) * 0.35;
        }

        lat = curLat + (Math.sin(headingRad) * stepM) / metersPerDegLat;
        lng = curLng + (Math.cos(headingRad) * stepM) / metersPerDegLng;

        const nextDistSafe = distanceMeters(
          lat,
          lng,
          safeCenter.lat,
          safeCenter.lng
        );
        const maxAllow = Math.max(25, safeRadiusM * 0.86);
        if (nextDistSafe > maxAllow) {
          headingRad = geoBearingRad(
            curLat,
            curLng,
            safeCenter.lat,
            safeCenter.lng,
            metersPerDegLng
          );
          lat = curLat + (Math.sin(headingRad) * stepM) / metersPerDegLat;
          lng = curLng + (Math.cos(headingRad) * stepM) / metersPerDegLng;
        }
      }

      lastIntent = intent;
    }

    nextVectors[botId] = {
      lat,
      lng,
      headingRad,
      speedMps,
      stamina,
      isSprinting,
      routeNodeIds,
      routeTargetId,
      recentNodeIds,
      lastIntent,
      replanAtMs,
    };
    const distZone = distanceMeters(lat, lng, safeCenter.lat, safeCenter.lng);
    payloads.push({
      playerId: botId,
      lat,
      lng,
      accuracy: 4,
      inStorm: distZone > safeRadiusM,
      stormExposed: false,
      updatedAt: now,
      locationStatus: 'active',
      locationDisabled: false,
      speedMps,
      isStill: speedMps < 0.45,
    });
  });

  return { nextVectors, payloads };
}

export function findBotAutoCapture(params: {
  players: PlayerRecord[];
  roles: Record<string, PlayerRole>;
  caughtMap: Record<string, CaughtRecord>;
  locations: Record<string, { lat: number; lng: number }>;
  humanPlayer?: { id: string; lat: number; lng: number } | null;
  captureRadiusM?: number;
}): { seekerBotId: string; targetId: string } | null {
  const {
    players,
    roles,
    caughtMap,
    locations,
    humanPlayer,
    captureRadiusM = 16,
  } = params;

  const seekers = players.filter(
    (p) =>
      isBotPlayerId(p.id) &&
      (roles[p.id] ?? 'hider') === 'seeker' &&
      !caughtMap[p.id]
  );
  const hiders = players.filter(
    (p) => (roles[p.id] ?? 'hider') === 'hider' && !caughtMap[p.id]
  );

  for (const seeker of seekers) {
    const seekerLoc = locations[seeker.id];
    if (!seekerLoc) continue;
    for (const hider of hiders) {
      const hiderLoc =
        humanPlayer && hider.id === humanPlayer.id
          ? { lat: humanPlayer.lat, lng: humanPlayer.lng }
          : locations[hider.id];
      if (!hiderLoc) continue;
      if (
        distanceMeters(
          seekerLoc.lat,
          seekerLoc.lng,
          hiderLoc.lat,
          hiderLoc.lng
        ) <= captureRadiusM
      ) {
        return { seekerBotId: seeker.id, targetId: hider.id };
      }
    }
  }
  return null;
}

export function pickBotAbilityAction(params: {
  players: PlayerRecord[];
  roles: Record<string, PlayerRole>;
  caughtMap: Record<string, CaughtRecord>;
  abilityUses: Record<string, number>;
  abilitiesMax: number;
  abilitiesBaseMax?: number;
  dropBonusChargesBy?: Record<string, number>;
  preferredBotId?: string;
}): {
  botId: string;
  botName: string;
  role: PlayerRole;
  kind: 'decoy' | 'cloak' | 'sonar' | 'scan';
} | null {
  const {
    players,
    roles,
    caughtMap,
    abilityUses,
    abilitiesMax,
    abilitiesBaseMax,
    dropBonusChargesBy,
    preferredBotId,
  } = params;

  const eligible = players.filter((p) => {
    if (!isBotPlayerId(p.id) || caughtMap[p.id]) return false;
    const baseMax = abilitiesBaseMax ?? abilitiesMax;
    const botMax = baseMax + (dropBonusChargesBy?.[p.id] ?? 0);
    return (abilityUses[p.id] ?? 0) < botMax;
  });
  if (eligible.length === 0) return null;

  const chosen =
    (preferredBotId && eligible.find((p) => p.id === preferredBotId)) ||
    eligible[Math.floor(Math.random() * eligible.length)];
  const role: PlayerRole = roles[chosen.id] === 'seeker' ? 'seeker' : 'hider';
  const kind: 'decoy' | 'cloak' | 'sonar' | 'scan' =
    role === 'seeker'
      ? Math.random() < 0.65
        ? 'sonar'
        : 'scan'
      : Math.random() < 0.55
      ? 'decoy'
      : 'cloak';

  return {
    botId: chosen.id,
    botName: chosen.name,
    role,
    kind,
  };
}

const BOT_CHAT_HIDER_LINES = [
  'Me muevo pegado al borde de la zona segura.',
  '¡Cuidado! Creo que un buscador viene hacia aquí.',
  'Voy acercándome a la zona de la Baliza.',
  'Si alguien tiene Señuelo, guardadlo para el cierre.',
  'Todo tranquilo por mi sector de momento.',
];

const BOT_CHAT_SEEKER_LINES = [
  'Rastreando el perímetro central ahora mismo.',
  '¡Ojo con la Baliza verde, que nadie la active!',
  'Creo haber visto un movimiento hace unos segundos.',
  'Voy directo a por mi objetivo asignado.',
  '¿Alguien ha tirado un señuelo? ¡Sospechoso!',
];

const BOT_CHAT_INFECTED_LINES = [
  '🧟 ¡Ya estoy infectado! Ahora salgo a por los que quedáis.',
  'No vais a poder esconderos mucho más, infectados al ataque.',
  '¡Uno menos! Vamos cerrando el círculo entre todos.',
];

export function pickBotChatMessage(params: {
  players: PlayerRecord[];
  roles: Record<string, PlayerRole>;
  caughtMap: Record<string, CaughtRecord>;
  infectedMap?: Record<string, InfectedRecord>;
  eventHint?: 'catch' | 'ability' | 'beacon' | 'chatter';
  actorBotId?: string;
  forceAllChannel?: boolean;
}): {
  bot: PlayerRecord;
  role: PlayerRole;
  channel: 'all' | 'team';
  text: string;
} | null {
  const {
    players,
    roles,
    caughtMap,
    infectedMap = {},
    eventHint = 'chatter',
    actorBotId,
    forceAllChannel = false,
  } = params;

  const activeBots = players.filter(
    (p) => isBotPlayerId(p.id) && !caughtMap[p.id]
  );
  if (activeBots.length === 0) return null;

  const bot =
    (actorBotId && activeBots.find((p) => p.id === actorBotId)) ||
    activeBots[Math.floor(Math.random() * activeBots.length)];
  const role: PlayerRole = roles[bot.id] === 'seeker' ? 'seeker' : 'hider';
  const isInfected = Boolean(infectedMap[bot.id]);

  let text: string;
  if (eventHint === 'catch') {
    text = isInfected
      ? '🧟 ¡Capturado e infectado! Seguimos a por el siguiente.'
      : '🎯 ¡Objetivo cazado! Siguiente blanco fijado.';
  } else if (eventHint === 'ability') {
    text =
      role === 'seeker'
        ? '📡 Habilidad de rastreo lanzada, atentos al radar.'
        : '🎭 Habilidad táctica activada, a despistar un rato.';
  } else if (eventHint === 'beacon') {
    text =
      role === 'hider'
        ? '🚩 ¡La Baliza ya está activa, voy hacia allí!'
        : '🚩 ¡La Baliza está desbloqueada, hay que cubrirla!';
  } else if (isInfected) {
    text =
      BOT_CHAT_INFECTED_LINES[
        Math.floor(Math.random() * BOT_CHAT_INFECTED_LINES.length)
      ];
  } else if (role === 'seeker') {
    text =
      BOT_CHAT_SEEKER_LINES[
        Math.floor(Math.random() * BOT_CHAT_SEEKER_LINES.length)
      ];
  } else {
    text =
      BOT_CHAT_HIDER_LINES[
        Math.floor(Math.random() * BOT_CHAT_HIDER_LINES.length)
      ];
  }

  const channel: 'all' | 'team' =
    forceAllChannel || eventHint === 'catch'
      ? 'all'
      : Math.random() < 0.72
      ? 'all'
      : 'team';

  return { bot, role, channel, text };
}

export function getSafeZoneAnchor(zones: StormZonePhase[]): {
  lat: number;
  lng: number;
  radius: number;
} {
  const first = zones[0];
  if (!first) {
    return { lat: VALENCIA_CENTER.lat, lng: VALENCIA_CENTER.lng, radius: 500 };
  }
  return { lat: first.lat, lng: first.lng, radius: first.radius };
}
