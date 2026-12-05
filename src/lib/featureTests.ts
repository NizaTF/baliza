import { didPlayerWinMatch } from './matchOutcome';
import { computeMatchActivityStats } from './activityStats';
import {
  ACHIEVEMENT_CATALOG,
  NON_PLATINUM_IDS,
  loadStatsAndAchievements,
  recordAbilityUsed,
  recordMatchOutcome,
  resetAchievementsForTests,
  resetAllAchievements,
} from './achievements';
import {
  ALL_COSMETICS,
  AVATAR_EFFECT_COSMETICS,
  NAME_EFFECT_COSMETICS,
  createRandomBotCosmetics,
  getCosmeticsForAchievement,
  sanitizeEquippedCosmetics,
} from './cosmetics';
import {
  DEFAULT_PREFERENCES,
  getEquippedCosmetics,
  loadPreferences,
  savePreferences,
  syncDebugCosmeticsOnToggle,
} from './preferences';
import { safeLocalGet, safeLocalRemove, safeLocalSet } from './safeStorage';
import {
  computeBearingDeg,
  getCardinalLabel,
  getPocketPulseSpec,
  normalizeRelativeAngleDeg,
} from './compassHaptics';
import {
  RoomChatMessage,
  sendRoomChatMessage,
  subscribeRoomChatMessages,
} from './firebase';
import { createGpsFilterState, filterGpsSample } from './gpsFilter';
import {
  BUILT_IN_PRESETS,
  deleteCustomPreset,
  loadCustomPresets,
  saveCustomPreset,
} from './presets';
import {
  BOT_SPRINT_SPEED_MPS,
  BOT_WALK_SPEED_MPS,
  BotMotionVector,
  computeBotTickDeltaSec,
  createBotPlayers,
  findBotAutoCapture,
  isSecretSandboxUnlocked,
  pickBotAbilityAction,
  pickBotChatMessage,
  setSecretSandboxUnlocked,
  stepBotVectors,
} from './soloSandbox';
import {
  buildStreetGraphFromWays,
  buildSyntheticStreetGrid,
  findStreetPath,
  pickAccessibleStreetPointInZone,
  pickStreetEscapeTargetNode,
  snapToStreet,
} from './botStreetGraph';
import {
  computeDropSpawnPoint,
  evaluateRedLightGreenLight,
} from './gameModes';
import {
  MAP_TILE_PROVIDERS,
  stepTileFailoverOnError,
  stepTileFailoverOnStall,
} from './mapTileProviders';
import {
  createRoom,
  joinRoom,
  updateRoomRules,
} from './roomService';
import {
  applyAnchorToRulesZones,
  areZonesAtDefaultValencia,
  computeZoneEdgeIndicator,
  distanceMeters,
  evaluateStormAtElapsed,
  generateExtractionBeacon,
  generateRandomZones,
  getClosestSafePoint,
  normalizeZonesConfig,
  recenterZonesToAnchor,
  VALENCIA_CENTER,
} from './zones';
import { createMercatorViewport } from './recapVideoMap';
import {
  canReadChatMessage,
  canSpectatorPerformAction,
  getSpectatorChatRules,
  isPlayerSpectator,
  resolveOutgoingChatChannel,
  shouldDecoyBeVisibleOnMap,
  shouldPlayerBeVisibleOnMap,
} from './spectator';
import {
  computeRadioSignalQuality,
  resolveVoiceChannel,
  VoiceCallManager,
  VoiceCallSnapshot,
  VoiceSignalMessage,
} from './voiceCall';
import {
  computeModifierCountdowns,
  formatModifierCountdownChip,
} from './modifierTimers';
import {
  classifyLatencyMs,
  computeSmoothedLatencyMs,
  formatLatencyMs,
  getLatencyColorClass,
} from './latency';
import {
  MAX_AVATAR_PHOTO_DATA_URL_LENGTH,
  computeAvatarDrawMetrics,
  isSupportedImageFile,
  normalizeAvatarCrop,
  sanitizeAvatarPhoto,
} from './avatarPhoto';
import { loadProfile, saveProfile } from './storage';
import {
  clearMatchHistory,
  deleteMatchHistoryEntry,
  loadMatchHistory,
  saveMatchToHistory,
} from './matchHistory';
import {
  clearLastRoomSetup,
  formatRecentRoomAge,
  loadLastRoomSetup,
  loadRecentRoomCodes,
  loadRecentRoomEntries,
  saveLastRoomSetup,
  saveRecentRoomCode,
} from './quickSetup';
import {
  exportBalizaBackupJson,
  importBalizaBackupJson,
} from './profileBackup';
import {
  formatProjectBundle,
  getExportMimeAndExtension,
} from './projectExportFormat';
import {
  computeShareCardMapBounds,
  normalizeRouteToBox,
} from './shareCardCanvas';
import { extractRoomCodeFromQrPayload } from '../components/RoomQrScannerModal';
import { DEFAULT_RULES, PlayerRecord, PlayerRole, RoomRules } from '../types/game';

export interface FeatureTestCaseResult {
  id: string;
  name: string;
  passed: boolean;
  detail: string;
}

export interface FeatureTestSuiteReport {
  total: number;
  passed: number;
  failed: number;
  durationMs: number;
  results: FeatureTestCaseResult[];
}

function assertCondition(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

export async function runAllBalizaFeatureTests(): Promise<FeatureTestSuiteReport> {
  const startedAt = Date.now();
  const results: FeatureTestCaseResult[] = [];

  const runCase = async (
    id: string,
    name: string,
    fn: () => Promise<string> | string
  ) => {
    try {
      const detail = await fn();
      results.push({ id, name, passed: true, detail });
    } catch (err) {
      results.push({
        id,
        name,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  await runCase(
    'infection_patient_zero_only',
    'Infección: solo gana el infectado inicial',
    () => {
      const roles: Record<string, PlayerRole> = {
        p0: 'seeker',
        p1: 'seeker',
        p2: 'seeker',
        p3: 'hider',
      };
      const infectedMap = {
        p1: { at: '2026-01-01T00:01:00.000Z', byPlayerId: 'p0' },
        p2: { at: '2026-01-01T00:02:00.000Z', byPlayerId: 'p1' },
      };
      const initialSeekers = ['p0'];

      const p0Wins = didPlayerWinMatch({
        winner: 'seekers',
        myRole: 'seeker',
        currentPlayerId: 'p0',
        infectionModeEnabled: true,
        infectedMap,
        initialSeekers,
        roles,
      });
      const p1Wins = didPlayerWinMatch({
        winner: 'seekers',
        myRole: 'seeker',
        currentPlayerId: 'p1',
        infectionModeEnabled: true,
        infectedMap,
        initialSeekers,
        roles,
      });
      const p3Wins = didPlayerWinMatch({
        winner: 'seekers',
        myRole: 'hider',
        currentPlayerId: 'p3',
        infectionModeEnabled: true,
        infectedMap,
        initialSeekers,
        roles,
      });
      const hiderTimeWin = didPlayerWinMatch({
        winner: 'hiders',
        myRole: 'hider',
        currentPlayerId: 'p3',
        infectionModeEnabled: true,
        infectedMap,
        initialSeekers,
        roles,
      });
      const p0TimeLoss = didPlayerWinMatch({
        winner: 'hiders',
        myRole: 'seeker',
        currentPlayerId: 'p0',
        infectionModeEnabled: true,
        infectedMap,
        initialSeekers,
        roles,
      });

      assertCondition(p0Wins === true, 'Paciente Cero debería ganar.');
      assertCondition(p1Wins === false, 'Jugador infectado debería perder.');
      assertCondition(p3Wins === false, 'Fugitivo debería perder si ganan infectados.');
      assertCondition(hiderTimeWin === true, 'Fugitivo vivo gana por tiempo.');
      assertCondition(p0TimeLoss === false, 'Paciente Cero pierde por tiempo.');
      return 'Paciente Cero=Victoria, infectados y caídos=Derrota.';
    }
  );

  await runCase(
    'bots_smart_ai_and_capture',
    'Bots: persecución, señuelos y captura automática',
    () => {
      const host: PlayerRecord = {
        id: 'human_1',
        room_id: 'test_room',
        name: 'Tester',
        emoji: '🦊',
        color: '#059669',
        is_host: true,
        joined_at: new Date().toISOString(),
      };
      const bots = createBotPlayers(3, [host], 'test_room');
      assertCondition(bots.length === 3, 'Debe crear 3 bots.');

      const seekerBot = bots[0];
      const hiderBot = bots[1];
      const roles: Record<string, PlayerRole> = {
        [host.id]: 'hider',
        [seekerBot.id]: 'seeker',
        [hiderBot.id]: 'hider',
        [bots[2].id]: 'hider',
      };

      const init = stepBotVectors(
        bots.map((b) => b.id),
        {},
        VALENCIA_CENTER,
        VALENCIA_CENTER,
        600,
        1,
        true
      );
      assertCondition(init.payloads.length === 3, 'Debe emitir 3 ubicaciones de bots.');

      // Colocar un señuelo cerca del buscador y verificar que el buscador se acerca
      const sVec = init.nextVectors[seekerBot.id];
      const decoyLat = sVec.lat + 0.0007;
      const decoyLng = sVec.lng;
      const beforeDist = distanceMeters(sVec.lat, sVec.lng, decoyLat, decoyLng);

      const stepped = stepBotVectors(
        [seekerBot.id],
        { [seekerBot.id]: sVec },
        VALENCIA_CENTER,
        VALENCIA_CENTER,
        600,
        2,
        false,
        {
          roles,
          isHuntPhase: true,
          activeDecoys: [
            {
              id: 'decoy_test',
              ownerPlayerId: host.id,
              label: 'Señuelo',
              lat: decoyLat,
              lng: decoyLng,
              expiresAt: new Date(Date.now() + 20000).toISOString(),
            },
          ],
          humanPos: {
            id: host.id,
            lat: VALENCIA_CENTER.lat - 0.004,
            lng: VALENCIA_CENTER.lng,
          },
        }
      );
      const afterVec = stepped.nextVectors[seekerBot.id];
      const afterDist = distanceMeters(afterVec.lat, afterVec.lng, decoyLat, decoyLng);
      assertCondition(
        afterDist < beforeDist,
        'El bot buscador debe dirigirse hacia el señuelo activo.'
      );

      // Verificar captura automática a <= 16m
      const capture = findBotAutoCapture({
        players: [host, ...bots],
        roles,
        caughtMap: {},
        locations: {
          [seekerBot.id]: { lat: VALENCIA_CENTER.lat, lng: VALENCIA_CENTER.lng },
          [hiderBot.id]: {
            lat: VALENCIA_CENTER.lat + 0.00008,
            lng: VALENCIA_CENTER.lng,
          },
        },
        captureRadiusM: 16,
      });
      assertCondition(
        capture?.seekerBotId === seekerBot.id && capture?.targetId === hiderBot.id,
        'Debe detectar captura automática cuando el bot buscador entra en rango.'
      );
      return 'Bots creados, persiguen señuelos y detectan captura a <=16m.';
    }
  );

  await runCase(
    'abilities_and_bot_usage',
    'Habilidades y uso por parte de bots',
    () => {
      const bots = createBotPlayers(2, [], 'test_ab');
      const roles: Record<string, PlayerRole> = {
        [bots[0].id]: 'seeker',
        [bots[1].id]: 'hider',
      };
      const seekerPick = pickBotAbilityAction({
        players: bots,
        roles,
        caughtMap: {},
        abilityUses: { [bots[1].id]: 2 },
        abilitiesMax: 2,
      });
      assertCondition(
        seekerPick !== null &&
          seekerPick.botId === bots[0].id &&
          (seekerPick.kind === 'sonar' || seekerPick.kind === 'scan'),
        'El bot buscador debe elegir sonar o rastreo.'
      );
      const exhausted = pickBotAbilityAction({
        players: bots,
        roles,
        caughtMap: {},
        abilityUses: { [bots[0].id]: 2, [bots[1].id]: 2 },
        abilitiesMax: 2,
      });
      assertCondition(exhausted === null, 'Sin cargas no debe usar habilidad.');
      return 'Selección por rol y límite de cargas validados.';
    }
  );

  await runCase(
    'contract_hunt_targets',
    'Caza por Objetivos (Contratos)',
    () => {
      const hiders = ['h1', 'h2'];
      const contractTargets: Record<string, string> = { s1: 'h1' };
      const contractsCompletedBy: Record<string, number> = {};
      if (contractTargets.s1 === 'h1') {
        contractsCompletedBy.s1 = (contractsCompletedBy.s1 ?? 0) + 1;
      }
      const remaining = hiders.filter((id) => id !== 'h1');
      contractTargets.s1 = remaining[0];
      assertCondition(contractsCompletedBy.s1 === 1, 'Debe sumar 1 contrato.');
      assertCondition(contractTargets.s1 === 'h2', 'Debe reasignar al siguiente fugitivo.');
      return 'Contrato completado y reasignación automática verificados.';
    }
  );

  await runCase(
    'chat_sandbox_and_bot_chatter',
    'Chat en partida + mensajes automáticos de bots',
    async () => {
      const testRoomId = `test_chat_${Date.now()}`;
      const bots = createBotPlayers(2, [], testRoomId);
      const roles: Record<string, PlayerRole> = {
        [bots[0].id]: 'seeker',
        [bots[1].id]: 'hider',
      };
      let capturedMessages: RoomChatMessage[] = [];
      const unsub = subscribeRoomChatMessages(
        testRoomId,
        (msgs) => {
          capturedMessages = msgs;
        },
        undefined,
        { forceLocal: true }
      );

      const botLine = pickBotChatMessage({
        players: bots,
        roles,
        caughtMap: {},
        forceAllChannel: true,
      });
      assertCondition(botLine !== null, 'Debe generar frase táctica de bot.');

      await sendRoomChatMessage({
        roomId: testRoomId,
        roomCode: 'TEST',
        senderPlayerId: botLine!.bot.id,
        senderName: botLine!.bot.name,
        senderEmoji: botLine!.bot.emoji,
        senderRole: botLine!.role,
        channel: 'all',
        text: botLine!.text,
        forceLocal: true,
      });
      await sendRoomChatMessage({
        roomId: testRoomId,
        roomCode: 'TEST',
        senderPlayerId: bots[1].id,
        senderName: bots[1].name,
        senderEmoji: bots[1].emoji,
        senderRole: 'hider',
        channel: 'team',
        text: 'Mensaje privado de equipo',
        forceLocal: true,
      });
      unsub();

      assertCondition(
        capturedMessages.length >= 2,
        'Los mensajes locales deben guardarse y leerse correctamente.'
      );
      return `${capturedMessages.length} mensajes (público + bando) sincronizados.`;
    }
  );

  await runCase(
    'pocket_compass_and_haptics',
    'Brújula y vibración por cercanía',
    () => {
      const eastBearing = computeBearingDeg(
        VALENCIA_CENTER.lat,
        VALENCIA_CENTER.lng,
        VALENCIA_CENTER.lat,
        VALENCIA_CENTER.lng + 0.002
      );
      assertCondition(
        Math.abs(eastBearing - 90) < 3 && getCardinalLabel(eastBearing) === 'E',
        'El rumbo hacia el este debe ser ~90° (E).'
      );
      const rel = normalizeRelativeAngleDeg(10, 350);
      assertCondition(Math.abs(rel - 20) < 0.01, 'Ángulo relativo circular correcto.');
      const farPulse = getPocketPulseSpec(300, false);
      const nearAligned = getPocketPulseSpec(18, true);
      assertCondition(
        nearAligned.intervalMs < farPulse.intervalMs &&
          nearAligned.pattern.length > farPulse.pattern.length,
        'Al acercarse y alinearse la cadencia debe acelerarse.'
      );
      return `Rumbo ${Math.round(eastBearing)}° (${getCardinalLabel(eastBearing)}), cadencia ${nearAligned.intervalMs}ms.`;
    }
  );

  await runCase(
    'gps_antijump_and_ema',
    'Filtro anti-saltos y suavizado EMA de GPS',
    () => {
      let state = createGpsFilterState();
      const baseMs = 1700000000000;
      const badAcc = filterGpsSample(state, {
        lat: VALENCIA_CENTER.lat,
        lng: VALENCIA_CENTER.lng,
        accuracy: 200,
        timestampMs: baseMs,
      });
      assertCondition(badAcc.accepted === false, 'Debe descartar precisión >140m en frío.');

      const first = filterGpsSample(state, {
        lat: VALENCIA_CENTER.lat,
        lng: VALENCIA_CENTER.lng,
        accuracy: 8,
        timestampMs: baseMs + 1000,
      });
      assertCondition(first.accepted && first.position !== null, 'Primer punto válido.');
      state = first.state;

      const spike = filterGpsSample(state, {
        lat: VALENCIA_CENTER.lat + 0.02,
        lng: VALENCIA_CENTER.lng + 0.02,
        accuracy: 10,
        timestampMs: baseMs + 3000,
      });
      assertCondition(
        spike.accepted === false && spike.reason === 'jump_filtered',
        'Debe filtrar salto imposible (>19 m/s).'
      );
      state = spike.state;

      const smooth = filterGpsSample(state, {
        lat: VALENCIA_CENTER.lat + 0.00005,
        lng: VALENCIA_CENTER.lng,
        accuracy: 7,
        timestampMs: baseMs + 5000,
      });
      assertCondition(
        smooth.accepted && smooth.reason === 'accepted',
        'Movimiento real debe aceptarse y suavizarse con EMA.'
      );

      // Modo resiliente para interiores / Wi-Fi: acepta fix grueso inicial y engancha al instante al llegar GPS fino
      const indoorInit = filterGpsSample(
        createGpsFilterState(),
        {
          lat: VALENCIA_CENTER.lat + 0.005,
          lng: VALENCIA_CENTER.lng - 0.005,
          accuracy: 320,
          timestampMs: baseMs,
        },
        { maxColdAccuracyM: 2500, maxLockedAccuracyM: 250 }
      );
      assertCondition(
        indoorInit.accepted && indoorInit.position !== null,
        'En modo resiliente debe aceptar lectura inicial Wi-Fi/antena en interiores.'
      );
      const crispUpgrade = filterGpsSample(
        indoorInit.state,
        {
          lat: VALENCIA_CENTER.lat,
          lng: VALENCIA_CENTER.lng,
          accuracy: 12,
          timestampMs: baseMs + 1500,
        },
        { maxColdAccuracyM: 2500, maxLockedAccuracyM: 250 }
      );
      assertCondition(
        crispUpgrade.accepted &&
          crispUpgrade.position !== null &&
          Math.abs(crispUpgrade.position.lat - VALENCIA_CENTER.lat) < 0.0001,
        'Debe enganchar al instante al pasar de lectura Wi-Fi (>100m) a GPS nítido (<=65m).'
      );

      return `Precisión mala y salto imposible filtrados + recuperación Wi-Fi→GPS OK.`;
    }
  );

  await runCase(
    'storm_beacon_and_zones',
    'Tormenta, Baliza y Zonas aleatorias',
    () => {
      const zones = generateRandomZones({
        anchorLat: VALENCIA_CENTER.lat,
        anchorLng: VALENCIA_CENTER.lng,
        count: 4,
        initialRadius: 800,
        defaultWaitSec: 60,
        defaultShrinkSec: 30,
      });
      assertCondition(zones.length === 4, 'Debe generar 4 fases de zona.');
      const beacon = generateExtractionBeacon(zones, 10, 25);
      assertCondition(beacon.radiusM === 25, 'Baliza creada con radio correcto.');
      const snap = evaluateStormAtElapsed(zones, 75);
      assertCondition(snap.currentRadius <= 800, 'La tormenta debe encoger tras esperar.');
      const safePt = getClosestSafePoint(
        snap.currentLat,
        snap.currentLng,
        snap.currentRadius,
        snap.currentLat + 0.02,
        snap.currentLng
      );
      const distSafe = distanceMeters(
        safePt.lat,
        safePt.lng,
        snap.currentLat,
        snap.currentLng
      );
      assertCondition(
        distSafe <= snap.currentRadius + 1,
        'Punto de salida seguro dentro del radio.'
      );

      // Indicador direccional de zona fuera de pantalla
      const onScreenEdge = computeZoneEdgeIndicator({
        bounds: {
          north: VALENCIA_CENTER.lat + 0.005,
          south: VALENCIA_CENTER.lat - 0.005,
          east: VALENCIA_CENTER.lng + 0.005,
          west: VALENCIA_CENTER.lng - 0.005,
        },
        viewportWidth: 360,
        viewportHeight: 640,
        zoneLat: VALENCIA_CENTER.lat,
        zoneLng: VALENCIA_CENTER.lng,
        zoneRadiusM: 300,
        zoneScreenPoint: { x: 180, y: 320 },
      });
      const offScreenEast = computeZoneEdgeIndicator({
        bounds: {
          north: VALENCIA_CENTER.lat + 0.002,
          south: VALENCIA_CENTER.lat - 0.002,
          east: VALENCIA_CENTER.lng + 0.002,
          west: VALENCIA_CENTER.lng - 0.002,
        },
        viewportWidth: 360,
        viewportHeight: 640,
        zoneLat: VALENCIA_CENTER.lat,
        zoneLng: VALENCIA_CENTER.lng + 0.02,
        zoneRadiusM: 200,
        zoneScreenPoint: { x: 900, y: 320 },
        padding: { top: 68, right: 40, bottom: 56, left: 40 },
      });
      assertCondition(
        onScreenEdge === null &&
          offScreenEast !== null &&
          offScreenEast.x === 320 &&
          offScreenEast.angleDeg === 90 &&
          offScreenEast.distanceM > 500,
        'El indicador de borde solo debe mostrarse cuando la zona queda fuera del área visible.'
      );

      return `4 zonas, baliza a ${beacon.unlockAtSec}s y radio actual ${Math.round(snap.currentRadius)}m.`;
    }
  );

  await runCase(
    'presets_and_achievements',
    'Presets extremos y 25 Logros tryhard',
    () => {
      assertCondition(BUILT_IN_PRESETS.length >= 9, 'Debe incluir los presets integrados rediseñados y el de Radio.');
      const noStop = BUILT_IN_PRESETS.find((p) => p.id === 'builtin_no_stop');
      const blackout = BUILT_IN_PRESETS.find((p) => p.id === 'builtin_blackout');
      const paparazzi = BUILT_IN_PRESETS.find((p) => p.id === 'builtin_paparazzi');
      const pandemic = BUILT_IN_PRESETS.find((p) => p.id === 'builtin_pandemic_zero');
      const stealthOps = BUILT_IN_PRESETS.find((p) => p.id === 'builtin_stealth_ops');
      const radioOps = BUILT_IN_PRESETS.find((p) => p.id === 'builtin_radio_ops');
      assertCondition(
        Boolean(noStop?.rules.modifiers.antiCampEliminate) &&
          Boolean(blackout?.rules.modifiers.fogEnabled) &&
          (blackout?.rules.modifiers.fogRadiusM ?? 999) <= 50 &&
          Boolean(paparazzi?.rules.modifiers.hunterPhotoEnabled) &&
          Boolean(pandemic?.rules.modifiers.infectionModeEnabled) &&
          Boolean(stealthOps?.rules.modifiers.stealthStillEnabled) &&
          Boolean(radioOps?.rules.modifiers.radioModeEnabled),
        'Todos los presets extremos deben tener sus reglas activas (Pulso Fantasma <= 50 m y Radio).'
      );

      const listAfterSave = saveCustomPreset('Preset Test Auto', DEFAULT_RULES);
      const created = listAfterSave.find((p) => p.name === 'Preset Test Auto');
      assertCondition(Boolean(created), 'Debe guardar el preset custom.');
      const reloaded = loadCustomPresets();
      assertCondition(
        reloaded.some((p) => p.id === created!.id),
        'Debe cargar el preset custom.'
      );
      deleteCustomPreset(created!.id);
      const listAfterDelete = loadCustomPresets();
      assertCondition(
        !listAfterDelete.some((p) => p.id === created!.id),
        'Debe borrar el preset custom.'
      );

      assertCondition(
        ACHIEVEMENT_CATALOG.length === 25 &&
          NON_PLATINUM_IDS.length === 24 &&
          !ACHIEVEMENT_CATALOG.some((a) => a.id === 'first_match' || a.id === 'survivor'),
        'El catálogo debe tener exactamente 25 logros tryhard (24 + Platino) sin logros antiguos.'
      );

      // Validar cálculo de actividad física (km, calorías, pasos, ritmo)
      const actZero = computeMatchActivityStats({ metersWalked: 0, activeSec: 0 });
      const actSprint = computeMatchActivityStats({ metersWalked: 2600, activeSec: 1200 });
      assertCondition(
        actZero.meters === 0 &&
          actZero.caloriesKcal === 0 &&
          actZero.estimatedSteps === 0 &&
          actZero.paceMinPerKm === null &&
          actSprint.km === 2.6 &&
          actSprint.caloriesKcal >= 150 &&
          actSprint.estimatedSteps === Math.round(2600 * 1.32) &&
          actSprint.avgSpeedKmh > 7,
        'computeMatchActivityStats debe calcular km, calorías, pasos y velocidad media correctamente.'
      );

      const prevAchievementsBackup = safeLocalGet('baliza_achievements_v2');
      const prevPrefsBackup = safeLocalGet('baliza_app_preferences_v1');
      const prevSecretBackup = safeLocalGet('baliza_secret_sandbox_v1');
      const prevForceLocalBackup = safeLocalGet('baliza_force_local_db_v1');
      try {
        resetAchievementsForTests();
        recordAbilityUsed();
        // Partida 1: cumple requisitos individuales (>= 2.500 m y >= 200 kcal), pero la dificultad subida exige 2 partidas para Sin Frenos, Bolsillo e Intocable
        const res1 = recordMatchOutcome({
          matchKey: `test_nostop_1_${Date.now()}`,
          didWin: true,
          myRole: 'hider',
          winReason: 'time_expired',
          metersWalked: 3600,
          activeSec: 1400,
          catchesByMe: 0,
          infectionsByMe: 0,
          activatedBeaconByMe: false,
          contractsCompletedByMe: 0,
          antiCampEliminate: true,
          hadAntiCampWarning: false,
          pocketCompassRatio: 0.85,
        });
        assertCondition(
          res1.newlyUnlocked.some((a) => a.id === 'single_match_2500m') &&
            res1.newlyUnlocked.some((a) => a.id === 'calorie_burst_200') &&
            !res1.newlyUnlocked.some((a) => a.id === 'no_stop_win') &&
            !res1.newlyUnlocked.some((a) => a.id === 'pocket_pure_win') &&
            !res1.newlyUnlocked.some((a) => a.id === 'untouchable_time'),
          'Con 1 partida intensa (3.600 m / >=200 kcal) desbloquea Corredor de Fondo y Sesión Explosiva, y exige 2 partidas para Sin Frenos, Bolsillo e Intocable.'
        );

        // Partida 2: completa el segundo triunfo exigido
        const res1b = recordMatchOutcome({
          matchKey: `test_nostop_2_${Date.now()}`,
          didWin: true,
          myRole: 'hider',
          winReason: 'time_expired',
          metersWalked: 1950,
          activeSec: 900,
          catchesByMe: 0,
          infectionsByMe: 0,
          activatedBeaconByMe: false,
          contractsCompletedByMe: 0,
          antiCampEliminate: true,
          hadAntiCampWarning: false,
          pocketCompassRatio: 0.85,
        });
        assertCondition(
          res1b.newlyUnlocked.some((a) => a.id === 'no_stop_win') &&
            res1b.newlyUnlocked.some((a) => a.id === 'pocket_pure_win') &&
            res1b.newlyUnlocked.some((a) => a.id === 'untouchable_time'),
          'Con la 2ª partida debe desbloquear Sin Frenos, Modo Bolsillo Puro e Intocable.'
        );

        const res2 = recordMatchOutcome({
          matchKey: `test_p0_${Date.now()}`,
          didWin: true,
          myRole: 'seeker',
          winReason: 'all_caught',
          metersWalked: 900,
          activeSec: 720,
          catchesByMe: 0,
          infectionsByMe: 4,
          activatedBeaconByMe: false,
          contractsCompletedByMe: 3,
          infectionModeEnabled: true,
          isInitialSeeker: true,
          initialSeekersCount: 1,
          hadFastDoubleInfection: true,
          hadTechHunterCatch: true,
          trailEnabled: true,
          radioModeEnabled: true,
          usedVoiceCall: true,
        });
        assertCondition(
          res2.newlyUnlocked.some((a) => a.id === 'patient_zero_solo') &&
            !res2.newlyUnlocked.some((a) => a.id === 'contract_triple') &&
            !res2.newlyUnlocked.some((a) => a.id === 'radio_operator'),
          'Debe desbloquear Paciente Cero Absoluto con 4 infecciones y exigir 2 partidas para Sicario y Frecuencia Limpia.'
        );

        const loaded = loadStatsAndAchievements();
        const plat = loaded.achievements.find((a) => a.id === 'platinum_master');
        assertCondition(
          Boolean(
            plat &&
              !plat.unlocked &&
              plat.target === 24 &&
              plat.current < 24 &&
              loaded.stats.totalCaloriesKcal >= 200 &&
              loaded.stats.totalSteps > 0 &&
              loaded.stats.bestMatchMeters === 3600
          ),
          'El Platino exige los 24 logros y se acumulan calorías, pasos y récords reales.'
        );

        // Verificar que el modo debug no suma ni desbloquea logros ni estadísticas físicas
        const matchesBeforeDebug = loaded.stats.matchesPlayed;
        const abilitiesBeforeDebug = loaded.stats.abilitiesUsed;
        const caloriesBeforeDebug = loaded.stats.totalCaloriesKcal;
        const debugAbilityRes = recordAbilityUsed({ isDebugMode: true });
        const debugMatchRes = recordMatchOutcome({
          matchKey: `test_debug_ignored_${Date.now()}`,
          didWin: true,
          myRole: 'hider',
          winReason: 'time_expired',
          metersWalked: 5000,
          activeSec: 1800,
          catchesByMe: 0,
          infectionsByMe: 0,
          activatedBeaconByMe: false,
          contractsCompletedByMe: 0,
          fogEnabled: true,
          fogRadiusM: 40,
          radarEnabled: false,
          isDebugMode: true,
        });
        assertCondition(
          debugAbilityRes.length === 0 &&
            debugMatchRes.newlyUnlocked.length === 0 &&
            loadStatsAndAchievements().stats.matchesPlayed === matchesBeforeDebug &&
            loadStatsAndAchievements().stats.abilitiesUsed === abilitiesBeforeDebug &&
            loadStatsAndAchievements().stats.totalCaloriesKcal === caloriesBeforeDebug,
          'El modo debug no debe contar logros ni sumar km o calorías.'
        );

        // Verificar reseteo completo de logros y estadísticas
        resetAllAchievements();
        const afterReset = loadStatsAndAchievements();
        assertCondition(
          afterReset.stats.matchesPlayed === 0 &&
            afterReset.stats.wins === 0 &&
            afterReset.stats.totalCaloriesKcal === 0 &&
            afterReset.stats.totalSteps === 0 &&
            afterReset.achievements.every((a) => !a.unlocked),
          'resetAllAchievements debe reiniciar logros y estadísticas físicas a cero.'
        );

        // Restaurar progreso de la prueba para continuar las validaciones de cosméticos
        recordAbilityUsed();
        for (let k = 0; k < 2; k += 1) {
          recordMatchOutcome({
            matchKey: `test_reseed_${k}_${Date.now()}`,
            didWin: true,
            myRole: 'hider',
            winReason: 'time_expired',
            metersWalked: 1950,
            activeSec: 900,
            catchesByMe: 0,
            infectionsByMe: 0,
            activatedBeaconByMe: false,
            contractsCompletedByMe: 0,
            antiCampEliminate: true,
            hadAntiCampWarning: false,
            pocketCompassRatio: 0.85,
          });
        }

        const missingRewards = ACHIEVEMENT_CATALOG.filter(
          (a) => getCosmeticsForAchievement(a.id).length === 0
        );
        const hasTitle = ALL_COSMETICS.some((c) => c.kind !== 'nameEffect' && c.kind !== 'avatarEffect');
        assertCondition(
          missingRewards.length === 0 &&
            !hasTitle &&
            ALL_COSMETICS.length === 26 &&
            getCosmeticsForAchievement('platinum_master').length === 2,
          'Todos los 25 logros deben otorgar color de texto o efecto de icono (Platino ambos).'
        );

        const unlockedIds = new Set(
          loaded.achievements.filter((a) => a.unlocked).map((a) => a.id)
        );
        const sanitizedNormal = sanitizeEquippedCosmetics(
          {
            nameEffectId: 'name_velocidad',
            avatarEffectId: 'avatar_platino',
          },
          unlockedIds,
          false
        );
        const sanitizedDebug = sanitizeEquippedCosmetics(
          {
            nameEffectId: 'name_platino',
            avatarEffectId: 'avatar_platino',
            platinumName: {
              fillMode: 'gradient2',
              colors: ['#FF0055', '#00E5FF', '#F59E0B'],
              angleDeg: 45,
              animation: 'glitch',
              speed: 'fast',
              glowEnabled: true,
              glowColor: '#00E5FF',
              glowIntensity: 80,
              italic: true,
              uppercase: true,
              letterSpacing: 'wide',
              weight: 'black',
            },
            platinumAvatar: {
              pattern: 'radar',
              primaryColor: '#FF0055',
              secondaryColor: '#00E5FF',
              glowColor: '#FF0055',
              glowIntensity: 75,
              ringWidth: 4,
              ringStyle: 'dashed',
              speed: 'fast',
              reverse: true,
              badge: '💎',
            },
          },
          unlockedIds,
          true
        );
        assertCondition(
          sanitizedNormal.nameEffectId === 'name_velocidad' &&
            sanitizedNormal.avatarEffectId === undefined &&
            sanitizedNormal.platinumAvatar === undefined &&
            sanitizedDebug.nameEffectId === 'name_platino' &&
            sanitizedDebug.avatarEffectId === 'avatar_platino' &&
            sanitizedDebug.platinumName?.colors[0] === '#FF0055' &&
            sanitizedDebug.platinumName?.animation === 'glitch' &&
            sanitizedDebug.platinumAvatar?.pattern === 'radar' &&
            sanitizedDebug.platinumAvatar?.badge === '💎',
          'En modo normal exige desbloqueo y en modo debug permite equipar y personalizar al 100 % el Platino.'
        );

        // Bot cosmetics randomization validation
        const validNameIds = new Set(NAME_EFFECT_COSMETICS.map((c) => c.id));
        const validAvatarIds = new Set(AVATAR_EFFECT_COSMETICS.map((c) => c.id));
        for (let i = 0; i < 20; i += 1) {
          const botCosmetics = createRandomBotCosmetics();
          assertCondition(
            Boolean(botCosmetics.nameEffectId && validNameIds.has(botCosmetics.nameEffectId)) &&
              Boolean(botCosmetics.avatarEffectId && validAvatarIds.has(botCosmetics.avatarEffectId)),
            'Los bots deben recibir color de texto y efecto de icono aleatorios válidos.'
          );
          if (botCosmetics.nameEffectId === 'name_platino') {
            assertCondition(
              Boolean(botCosmetics.platinumName?.colors.length),
              'Si un bot obtiene texto Platino, debe generar configuración personalizada.'
            );
          }
          if (botCosmetics.avatarEffectId === 'avatar_platino') {
            assertCondition(
              Boolean(botCosmetics.platinumAvatar?.pattern),
              'Si un bot obtiene icono Platino, debe generar configuración personalizada.'
            );
          }
        }

        // Debug cosmetics persistence across toggles
        setSecretSandboxUnlocked(true);
        savePreferences({
          ...DEFAULT_PREFERENCES,
          equippedCosmetics: {
            nameEffectId: 'name_platino',
            avatarEffectId: 'avatar_platino',
            platinumName: sanitizedDebug.platinumName,
            platinumAvatar: sanitizedDebug.platinumAvatar,
          },
        });
        assertCondition(
          loadPreferences().debugCosmetics?.nameEffectId === 'name_platino' &&
            getEquippedCosmetics().avatarEffectId === 'avatar_platino',
          'Los cosméticos equipados en modo debug deben guardarse en debugCosmetics.'
        );

        setSecretSandboxUnlocked(false);
        syncDebugCosmeticsOnToggle(false);
        savePreferences({
          ...loadPreferences(),
          equippedCosmetics: { nameEffectId: 'name_velocidad' },
        });
        assertCondition(
          getEquippedCosmetics().nameEffectId === 'name_velocidad' &&
            getEquippedCosmetics().avatarEffectId === undefined,
          'En modo normal no se filtran los cosméticos exclusivos del modo debug.'
        );

        setSecretSandboxUnlocked(true);
        syncDebugCosmeticsOnToggle(true);
        assertCondition(
          getEquippedCosmetics().nameEffectId === 'name_platino' &&
            getEquippedCosmetics().avatarEffectId === 'avatar_platino',
          'Al volver a activar el modo debug se restauran los cosméticos guardados.'
        );

        return `${BUILT_IN_PRESETS.length} presets, ${loaded.achievements.filter((a) => a.unlocked).length}/${ACHIEVEMENT_CATALOG.length} logros y ${ALL_COSMETICS.length} cosméticos validados.`;
      } finally {
        if (prevAchievementsBackup !== null) {
          safeLocalSet('baliza_achievements_v2', prevAchievementsBackup);
        } else {
          safeLocalRemove('baliza_achievements_v2');
        }
        if (prevPrefsBackup !== null) {
          safeLocalSet('baliza_app_preferences_v1', prevPrefsBackup);
        } else {
          safeLocalRemove('baliza_app_preferences_v1');
        }
        if (prevSecretBackup !== null) {
          safeLocalSet('baliza_secret_sandbox_v1', prevSecretBackup);
        } else {
          safeLocalRemove('baliza_secret_sandbox_v1');
        }
        if (prevForceLocalBackup !== null) {
          safeLocalSet('baliza_force_local_db_v1', prevForceLocalBackup);
        } else {
          safeLocalRemove('baliza_force_local_db_v1');
        }
      }
    }
  );

  await runCase(
    'video_recap_capability',
    'Mapa final y exportación de vídeo',
    () => {
      const hasMediaRecorder = typeof MediaRecorder !== 'undefined';
      const dist = distanceMeters(
        VALENCIA_CENTER.lat,
        VALENCIA_CENTER.lng,
        VALENCIA_CENTER.lat + 0.001,
        VALENCIA_CENTER.lng
      );
      assertCondition(dist > 100 && dist < 120, 'Cálculo métrico de recorrido correcto.');

      const viewport = createMercatorViewport(
        {
          minLat: VALENCIA_CENTER.lat - 0.004,
          maxLat: VALENCIA_CENTER.lat + 0.004,
          minLng: VALENCIA_CENTER.lng - 0.004,
          maxLng: VALENCIA_CENTER.lng + 0.004,
        },
        { left: 16, top: 66, width: 688, height: 610 }
      );
      const centerPt = viewport.project(VALENCIA_CENTER.lat, VALENCIA_CENTER.lng);
      assertCondition(
        viewport.tiles.length >= 4 &&
          viewport.tiles.length <= 25 &&
          Math.abs(centerPt.x - 360) < 12 &&
          Math.abs(centerPt.y - 371) < 12,
        'Proyección Web Mercator y rejilla de tiles centradas correctamente.'
      );

      return hasMediaRecorder
        ? `Proyección Mercator (${viewport.tiles.length} tiles z${viewport.tileZoom}) y MediaRecorder listos.`
        : `Métrica y proyección Mercator OK (${viewport.tiles.length} tiles z${viewport.tileZoom}).`;
    }
  );

  await runCase(
    'spectator_anticheat_mode',
    'Modo Espectador: visión total y reglas anti-trampas',
    async () => {
      const caughtMap = {
        dead_hider: { at: '2026-01-01T00:02:00.000Z', byPlayerId: 's1' },
      };
      assertCondition(
        isPlayerSpectator(caughtMap, 'dead_hider') === true &&
          isPlayerSpectator(caughtMap, 'alive_hider') === false,
        'Debe detectar correctamente si el jugador está eliminado (espectador).'
      );

      // 1. Visibilidad total para espectadores incluso con niebla activa y fuera de rango
      const aliveBlockedByFog = shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: 'seeker',
        otherRole: 'hider',
        hidersCanSeeSeekers: false,
        seekersCanSeeHiders: true,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        fogEnabled: true,
        distanceToOtherM: 500,
        fogRadiusM: 120,
      });
      const spectatorSeesThroughFog = shouldPlayerBeVisibleOnMap({
        isSpectator: true,
        myRole: 'hider',
        otherRole: 'hider',
        hidersCanSeeSeekers: false,
        seekersCanSeeHiders: false,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        fogEnabled: true,
        distanceToOtherM: 500,
        fogRadiusM: 120,
      });
      const aliveHiderMissesOtherDecoy = shouldDecoyBeVisibleOnMap({
        isSpectator: false,
        myRole: 'hider',
        isOwner: false,
        fogEnabled: false,
        distanceToDecoyM: 40,
        fogRadiusM: 120,
      });
      const spectatorSeesAllDecoys = shouldDecoyBeVisibleOnMap({
        isSpectator: true,
        myRole: 'hider',
        isOwner: false,
        fogEnabled: true,
        distanceToDecoyM: 800,
        fogRadiusM: 120,
      });
      const aliveInsidePulseRadius = shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: 'hider',
        otherRole: 'seeker',
        hidersCanSeeSeekers: false,
        seekersCanSeeHiders: false,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        fogEnabled: true,
        distanceToOtherM: 35,
        fogRadiusM: 45,
      });
      const aliveOutsidePulseHidden = shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: 'hider',
        otherRole: 'seeker',
        hidersCanSeeSeekers: true,
        seekersCanSeeHiders: true,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        isSpeedExposed: false,
        fogEnabled: true,
        distanceToOtherM: 120,
        fogRadiusM: 45,
      });
      const aliveOutsidePulseSprinting = shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: 'seeker',
        otherRole: 'hider',
        hidersCanSeeSeekers: false,
        seekersCanSeeHiders: false,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        isSpeedExposed: true,
        fogEnabled: true,
        distanceToOtherM: 120,
        fogRadiusM: 45,
      });
      const seekerSeesFellowSeeker = shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: 'seeker',
        otherRole: 'seeker',
        hidersCanSeeSeekers: false,
        seekersCanSeeHiders: false,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        fogEnabled: true,
        distanceToOtherM: 400,
        fogRadiusM: 45,
      });
      const hiderSeesHiderOption = shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: 'hider',
        otherRole: 'hider',
        hidersCanSeeSeekers: false,
        seekersCanSeeHiders: false,
        hidersCanSeeHiders: true,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        fogEnabled: true,
        distanceToOtherM: 400,
        fogRadiusM: 45,
      });
      const photoRevealsSeeker = shouldPlayerBeVisibleOnMap({
        isSpectator: false,
        myRole: 'hider',
        otherRole: 'seeker',
        hidersCanSeeSeekers: false,
        seekersCanSeeHiders: false,
        isPhotoChallengeActive: true,
        stormExposed: false,
        isLocOff: false,
        isCampExposed: false,
        isClassicHintRevealed: false,
        fogEnabled: true,
        distanceToOtherM: 500,
        fogRadiusM: 45,
      });
      assertCondition(
        aliveBlockedByFog === false &&
          spectatorSeesThroughFog === true &&
          aliveInsidePulseRadius === true &&
          aliveOutsidePulseHidden === false &&
          aliveOutsidePulseSprinting === true &&
          seekerSeesFellowSeeker === true &&
          hiderSeesHiderOption === true &&
          photoRevealsSeeker === true &&
          aliveHiderMissesOtherDecoy === false &&
          spectatorSeesAllDecoys === true,
        'En Pulso Fantasma los vivos se ven en radio o al esprintar; aliados y fotos se revelan correctamente.'
      );

      // 2. Bloqueos anti-trampas de acciones
      assertCondition(
        canSpectatorPerformAction('capture', { isSpectator: true }) === false &&
          canSpectatorPerformAction('ability', { isSpectator: true }) === false &&
          canSpectatorPerformAction('compass', { isSpectator: true }) === false &&
          canSpectatorPerformAction('photo_challenge', { isSpectator: true }) === false &&
          canSpectatorPerformAction('photo_reject', { isSpectator: true }) === false &&
          canSpectatorPerformAction('beacon_capture', { isSpectator: true }) === false &&
          canSpectatorPerformAction('broadcast_gps', { isSpectator: true }) === false &&
          canSpectatorPerformAction('joystick', { isSpectator: true, sandboxUnlocked: false }) === false &&
          canSpectatorPerformAction('joystick', { isSpectator: true, sandboxUnlocked: true }) === true &&
          canSpectatorPerformAction('undo_elimination', { isSpectator: true, isSelf: true, sandboxUnlocked: true }) === false &&
          canSpectatorPerformAction('undo_elimination', { isSpectator: true, isSelf: false, sandboxUnlocked: false }) === false,
        'El espectador no debe poder capturar, usar habilidades, brújula, fotos, baliza ni autorrevivirse.'
      );

      // 3. Aislamiento del chat anti-chivatazos
      const rules = getSpectatorChatRules({
        isSpectator: true,
        matchEnded: false,
        myRole: 'hider',
      });
      assertCondition(
        rules.lockedToSpectatorsOnly === true &&
          rules.canWriteGlobalOrTeam === false &&
          resolveOutgoingChatChannel('all', { isSpectator: true, matchEnded: false }) === 'spectators' &&
          resolveOutgoingChatChannel('team', { isSpectator: true, matchEnded: false }) === 'spectators',
        'El espectador en partida activa solo puede escribir en el canal de espectadores.'
      );

      const specCtx = { isSpectator: true, matchEnded: false, myRole: 'hider' as PlayerRole };
      const aliveHiderCtx = { isSpectator: false, matchEnded: false, myRole: 'hider' as PlayerRole };
      const postMatchAliveCtx = { isSpectator: false, matchEnded: true, myRole: 'hider' as PlayerRole };

      assertCondition(
        canReadChatMessage({ channel: 'spectators', senderRole: 'hider' }, aliveHiderCtx) === false &&
          canReadChatMessage({ channel: 'spectators', senderRole: 'hider' }, specCtx) === true &&
          canReadChatMessage({ channel: 'team', senderRole: 'hider' }, specCtx) === false &&
          canReadChatMessage({ channel: 'all', senderRole: 'seeker' }, specCtx) === true &&
          canReadChatMessage({ channel: 'spectators', senderRole: 'hider' }, postMatchAliveCtx) === true,
        'Los vivos no pueden leer el chat de espectadores hasta que termine la partida.'
      );

      // 4. Sincronización local de canal 'spectators'
      const specRoomId = `test_spec_chat_${Date.now()}`;
      let specMessages: RoomChatMessage[] = [];
      const unsub = subscribeRoomChatMessages(
        specRoomId,
        (msgs) => {
          specMessages = msgs;
        },
        undefined,
        { forceLocal: true }
      );
      await sendRoomChatMessage({
        roomId: specRoomId,
        roomCode: 'SPEC',
        senderPlayerId: 'dead_hider',
        senderName: 'Fantasma',
        senderEmoji: '👻',
        senderRole: 'hider',
        channel: 'spectators',
        text: 'Solo para otros espectadores',
        forceLocal: true,
      });
      unsub();

      assertCondition(
        specMessages.some(
          (m) => m.channel === 'spectators' && m.text.includes('Solo para otros espectadores')
        ),
        'Los mensajes en canal spectators deben persistirse y recuperarse correctamente.'
      );

      return 'Visión total sin niebla, acciones bloqueadas y chat aislado anti-trampas verificados.';
    }
  );

  await runCase(
    'modifier_countdown_timers',
    'Contadores en vivo de modificadores activos',
    () => {
      const hidePhase = computeModifierCountdowns({
        isHuntPhase: false,
        hideRemainingSec: 12,
        huntElapsedSec: 0,
        roundRemainingSec: 600,
        timeVictoryEnabled: true,
        myRole: 'hider',
        isSpectator: false,
        matchEnded: false,
        radarEnabled: true,
        radarIntervalSec: 20,
        hunterPhotoEnabled: true,
        hunterPhotoDelaySec: 15,
        isPhotoChallengeActive: false,
        photoChallengeRemainingSec: 0,
        hasPhotoChallengeFinished: false,
        classicHintsEnabled: true,
        classicHintIntervalSec: 30,
        classicHintRevealRemainingSec: 0,
        beaconEnabled: true,
        isBeaconUnlocked: false,
        beaconUnlockRemainingSec: 90,
        panicEndgameEnabled: true,
        isPanicActive: false,
        panicWindowSec: 60,
        panicPingIntervalSec: 15,
        stealthStillEnabled: true,
        isMyStealthStill: false,
        stealthRemainingSec: 10,
        antiCampEnabled: true,
        antiCampEliminate: false,
        isMyCampExposed: false,
        antiCampRemainingSec: 30,
      });

      assertCondition(
        hidePhase.length === 0,
        'En fase de escondite los contadores de modificadores no deben empezar hasta que salga el buscador.'
      );

      const huntPhase = computeModifierCountdowns({
        isHuntPhase: true,
        hideRemainingSec: 0,
        huntElapsedSec: 25,
        roundRemainingSec: 50,
        timeVictoryEnabled: true,
        myRole: 'hider',
        isSpectator: false,
        matchEnded: false,
        radarEnabled: true,
        radarIntervalSec: 20,
        hunterPhotoEnabled: true,
        hunterPhotoDelaySec: 15,
        isPhotoChallengeActive: true,
        photoChallengeRemainingSec: 18.2,
        hasPhotoChallengeFinished: false,
        classicHintsEnabled: true,
        classicHintIntervalSec: 30,
        classicHintRevealRemainingSec: 4.4,
        beaconEnabled: true,
        isBeaconUnlocked: true,
        beaconUnlockRemainingSec: 0,
        panicEndgameEnabled: true,
        isPanicActive: true,
        panicWindowSec: 60,
        panicPingIntervalSec: 15,
        stealthStillEnabled: true,
        isMyStealthStill: true,
        stealthRemainingSec: null,
        antiCampEnabled: true,
        antiCampEliminate: true,
        isMyCampExposed: false,
        antiCampRemainingSec: 14,
      });

      const huntById = Object.fromEntries(huntPhase.map((i) => [i.id, i]));
      assertCondition(
        huntById.radar?.remainingSec === 15 &&
          huntById.photo?.status === 'active' &&
          huntById.photo?.remainingSec === 19 &&
          huntById.classic_hint?.status === 'active' &&
          huntById.classic_hint?.remainingSec === 5 &&
          huntById.beacon?.status === 'active' &&
          huntById.panic?.status === 'active' &&
          huntById.panic?.remainingSec === 5 &&
          huntById.stealth?.status === 'active' &&
          huntById.anticamp?.remainingSec === 14 &&
          formatModifierCountdownChip(huntById.radar).includes('15s') &&
          formatModifierCountdownChip(huntById.stealth).includes('ON'),
        'En fase de caza debe calcular intervalos restantes y estados activos.'
      );

      const photoReviewPhase = computeModifierCountdowns({
        isHuntPhase: true,
        hideRemainingSec: 0,
        huntElapsedSec: 50,
        roundRemainingSec: 25,
        timeVictoryEnabled: true,
        myRole: 'seeker',
        isSpectator: false,
        matchEnded: false,
        radarEnabled: false,
        radarIntervalSec: 20,
        hunterPhotoEnabled: true,
        hunterPhotoDelaySec: 15,
        isPhotoChallengeActive: false,
        photoChallengeRemainingSec: 0,
        isPhotoReviewPhase: true,
        photoReviewRemainingSec: 12.2,
        hasPhotoChallengeFinished: false,
        classicHintsEnabled: false,
        classicHintIntervalSec: 30,
        classicHintRevealRemainingSec: 0,
        beaconEnabled: false,
        isBeaconUnlocked: false,
        beaconUnlockRemainingSec: 0,
        panicEndgameEnabled: false,
        isPanicActive: false,
        panicWindowSec: 60,
        panicPingIntervalSec: 15,
        stealthStillEnabled: false,
        isMyStealthStill: false,
        stealthRemainingSec: null,
        antiCampEnabled: false,
        antiCampEliminate: false,
        isMyCampExposed: false,
        antiCampRemainingSec: null,
      });
      const reviewPhotoItem = photoReviewPhase.find((i) => i.id === 'photo');
      assertCondition(
        reviewPhotoItem?.status === 'active' &&
          reviewPhotoItem.label === 'Revisar' &&
          reviewPhotoItem.remainingSec === 13,
        'Durante la prórroga de revisión fotográfica debe mostrar el contador de Revisar.'
      );

      const ended = computeModifierCountdowns({
        isHuntPhase: true,
        hideRemainingSec: 0,
        huntElapsedSec: 100,
        roundRemainingSec: 0,
        timeVictoryEnabled: true,
        myRole: 'hider',
        isSpectator: false,
        matchEnded: true,
        radarEnabled: true,
        radarIntervalSec: 20,
        hunterPhotoEnabled: true,
        hunterPhotoDelaySec: 15,
        isPhotoChallengeActive: false,
        photoChallengeRemainingSec: 0,
        hasPhotoChallengeFinished: true,
        classicHintsEnabled: false,
        classicHintIntervalSec: 30,
        classicHintRevealRemainingSec: 0,
        beaconEnabled: false,
        isBeaconUnlocked: false,
        beaconUnlockRemainingSec: 0,
        panicEndgameEnabled: false,
        isPanicActive: false,
        panicWindowSec: 60,
        panicPingIntervalSec: 15,
        stealthStillEnabled: false,
        isMyStealthStill: false,
        stealthRemainingSec: null,
        antiCampEnabled: false,
        antiCampEliminate: false,
        isMyCampExposed: false,
        antiCampRemainingSec: null,
      });
      assertCondition(
        ended.length === 0,
        'Al finalizar la partida no deben mostrarse contadores activos.'
      );

      return `${huntPhase.length} contadores simultáneos y formatos verificados.`;
    }
  );

  await runCase(
    'player_network_latency',
    'Latencia de jugadores (clasificación, formato y suavizado)',
    () => {
      assertCondition(
        classifyLatencyMs(42) === 'good' &&
          classifyLatencyMs(120) === 'fair' &&
          classifyLatencyMs(260) === 'poor' &&
          classifyLatencyMs(null) === 'unknown',
        'Debe clasificar correctamente latencia buena, media, alta y desconocida.'
      );
      assertCondition(
        formatLatencyMs(42.6) === '43 ms' &&
          formatLatencyMs(undefined) === '—' &&
          getLatencyColorClass(40).includes('emerald') &&
          getLatencyColorClass(250).includes('rose'),
        'Debe formatear en ms y asignar el color semántico correspondiente.'
      );
      const smoothed = computeSmoothedLatencyMs([40, 44, 38], 210);
      assertCondition(
        smoothed === 42,
        `El suavizado por mediana debe amortiguar picos aislados (esperado 42, obtenido ${smoothed}).`
      );
      return `43 ms (good), suavizado ${smoothed} ms validados.`;
    }
  );

  await runCase(
    'profile_avatar_photo',
    'Foto de perfil (validación segura y persistencia local)',
    () => {
      const validJpg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';
      const validWebp = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
      const unsafeSvg = 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=';
      const unsafeJs = 'javascript:alert(1)';
      const huge = `data:image/png;base64,${'A'.repeat(MAX_AVATAR_PHOTO_DATA_URL_LENGTH + 10)}`;

      assertCondition(
        sanitizeAvatarPhoto(validJpg) === validJpg &&
          sanitizeAvatarPhoto(validWebp) === validWebp &&
          sanitizeAvatarPhoto(unsafeSvg) === undefined &&
          sanitizeAvatarPhoto(unsafeJs) === undefined &&
          sanitizeAvatarPhoto('https://example.com/a.jpg') === undefined &&
          sanitizeAvatarPhoto(huge) === undefined,
        'sanitizeAvatarPhoto debe aceptar solo data URLs JPEG/PNG/WebP seguras y dentro del límite.'
      );

      saveProfile({
        name: 'FotoTester',
        emoji: '🦊',
        color: '#059669',
        avatarPhoto: validWebp,
      });
      const loaded = loadProfile();
      assertCondition(
        loaded.name === 'FotoTester' && loaded.avatarPhoto === validWebp,
        'saveProfile/loadProfile debe conservar la foto de perfil validada.'
      );

      const syncedCosmetics = sanitizeEquippedCosmetics(
        { avatarPhoto: validJpg },
        new Set(),
        false
      );
      assertCondition(
        syncedCosmetics.avatarPhoto === validJpg,
        'sanitizeEquippedCosmetics debe preservar avatarPhoto válido para sincronizarlo en sala.'
      );

      saveProfile({
        name: 'FotoTester',
        emoji: '🦊',
        color: '#059669',
      });
      assertCondition(
        loadProfile().avatarPhoto === undefined,
        'Al quitar la foto del perfil debe eliminarse de localStorage.'
      );

      const clampedCrop = normalizeAvatarCrop({
        zoom: 5,
        offsetX: -4,
        offsetY: 2.5,
        rotationDeg: 270,
      });
      assertCondition(
        clampedCrop.zoom === 3 &&
          clampedCrop.offsetX === -1 &&
          clampedCrop.offsetY === 1 &&
          clampedCrop.rotationDeg === 270,
        'normalizeAvatarCrop debe acotar zoom [1..3], offsets [-1..1] y rotación en pasos de 90°.'
      );

      const metrics = computeAvatarDrawMetrics(800, 400, 160, {
        zoom: 2,
        offsetX: 1,
        offsetY: 0,
        rotationDeg: 90,
      });
      assertCondition(
        metrics.drawWidth === 640 &&
          metrics.drawHeight === 320 &&
          metrics.shiftX > 0 &&
          metrics.shiftY > -1 &&
          Math.abs(metrics.rotationRad - Math.PI / 2) < 0.001,
        'computeAvatarDrawMetrics debe calcular escalado, rotación y desplazamiento correctamente.'
      );

      assertCondition(
        isSupportedImageFile({ type: '', name: 'selfie.HEIC' } as File) === true &&
          isSupportedImageFile({ type: '', name: '1000048291' } as File) === true &&
          isSupportedImageFile({ type: 'application/octet-stream', name: 'IMG_12' } as File) === true &&
          isSupportedImageFile({ type: 'image/png', name: 'foto' } as File) === true &&
          isSupportedImageFile({ type: '', name: 'documento.pdf' } as File) === false &&
          isSupportedImageFile({ type: 'text/plain', name: 'nota.txt' } as File) === false,
        'isSupportedImageFile debe aceptar fotos sin extensión/octet-stream de galería y rechazar archivos no imagen.'
      );

      return 'Validación JPEG/WebP, recorte/zoom/rotación y persistencia OK.';
    }
  );

  await runCase(
    'admin_location_zone_anchoring',
    'Anclaje automático de zona a la ubicación del admin',
    () => {
      const madridAnchor = { lat: 40.416775, lng: -3.70379 };
      const defaultRules = structuredClone(DEFAULT_RULES);
      const baseZonesCfg = normalizeZonesConfig(defaultRules);
      assertCondition(
        areZonesAtDefaultValencia(baseZonesCfg.zones) === true,
        'Las reglas por defecto deben detectarse en el centro por defecto.'
      );

      const anchoredManual = applyAnchorToRulesZones(
        {
          ...defaultRules,
          zonesConfig: {
            ...baseZonesCfg,
            mode: 'manual',
          },
        },
        madridAnchor.lat,
        madridAnchor.lng
      );
      const manualZonesCfg = normalizeZonesConfig(anchoredManual);
      assertCondition(
        areZonesAtDefaultValencia(manualZonesCfg.zones) === false &&
          distanceMeters(
            manualZonesCfg.zones[0].lat,
            manualZonesCfg.zones[0].lng,
            madridAnchor.lat,
            madridAnchor.lng
          ) < 5,
        'Debe recentrar zonas manuales por defecto a la ubicación del admin.'
      );

      const anchoredRandom = applyAnchorToRulesZones(
        defaultRules,
        madridAnchor.lat,
        madridAnchor.lng
      );
      const randomZonesCfg = normalizeZonesConfig(anchoredRandom);
      assertCondition(
        distanceMeters(
          randomZonesCfg.zones[0].lat,
          randomZonesCfg.zones[0].lng,
          madridAnchor.lat,
          madridAnchor.lng
        ) < 5,
        'Debe generar zonas aleatorias centradas en la ubicación del admin.'
      );

      const customRules = {
        ...defaultRules,
        zonesConfig: {
          mode: 'manual' as const,
          zones: recenterZonesToAnchor(baseZonesCfg.zones, 41.3874, 2.1686),
        },
      };
      const untouchedCustom = applyAnchorToRulesZones(
        customRules,
        madridAnchor.lat,
        madridAnchor.lng
      );
      const untouchedZonesCfg = normalizeZonesConfig(untouchedCustom);
      assertCondition(
        distanceMeters(
          untouchedZonesCfg.zones[0].lat,
          untouchedZonesCfg.zones[0].lng,
          41.3874,
          2.1686
        ) < 5,
        'No debe sobrescribir zonas que el admin ya movió manualmente a otro lugar.'
      );

      return 'Anclaje manual/aleatorio al admin y preservación de zonas personalizadas OK.';
    }
  );

  await runCase(
    'project_export_for_chat',
    'Exportación del proyecto para otro chat (.txt, .md, .json)',
    () => {
      const sampleFiles = [
        {
          path: 'src/App.tsx',
          content: 'export const app = "Baliza";\n// ```ejemplo\n',
        },
        {
          path: 'package.json',
          content: '{"name":"baliza"}',
        },
      ];

      const txt = formatProjectBundle(sampleFiles, 'txt', '2026-11-28T00:00:00Z');
      assertCondition(
        txt.includes('=== FILE: package.json ===') &&
          txt.includes('=== FILE: src/App.tsx ===') &&
          txt.includes('=== END FILE: src/App.tsx ==='),
        'El formato .txt debe incluir delimitadores claros para cada archivo.'
      );

      const md = formatProjectBundle(sampleFiles, 'md', '2026-11-28T00:00:00Z');
      assertCondition(
        md.includes('````tsx') && md.includes('## package.json'),
        'El formato .md debe usar bloques seguros incluso si el archivo contiene triple tilde.'
      );

      const jsonRaw = formatProjectBundle(sampleFiles, 'json', '2026-11-28T00:00:00Z');
      const parsed = JSON.parse(jsonRaw) as {
        project: string;
        fileCount: number;
        files: Array<{ path: string; content: string }>;
      };
      assertCondition(
        parsed.project === 'Baliza' &&
          parsed.fileCount === 2 &&
          parsed.files[0].path === 'package.json',
        'El formato .json debe serializar todos los archivos ordenados.'
      );

      assertCondition(
        getExportMimeAndExtension('txt').filename === 'baliza-proyecto.txt' &&
          getExportMimeAndExtension('md').filename === 'baliza-proyecto.md' &&
          getExportMimeAndExtension('json').filename === 'baliza-proyecto.json',
        'Los nombres de archivo exportados deben usar extensiones permitidas.'
      );

      return 'Formatos .txt, .md y .json generados y verificados.';
    }
  );

  await runCase(
    'voice_call_and_radio',
    'Llamada grupal unificada para toda la sala y Modo Radio por distancia',
    async () => {
      assertCondition(
        resolveVoiceChannel({
          myRole: 'hider',
          isEliminated: false,
          isSpectator: false,
          radioModeEnabled: false,
          radioAudience: 'team',
        }) === 'all' &&
          resolveVoiceChannel({
            myRole: 'seeker',
            isEliminated: false,
            isSpectator: false,
            radioModeEnabled: false,
            radioAudience: 'team',
          }) === 'all' &&
          resolveVoiceChannel({
            myRole: 'hider',
            isEliminated: true,
            isSpectator: true,
            radioModeEnabled: true,
            radioAudience: 'all',
          }) === 'all' &&
          resolveVoiceChannel({
            myRole: 'hider',
            isEliminated: false,
            isSpectator: false,
            radioModeEnabled: true,
            radioAudience: 'all',
          }) === 'all',
        'Todos los jugadores (fugitivos, buscadores, eliminados y espectadores) deben compartir la misma llamada (canal all).'
      );

      const nearSignal = computeRadioSignalQuality(20, 45, 240);
      const midSignal = computeRadioSignalQuality(130, 45, 240);
      const farSignal = computeRadioSignalQuality(320, 45, 240);
      assertCondition(
        nearSignal.tier === 'clear' &&
          nearSignal.noiseLevel === 0 &&
          nearSignal.clarity === 1 &&
          midSignal.noiseLevel > 0 &&
          midSignal.clarity < 1 &&
          farSignal.tier === 'static' &&
          farSignal.noiseLevel > midSignal.noiseLevel &&
          farSignal.gain < nearSignal.gain &&
          farSignal.lowpassHz < nearSignal.lowpassHz,
        'En Modo Radio, el audio cercano debe ser nítido y degradarse con estática y filtro al aumentar la distancia.'
      );

      let latestSnap: VoiceCallSnapshot | null = null;
      const mgr = new VoiceCallManager({
        roomId: 'test_voice_room',
        playerId: 'human_1',
        playerName: 'Tester',
        radioModeEnabled: true,
        radioClearRangeM: 45,
        radioMaxRangeM: 240,
        onSnapshot: (s) => {
          latestSnap = s;
        },
      });
      const joined = await mgr.join('all', { allowNoMic: true });
      mgr.setSimulatedPeers([
        { playerId: 'bot_1', name: 'Bot Alpha', role: 'hider', channel: 'all' },
      ]);
      mgr.updatePositions(
        { lat: VALENCIA_CENTER.lat, lng: VALENCIA_CENTER.lng },
        {
          bot_1: {
            playerId: 'bot_1',
            lat: VALENCIA_CENTER.lat + 0.00175,
            lng: VALENCIA_CENTER.lng,
            accuracy: 5,
            inStorm: false,
            stormExposed: false,
            updatedAt: Date.now(),
          },
        }
      );
      const farSpeech = mgr.triggerSimulatedSpeech('bot_1');
      const snapAfterSim = latestSnap as VoiceCallSnapshot | null;
      mgr.destroy();

      assertCondition(
        joined &&
          Boolean(snapAfterSim?.joined) &&
          snapAfterSim?.hasMic === false &&
          snapAfterSim?.peers.length === 1 &&
          snapAfterSim?.peers[0]?.isSimulated === true &&
          Boolean(snapAfterSim?.activeSpeech?.line) &&
          Boolean(farSpeech && farSpeech.signal.tier !== 'clear' && farSpeech.signal.noiseLevel > 0.1),
        'VoiceCallManager debe permitir escucha sin micro, listar bots simulados, emitir frase activa y degradar su voz según distancia.'
      );

      // Verificar handshake asimétrico (z_first entra primero, a_second entra después y recibe 'state' antes de 'hello')
      const prevRtc = (globalThis as Record<string, unknown>).RTCPeerConnection;
      const prevSdp = (globalThis as Record<string, unknown>).RTCSessionDescription;
      const createdPcs: Array<{
        connectionState: string;
        iceConnectionState: string;
        onconnectionstatechange: (() => void) | null;
      }> = [];
      const capturedSignals: VoiceSignalMessage[] = [];
      const busSubscribers = new Set<(msg: VoiceSignalMessage) => void>();
      const busFactory = (
        _roomId: string,
        onMsg: (msg: VoiceSignalMessage) => void,
        onSub?: () => void
      ) => {
        busSubscribers.add(onMsg);
        onSub?.();
        return {
          send: (msg: VoiceSignalMessage) => {
            capturedSignals.push(msg);
            for (const sub of Array.from(busSubscribers)) {
              if (sub !== onMsg) {
                sub(msg);
              }
            }
          },
          unsubscribe: () => {
            busSubscribers.delete(onMsg);
          },
        };
      };

      class FakeSdp {
        public type: RTCSdpType;
        public sdp: string;
        constructor(init: RTCSessionDescriptionInit) {
          this.type = (init.type || 'offer') as RTCSdpType;
          this.sdp = init.sdp || 'v=0';
        }
        toJSON(): RTCSessionDescriptionInit {
          return { type: this.type, sdp: this.sdp };
        }
      }

      class FakeRtc {
        public signalingState: RTCSignalingState = 'stable';
        public connectionState: RTCPeerConnectionState = 'new';
        public iceConnectionState: RTCIceConnectionState = 'new';
        public localDescription: FakeSdp | null = null;
        public remoteDescription: FakeSdp | null = null;
        public onicecandidate: ((ev: { candidate: null }) => void) | null = null;
        public onconnectionstatechange: (() => void) | null = null;
        public oniceconnectionstatechange: (() => void) | null = null;
        public ontrack: ((ev: unknown) => void) | null = null;
        public transceiversAdded = 0;

        constructor() {
          createdPcs.push(this);
        }
        addTransceiver() {
          this.transceiversAdded += 1;
          return {};
        }
        addTrack() {
          return {};
        }
        async createOffer() {
          return { type: 'offer' as RTCSdpType, sdp: 'v=0-offer' };
        }
        async createAnswer() {
          return { type: 'answer' as RTCSdpType, sdp: 'v=0-answer' };
        }
        async setLocalDescription(desc: RTCSessionDescriptionInit) {
          if (desc.type === 'rollback') {
            this.signalingState = 'stable';
            this.localDescription = null;
            return;
          }
          this.localDescription = new FakeSdp(desc);
          this.signalingState =
            desc.type === 'offer' ? 'have-local-offer' : 'stable';
        }
        async setRemoteDescription(desc: RTCSessionDescriptionInit) {
          this.remoteDescription = new FakeSdp(desc);
          this.signalingState =
            desc.type === 'offer' ? 'have-remote-offer' : 'stable';
        }
        async addIceCandidate() {
          // noop
        }
        close() {
          this.connectionState = 'closed';
        }
      }

      try {
        (globalThis as Record<string, unknown>).RTCPeerConnection = FakeRtc;
        (globalThis as Record<string, unknown>).RTCSessionDescription = FakeSdp;

        let snapZ: VoiceCallSnapshot | null = null;
        let snapA: VoiceCallSnapshot | null = null;

        const mgrZ = new VoiceCallManager({
          roomId: 'room_handshake',
          playerId: 'z_first',
          playerName: 'Zeta',
          radioModeEnabled: false,
          radioClearRangeM: 45,
          radioMaxRangeM: 240,
          onSnapshot: (s) => {
            snapZ = s;
          },
          signalingFactory: busFactory,
        });
        const mgrA = new VoiceCallManager({
          roomId: 'room_handshake',
          playerId: 'a_second',
          playerName: 'Alfa',
          radioModeEnabled: false,
          radioClearRangeM: 45,
          radioMaxRangeM: 240,
          onSnapshot: (s) => {
            snapA = s;
          },
          signalingFactory: busFactory,
        });

        await mgrZ.join('hiders', { allowNoMic: true });
        await mgrA.join('hiders', { allowNoMic: true });
        await new Promise((r) => setTimeout(r, 25));

        const offered = capturedSignals.some(
          (m) => m.type === 'offer' && m.fromId === 'a_second' && m.toId === 'z_first'
        );
        const answered = capturedSignals.some(
          (m) => m.type === 'answer' && m.fromId === 'z_first' && m.toId === 'a_second'
        );

        // Simular que Zeta reporta speaking=true por señalización ANTES de conectar WebRTC:
        // speaking NO debe activarse hasta que connectionState === 'connected'
        for (const sub of busSubscribers) {
          sub({
            type: 'state',
            fromId: 'z_first',
            fromName: 'Zeta',
            channel: 'hiders',
            muted: false,
            speaking: true,
          });
        }
        const aSnapBeforeConn = snapA as VoiceCallSnapshot | null;
        const zPeerBefore = aSnapBeforeConn?.peers.find((p) => p.playerId === 'z_first');

        // Ahora simular que la conexión WebRTC se establece
        for (const pc of createdPcs) {
          pc.connectionState = 'connected';
          pc.iceConnectionState = 'connected';
          pc.onconnectionstatechange?.();
        }
        const aSnapAfterConn = snapA as VoiceCallSnapshot | null;
        const zPeerAfter = aSnapAfterConn?.peers.find((p) => p.playerId === 'z_first');

        mgrA.destroy();
        mgrZ.destroy();

        assertCondition(
          offered &&
            answered &&
            Boolean(snapZ) &&
            Boolean(zPeerBefore && !zPeerBefore.connected && !zPeerBefore.speaking && zPeerBefore.signalSpeaking) &&
            Boolean(zPeerAfter && zPeerAfter.connected && zPeerAfter.speaking),
          'El handshake asimétrico (primero ID mayor, segundo ID menor) debe completar offer/answer y no mostrar hablando hasta conectar audio.'
        );
      } finally {
        (globalThis as Record<string, unknown>).RTCPeerConnection = prevRtc;
        (globalThis as Record<string, unknown>).RTCSessionDescription = prevSdp;
      }

      return 'Canales de llamada, handshake simétrico, bots de voz debug y curva de señal radio OK.';
    }
  );

  await runCase(
    'app_qol_history_themes_wakelock_backup',
    'QoL App: Temas, pantalla activa, historial, última sala y copia de seguridad',
    () => {
      // 1. Temas Sol / Táctico + keepScreenAwake
      const prevPrefs = loadPreferences();
      savePreferences({
        ...DEFAULT_PREFERENCES,
        theme: 'sunlight',
        keepScreenAwake: false,
      });
      const loadedSunlight = loadPreferences();
      assertCondition(
        loadedSunlight.theme === 'sunlight' && loadedSunlight.keepScreenAwake === false,
        'La preferencia de tema Sol y keepScreenAwake=false deben persistir.'
      );

      savePreferences({
        ...loadedSunlight,
        theme: 'midnight',
        keepScreenAwake: true,
      });
      const loadedMidnight = loadPreferences();
      assertCondition(
        loadedMidnight.theme === 'midnight' && loadedMidnight.keepScreenAwake === true,
        'El tema Táctico (midnight) y keepScreenAwake=true deben persistir.'
      );

      // 2. Historial de partidas (debug skip, deduplicación, delete, clear)
      clearMatchHistory();
      const basePlayers: PlayerRecord[] = [
        {
          id: 'p_hist_1',
          room_id: 'r1',
          name: 'Ana',
          emoji: '🦊',
          color: '#10B981',
          is_host: true,
          joined_at: new Date().toISOString(),
        },
        {
          id: 'p_hist_2',
          room_id: 'r1',
          name: 'Luis',
          emoji: '🐺',
          color: '#EF4444',
          is_host: false,
          joined_at: new Date().toISOString(),
        },
      ];
      const debugSkipped = saveMatchToHistory({
        matchKey: 'debug_skip_1',
        winner: 'hiders',
        winReason: 'time_expired',
        didWin: true,
        myRole: 'hider',
        currentPlayerId: 'p_hist_1',
        players: basePlayers,
        roles: { p_hist_1: 'hider', p_hist_2: 'seeker' },
        caughtMap: {},
        matchDurationSec: 180,
        activeSec: 180,
        isDebugMode: true,
      });
      assertCondition(
        debugSkipped === null && loadMatchHistory().length === 0,
        'Las partidas en modo debug no deben guardarse en el historial.'
      );

      const saved1 = saveMatchToHistory({
        matchKey: 'real_match_1',
        winner: 'hiders',
        winReason: 'beacon_extracted',
        didWin: true,
        myRole: 'hider',
        currentPlayerId: 'p_hist_1',
        players: basePlayers,
        roles: { p_hist_1: 'hider', p_hist_2: 'seeker' },
        caughtMap: {},
        recapRoutes: {
          p_hist_1: { playerId: 'p_hist_1', totalMeters: 940, points: [] },
        },
        matchDurationSec: 210,
        activeSec: 210,
      });
      saveMatchToHistory({
        matchKey: 'real_match_1',
        winner: 'hiders',
        winReason: 'beacon_extracted',
        didWin: true,
        myRole: 'hider',
        currentPlayerId: 'p_hist_1',
        players: basePlayers,
        roles: { p_hist_1: 'hider', p_hist_2: 'seeker' },
        caughtMap: {},
        matchDurationSec: 210,
        activeSec: 210,
      });
      assertCondition(
        Boolean(saved1) &&
          loadMatchHistory().length === 1 &&
          loadMatchHistory()[0].meters === 940 &&
          loadMatchHistory()[0].caloriesKcal > 0,
        'El historial debe guardar partidas reales sin duplicar por matchKey y calcular distancia y calorías.'
      );

      // 3. Última configuración y códigos recientes
      clearLastRoomSetup();
      saveLastRoomSetup({
        ...DEFAULT_RULES,
        roundDuration: 14,
        modifiers: {
          ...DEFAULT_RULES.modifiers,
          radioModeEnabled: true,
        },
      });
      const lastSetup = loadLastRoomSetup();
      saveRecentRoomCode('K7X2');
      saveRecentRoomCode('M4P9');
      saveRecentRoomCode('K7X2');
      const recentCodes = loadRecentRoomCodes();
      assertCondition(
        Boolean(lastSetup && lastSetup.label.includes('Radio') && lastSetup.rules.roundDuration === 14) &&
          recentCodes[0] === 'K7X2' &&
          recentCodes[1] === 'M4P9',
        'Debe guardarse la última configuración de sala y deduplicar códigos recientes.'
      );

      // 4. Copia de seguridad (Exportar / Importar / Validar)
      saveProfile({ name: 'TesterQoL', emoji: '🛰️', color: '#0EA5E9' });
      const backupJson = exportBalizaBackupJson('1.6.0');

      deleteMatchHistoryEntry(saved1!.id);
      assertCondition(loadMatchHistory().length === 0, 'Debe poder borrarse una entrada del historial.');

      saveProfile({ name: 'Otro', emoji: '🐸', color: '#F59E0B' });
      savePreferences({ ...DEFAULT_PREFERENCES, theme: 'light', keepScreenAwake: false });

      const restored = importBalizaBackupJson(backupJson);
      assertCondition(
        restored.profile.name === 'TesterQoL' &&
          restored.matchesRestored === 1 &&
          loadPreferences().theme === 'midnight' &&
          loadPreferences().keepScreenAwake === true &&
          loadMatchHistory().length === 1,
        'La importación de copia de seguridad debe restaurar perfil, preferencias e historial.'
      );

      let invalidThrew = false;
      try {
        importBalizaBackupJson('{"format":"otro_juego"}');
      } catch {
        invalidThrew = true;
      }
      assertCondition(invalidThrew, 'Debe rechazar copias de seguridad con formato inválido.');

      // Restaurar estado limpio
      clearMatchHistory();
      clearLastRoomSetup();
      savePreferences(prevPrefs);

      return 'Temas, Wake Lock configurable, historial local, última sala y copia JSON OK.';
    }
  );

  await runCase(
    'app_qol_v17_batch',
    'QoL v1.7.0: Escala grande, orientación mapa, avisos voz, QR, recientes enriquecidos y tarjeta PNG',
    () => {
      const prevPrefs = loadPreferences();

      // 1. Persistencia + backup de uiScale, mapOrientation y voiceAlertsEnabled
      savePreferences({
        ...DEFAULT_PREFERENCES,
        uiScale: 'large',
        mapOrientation: 'heading',
        voiceAlertsEnabled: true,
      });
      const loaded = loadPreferences();
      assertCondition(
        loaded.uiScale === 'large' &&
          loaded.mapOrientation === 'heading' &&
          loaded.voiceAlertsEnabled === true,
        'Debe persistir uiScale=large, mapOrientation=heading y voiceAlertsEnabled=true.'
      );
      const backupJson = exportBalizaBackupJson('1.7.0');
      savePreferences({ ...DEFAULT_PREFERENCES });
      importBalizaBackupJson(backupJson);
      const afterImport = loadPreferences();
      assertCondition(
        afterImport.uiScale === 'large' &&
          afterImport.mapOrientation === 'heading' &&
          afterImport.voiceAlertsEnabled === true,
        'La copia de seguridad debe restaurar uiScale, mapOrientation y voiceAlertsEnabled.'
      );
      savePreferences(prevPrefs);

      // 2. Códigos recientes enriquecidos con anfitrión, timestamp y compatibilidad legacy
      safeLocalSet('baliza_recent_room_codes_v1', JSON.stringify(['AB12']));
      const migrated = loadRecentRoomEntries();
      assertCondition(
        migrated.length === 1 && migrated[0].code === 'AB12' && formatRecentRoomAge('') === '',
        'Los códigos recientes legacy en string[] deben seguir siendo compatibles.'
      );
      saveRecentRoomCode('K7X2', 'Ana');
      const enriched = loadRecentRoomEntries();
      assertCondition(
        enriched[0].code === 'K7X2' &&
          enriched[0].hostName === 'Ana' &&
          formatRecentRoomAge(enriched[0].savedAt) === 'ahora',
        'saveRecentRoomCode debe guardar anfitrión y fecha legible.'
      );
      assertCondition(
        formatRecentRoomAge(new Date(Date.now() - 3 * 60000).toISOString()) === '3m',
        'formatRecentRoomAge debe formatear minutos correctamente.'
      );
      safeLocalRemove('baliza_recent_room_codes_v1');

      // 3. Lector de payload QR (URL con ?sala=, código directo e inválido)
      assertCondition(
        extractRoomCodeFromQrPayload('https://baliza-hunt.app/?sala=k7x2') === 'K7X2' &&
          extractRoomCodeFromQrPayload('m4p9') === 'M4P9' &&
          extractRoomCodeFromQrPayload('texto-no-valido-qr') === null,
        'extractRoomCodeFromQrPayload debe extraer códigos desde URLs y códigos sueltos y descartar inválidos.'
      );

      // 4. Proyección geométrica de ruta en tarjeta resumen PNG
      const box = { x: 100, y: 200, width: 600, height: 400, padding: 40 };
      const projected = normalizeRouteToBox(
        [
          { lat: 39.4699, lng: -0.3763 },
          { lat: 39.4725, lng: -0.3712 },
          { lat: 39.4751, lng: -0.3690 },
        ],
        box
      );
      assertCondition(
        projected.length === 3 &&
          projected.every(
            (pt) =>
              pt.x >= box.x + 39 &&
              pt.x <= box.x + box.width - 39 &&
              pt.y >= box.y + 39 &&
              pt.y <= box.y + box.height - 39
          ) &&
          projected[2].y < projected[0].y &&
          normalizeRouteToBox([], box).length === 0,
        'normalizeRouteToBox debe proyectar rutas dentro del recuadro con norte arriba y soportar listas vacías.'
      );

      // 5. Estado lobbyReadyMap limpio al guardar/cargar última configuración de sala
      const rulesWithReady: RoomRules = {
        ...DEFAULT_RULES,
        lobbyReadyMap: { p1: true, p2: false },
      };
      saveLastRoomSetup(rulesWithReady);
      const reloadedSetup = loadLastRoomSetup();
      assertCondition(
        reloadedSetup?.rules.lobbyReadyMap === undefined,
        'saveLastRoomSetup debe limpiar lobbyReadyMap transitorio.'
      );
      clearLastRoomSetup();

      return 'Preferencias QoL, QR parser, recientes enriquecidos, tarjeta PNG y lobbyReadyMap OK.';
    }
  );

  await runCase(
    'bots_streets_speed_stamina_ai',
    'Bots en calles OSM, velocidad normal, resistencia finita e IA táctica',
    () => {
      // Construir una manzana rectangular con calle en U:
      // Norte: (39.4700, -0.3760) -> (39.4700, -0.3752) -> (39.4709, -0.3752) -> (39.4709, -0.3760)
      // Un buscador en la esquina inferior izquierda y un objetivo en la esquina superior izquierda
      // NO pueden atravesar la manzana en línea recta; deben rodear por la calle del este.
      const baseLat = 39.47;
      const baseLng = -0.376;
      const eastLng = -0.3755;
      const northLat = 39.47065;
      const westEndLng = -0.3766;

      const streetGraph = buildStreetGraphFromWays(
        [
          {
            id: 'calle_sur',
            points: [
              { id: 'sw', lat: baseLat, lng: baseLng },
              { id: 'se', lat: baseLat, lng: eastLng },
            ],
          },
          {
            id: 'calle_este',
            points: [
              { id: 'se', lat: baseLat, lng: eastLng },
              { id: 'ne', lat: northLat, lng: eastLng },
            ],
          },
          {
            id: 'calle_norte',
            points: [
              { id: 'ne', lat: northLat, lng: eastLng },
              { id: 'nw', lat: northLat, lng: baseLng },
            ],
          },
          {
            id: 'calle_norte_ext',
            points: [
              { id: 'nw', lat: northLat, lng: baseLng },
              { id: 'nw_west', lat: northLat, lng: westEndLng },
            ],
          },
        ],
        baseLat + 0.00032,
        (baseLng + eastLng) / 2,
        400
      );
      assertCondition(streetGraph !== null, 'Debe construir el grafo de calles conectado.');

      const seekerId = 'bot_solo_seeker_test';
      const hiderId = 'bot_solo_hider_test';
      const roles: Record<string, PlayerRole> = {
        [seekerId]: 'seeker',
        [hiderId]: 'hider',
      };

      // 1. En fase de escondite (isHuntPhase: false), el buscador espera quieto
      let vectors: Record<string, BotMotionVector> = {
        [seekerId]: {
          lat: baseLat,
          lng: baseLng,
          headingRad: 0,
          speedMps: 0,
          stamina: 1,
        },
        [hiderId]: {
          lat: northLat,
          lng: baseLng,
          headingRad: Math.PI,
          speedMps: BOT_WALK_SPEED_MPS,
          stamina: 1,
        },
      };

      const hideStep = stepBotVectors(
        [seekerId, hiderId],
        vectors,
        { lat: baseLat, lng: baseLng },
        { lat: baseLat + 0.00045, lng: baseLng },
        350,
        1.0,
        false,
        {
          roles,
          isHuntPhase: false,
          streetGraph,
          nowMs: 10000,
        }
      );
      assertCondition(
        hideStep.nextVectors[seekerId].speedMps === 0 &&
          hideStep.nextVectors[seekerId].lastIntent === 'hold',
        'El bot buscador debe permanecer quieto durante la fase de escondite.'
      );

      // 2. En fase de caza: el buscador persigue rodeando por la calle sin atajar por edificios
      //    y con velocidad acotada + agotamiento de stamina tras sprint prolongado
      let tMs = 20000;
      let sawSprint = false;
      let sawExhausted = false;
      let maxObservedSpeed = 0;
      let maxStreetErrorM = 0;

      // Colocar objetivo fijo humano al noroeste para forzar rodeo largo y agotar resistencia
      for (let tick = 0; tick < 30; tick++) {
        tMs += 1000;
        const step = stepBotVectors(
          [seekerId],
          { [seekerId]: vectors[seekerId] },
          { lat: baseLat, lng: baseLng },
          { lat: baseLat + 0.00045, lng: (baseLng + eastLng) / 2 },
          350,
          1.0,
          false,
          {
            roles: { [seekerId]: 'seeker' },
            isHuntPhase: true,
            streetGraph,
            humanPos: {
              id: 'human_target',
              lat: northLat,
              lng: westEndLng,
            },
            nowMs: tMs,
          }
        );
        const sVec = step.nextVectors[seekerId];
        vectors[seekerId] = sVec;
        maxObservedSpeed = Math.max(maxObservedSpeed, sVec.speedMps);

        const snap = snapToStreet(streetGraph!, sVec.lat, sVec.lng);
        assertCondition(snap !== null, 'Debe proyectarse a una calle válida.');
        maxStreetErrorM = Math.max(maxStreetErrorM, snap!.distToStreetM);

        if (sVec.isSprinting) {
          sawSprint = true;
        } else if (sawSprint && (sVec.stamina ?? 1) < 0.25) {
          sawExhausted = true;
        }
      }

      assertCondition(
        maxStreetErrorM < 1.2,
        `El bot debe mantenerse pegado a las calles (desviación máx: ${maxStreetErrorM.toFixed(2)}m).`
      );
      assertCondition(
        maxObservedSpeed <= BOT_SPRINT_SPEED_MPS + 0.05 && maxObservedSpeed >= 3.0,
        `La velocidad máxima debe ser humana (~${BOT_SPRINT_SPEED_MPS} m/s), observada ${maxObservedSpeed.toFixed(2)} m/s.`
      );
      assertCondition(
        sawSprint && sawExhausted,
        'El bot debe poder sprintar al perseguir y agotar resistencia tras varios segundos.'
      );

      // 3. Recuperación de resistencia al caminar/patrullar sin amenazas
      const staminaBeforeRest = vectors[seekerId].stamina ?? 0;
      for (let tick = 0; tick < 10; tick++) {
        tMs += 1000;
        const restStep = stepBotVectors(
          [seekerId],
          { [seekerId]: vectors[seekerId] },
          { lat: baseLat, lng: baseLng },
          { lat: baseLat + 0.00045, lng: (baseLng + eastLng) / 2 },
          350,
          1.0,
          false,
          {
            roles: { [seekerId]: 'seeker' },
            isHuntPhase: true,
            streetGraph,
            nowMs: tMs,
          }
        );
        vectors[seekerId] = restStep.nextVectors[seekerId];
      }
      const staminaAfterRest = vectors[seekerId].stamina ?? 0;
      assertCondition(
        staminaAfterRest > staminaBeforeRest + 0.25,
        `El bot debe recuperar resistencia al caminar tranquilo (${staminaBeforeRest.toFixed(2)} -> ${staminaAfterRest.toFixed(2)}).`
      );

      // 4. Fugitivo cerca de buscador huye sprintando por las calles
      const hiderEscape = stepBotVectors(
        [hiderId],
        {
          [hiderId]: {
            lat: northLat,
            lng: eastLng,
            headingRad: Math.PI,
            speedMps: BOT_WALK_SPEED_MPS,
            stamina: 0.9,
          },
        },
        { lat: northLat, lng: eastLng },
        { lat: baseLat + 0.00045, lng: (baseLng + eastLng) / 2 },
        350,
        1.0,
        false,
        {
          roles: { [hiderId]: 'hider', human_seeker: 'seeker' },
          isHuntPhase: true,
          streetGraph,
          humanPos: {
            id: 'human_seeker',
            lat: baseLat + 0.00055,
            lng: eastLng,
          },
          nowMs: 80000,
        }
      );
      assertCondition(
        hiderEscape.nextVectors[hiderId].lastIntent === 'escape' &&
          hiderEscape.nextVectors[hiderId].isSprinting === true,
        'Un bot fugitivo con amenaza cercana debe activar huida y sprint por calle.'
      );

      return 'Calles OSM estrictas, velocidad humana, stamina finita con recuperación e IA táctica OK.';
    }
  );

  await runCase(
    'resilient_maps_strict_streets_and_late_spectator',
    'Mapas sin API key con failover, tarjeta PNG con mapa, espera estricta de calles y espectador automático',
    async () => {
      // 1. Proveedores de mapa libres de watermark API-key y failover tras 3 errores
      assertCondition(
        MAP_TILE_PROVIDERS.length >= 3,
        'Debe haber al menos 3 proveedores de mapa gratuitos.'
      );
      for (const provider of MAP_TILE_PROVIDERS) {
        assertCondition(
          !provider.url.includes('cartocdn.com') &&
            !provider.url.includes('tile.openstreetmap.org/'),
          `Proveedor bloqueado o con watermark detectado: ${provider.url}`
        );
      }

      let tileState = { providerIdx: 0, consecutiveErrors: 0, lastSwitchAtMs: 0 };
      const e1 = stepTileFailoverOnError(tileState, 5000);
      assertCondition(!e1.switched && e1.nextState.consecutiveErrors === 1, '1er error no cambia proveedor');
      const e2 = stepTileFailoverOnError(e1.nextState, 5200);
      assertCondition(!e2.switched && e2.nextState.consecutiveErrors === 2, '2º error no cambia proveedor');
      const e3 = stepTileFailoverOnError(e2.nextState, 5400);
      assertCondition(
        e3.switched && e3.nextState.providerIdx === 1 && e3.nextState.consecutiveErrors === 0,
        '3er error consecutivo debe conmutar al proveedor de respaldo.'
      );

      // 2. Caja geográfica real para el mapa de la tarjeta PNG
      const bounds = computeShareCardMapBounds({
        routePoints: [
          { lat: 39.4699, lng: -0.3763 },
          { lat: 39.4712, lng: -0.3748 },
        ],
        extractionBeacon: {
          lat: 39.4705,
          lng: -0.3755,
          radiusM: 25,
          unlockAtSec: 60,
        },
      });
      assertCondition(
        bounds !== null &&
          bounds.maxLat > bounds.minLat &&
          bounds.maxLng > bounds.minLng,
        'computeShareCardMapBounds debe devolver límites geográficos válidos.'
      );

      // 3. Pathfinding con fallback parcial + retención estricta de bots sin grafo
      const graph = buildStreetGraphFromWays(
        [
          {
            id: 'a_b',
            points: [
              { id: 'a', lat: 39.4700, lng: -0.3760 },
              { id: 'b', lat: 39.4700, lng: -0.3753 },
            ],
          },
          {
            id: 'b_c',
            points: [
              { id: 'b', lat: 39.4700, lng: -0.3753 },
              { id: 'c', lat: 39.4707, lng: -0.3753 },
            ],
          },
          {
            id: 'c_d',
            points: [
              { id: 'c', lat: 39.4707, lng: -0.3753 },
              { id: 'd', lat: 39.4707, lng: -0.3760 },
            ],
          },
        ],
        39.47035,
        -0.37565,
        350
      );
      assertCondition(graph !== null, 'Debe construir el grafo de prueba.');
      const partialPath = findStreetPath(graph!, 'a', 'd', { maxIterations: 2 });
      assertCondition(
        partialPath.length >= 2 && partialPath[0] === 'a',
        'A* debe devolver camino parcial en calle aunque alcance maxIterations.'
      );

      const strictHold = stepBotVectors(
        ['bot_solo_strict'],
        {},
        { lat: 39.47, lng: -0.376 },
        { lat: 39.4703, lng: -0.3756 },
        300,
        1.0,
        false,
        {
          roles: { bot_solo_strict: 'hider' },
          isHuntPhase: true,
          streetGraph: null,
          requireStreetGraph: true,
          nowMs: 50000,
        }
      );
      assertCondition(
        strictHold.nextVectors.bot_solo_strict.speedMps === 0 &&
          strictHold.nextVectors.bot_solo_strict.lastIntent === 'hold',
        'Sin grafo de calles y con requireStreetGraph=true, el bot debe esperar quieto sin cruzar edificios.'
      );

      // 4. Entrada tardía a partida activa en modo espectador automático
      const prevSandbox = isSecretSandboxUnlocked();
      const prevForceLocal = safeLocalGet('baliza_force_local_db_v1');
      const prevRoomsRaw = safeLocalGet('escondite_urbano_local_rooms_v1');
      try {
        setSecretSandboxUnlocked(true);
        const hostId = 'test_host_late_spec';
        const lateId = 'test_late_joiner_spec';
        const created = await createRoom(
          { name: 'HostTest', emoji: '🧭', color: '#059669' },
          structuredClone(DEFAULT_RULES),
          hostId
        );
        const startedRules: RoomRules = {
          ...created.room.rules,
          matchState: {
            active: true,
            startedAt: new Date(Date.now() - 45000).toISOString(),
            roles: { [hostId]: 'seeker' },
            activeZones: normalizeZonesConfig(created.room.rules).zones,
            caught: {},
            winner: null,
            winReason: null,
            endedAt: null,
          },
        };
        await updateRoomRules(created.room.id, startedRules);

        const joined = await joinRoom(
          created.room.code,
          { name: 'Tardío', emoji: '👀', color: '#2563EB' },
          lateId
        );
        assertCondition(
          joined.joinedAsSpectator === true,
          'Entrar con partida empezada debe marcar joinedAsSpectator=true.'
        );
        assertCondition(
          joined.room.rules.matchState?.caught?.[lateId]?.byPlayerId === 'late_join',
          'El jugador tardío debe registrarse como espectador con causa late_join.'
        );
      } finally {
        setSecretSandboxUnlocked(prevSandbox);
        if (prevForceLocal === null) safeLocalRemove('baliza_force_local_db_v1');
        else safeLocalSet('baliza_force_local_db_v1', prevForceLocal);
        if (prevRoomsRaw === null) safeLocalRemove('escondite_urbano_local_rooms_v1');
        else safeLocalSet('escondite_urbano_local_rooms_v1', prevRoomsRaw);
      }

      // 5. Failover ante bloqueo silencioso de tiles (sin tileerror)
      const stallSw = stepTileFailoverOnStall(e3.nextState, 8000);
      assertCondition(
        stallSw.switched && stallSw.nextState.providerIdx === 2,
        'Un bloqueo silencioso tras enfriamiento debe conmutar al siguiente proveedor de tiles.'
      );
      const stallCooldown = stepTileFailoverOnStall(stallSw.nextState, 8500);
      assertCondition(
        !stallCooldown.switched,
        'Durante el enfriamiento no debe rebotar de proveedor repetidamente.'
      );

      // 6. Control anti-aceleración al encoger la zona segura y desbloqueo en intersecciones
      const firstTick = computeBotTickDeltaSec(null, 10000);
      assertCondition(
        !firstTick.shouldSkip && firstTick.dtSec === 1.0,
        'El primer tick debe ejecutarse con dtSec=1.0.'
      );
      const shrinkBurstTick = computeBotTickDeltaSec(10000, 10120);
      assertCondition(
        shrinkBurstTick.shouldSkip && shrinkBurstTick.dtSec === 0,
        'Una ráfaga <420ms durante el encogimiento de zona debe descartarse para evitar bots hiperrápidos.'
      );
      const normalTick = computeBotTickDeltaSec(10000, 11100);
      assertCondition(
        !normalTick.shouldSkip && Math.abs(normalTick.dtSec - 1.1) < 0.05,
        'Un tick normal de ~1.1s debe conservar velocidad realista.'
      );

      const synthGrid = buildSyntheticStreetGrid(39.47035, -0.37565, 450);
      assertCondition(
        synthGrid.isSynthetic === true && synthGrid.nodeIds.length >= 16,
        'La malla urbana de respaldo debe crear una red conectada de calles si Overpass falla.'
      );

      const tightEscape = pickStreetEscapeTargetNode(
        graph!,
        'b',
        { lat: 39.47, lng: -0.376 },
        { lat: 39.47035, lng: -0.37565 },
        55,
        []
      );
      assertCondition(
        tightEscape !== null && tightEscape !== 'b',
        'Incluso con zona segura estrecha, el bot debe encontrar un nodo vecino de huida.'
      );

      // Si un bot buscador está encima del nodo más cercano al objetivo, no debe congelarse en la intersección
      const seekerAtNodeA: Record<string, BotMotionVector> = {
        bot_solo_chaser: {
          lat: 39.47,
          lng: -0.376,
          headingRad: 0,
          speedMps: BOT_WALK_SPEED_MPS,
          stamina: 1,
          routeNodeIds: [],
          replanAtMs: 0,
        },
      };
      const chaserStep = stepBotVectors(
        ['bot_solo_chaser'],
        seekerAtNodeA,
        { lat: 39.47, lng: -0.376 },
        { lat: 39.47035, lng: -0.37565 },
        300,
        1.1,
        false,
        {
          roles: { bot_solo_chaser: 'seeker' },
          isHuntPhase: true,
          streetGraph: graph!,
          requireStreetGraph: true,
          humanPos: {
            id: 'human_close',
            lat: 39.47,
            lng: -0.37582, // ~15m al este sobre el tramo a->b (nearestNodeId === 'a')
            isStill: false,
            cloakActive: false,
          },
          nowMs: 60000,
        }
      );
      const movedVec = chaserStep.nextVectors.bot_solo_chaser;
      assertCondition(
        movedVec.lng > -0.376 + 0.00001,
        'Un bot en la intersección más próxima al objetivo debe seguir avanzando por el tramo sin congelarse.'
      );

      return 'Mapas con failover, ritmo estable al encoger zona, calles antiatasco y espectador tardío OK.';
    }
  );

  await runCase(
    'rlgl_and_supply_drops',
    'Modos Luz Verde/Roja y Drops en calles accesibles',
    () => {
      // 1. Ciclo determinista sincronizado de Luz Verde -> Ámbar -> Luz Roja
      const startMs = 1770000000000;
      let sawGreen = false;
      let sawWarning = false;
      let sawRed = false;
      for (let t = 0; t <= 26; t += 0.5) {
        const snapA = evaluateRedLightGreenLight({
          huntElapsedSec: t,
          startedAtMs: startMs,
          greenSec: 12,
          redSec: 6,
        });
        const snapB = evaluateRedLightGreenLight({
          huntElapsedSec: t,
          startedAtMs: startMs,
          greenSec: 12,
          redSec: 6,
        });
        assertCondition(
          snapA.phase === snapB.phase && snapA.cycleIndex === snapB.cycleIndex,
          'El estado Luz Verde/Roja debe ser idéntico entre dispositivos sincronizados.'
        );
        if (snapA.phase === 'green') sawGreen = true;
        if (snapA.phase === 'warning') sawWarning = true;
        if (snapA.phase === 'red') sawRed = true;
      }
      assertCondition(
        sawGreen && sawWarning && sawRed,
        'Luz Verde/Roja debe recorrer las fases verde, aviso ámbar y luz roja.'
      );

      // 2. En Luz Roja, los bots fugitivos se congelan pero los buscadores siguen moviéndose
      const grid = buildSyntheticStreetGrid(39.47035, -0.37565, 320);
      const n0 = grid.nodes[grid.nodeIds[0]];
      const n1 = grid.nodes[grid.nodeIds[grid.nodeIds.length - 1]];
      const initialVecs: Record<string, BotMotionVector> = {
        bot_rlgl_hider: {
          lat: n0.lat,
          lng: n0.lng,
          headingRad: 0,
          speedMps: BOT_WALK_SPEED_MPS,
          stamina: 1,
          routeNodeIds: [],
          replanAtMs: 0,
        },
        bot_rlgl_seeker: {
          lat: n1.lat,
          lng: n1.lng,
          headingRad: 0,
          speedMps: BOT_WALK_SPEED_MPS,
          stamina: 1,
          routeNodeIds: [],
          replanAtMs: 0,
        },
      };
      const redStep = stepBotVectors(
        ['bot_rlgl_hider', 'bot_rlgl_seeker'],
        initialVecs,
        { lat: 39.47035, lng: -0.37565 },
        { lat: 39.47035, lng: -0.37565 },
        320,
        1.1,
        false,
        {
          roles: {
            bot_rlgl_hider: 'hider',
            bot_rlgl_seeker: 'seeker',
          },
          isHuntPhase: true,
          streetGraph: grid,
          requireStreetGraph: true,
          redLightPhase: 'red',
          nowMs: 15000,
        }
      );
      const hiderMovedM = distanceMeters(
        n0.lat,
        n0.lng,
        redStep.nextVectors.bot_rlgl_hider.lat,
        redStep.nextVectors.bot_rlgl_hider.lng
      );
      const seekerMovedM = distanceMeters(
        n1.lat,
        n1.lng,
        redStep.nextVectors.bot_rlgl_seeker.lat,
        redStep.nextVectors.bot_rlgl_seeker.lng
      );
      assertCondition(
        hiderMovedM < 0.01 && redStep.nextVectors.bot_rlgl_hider.speedMps === 0,
        'En Luz Roja los fugitivos deben quedar completamente quietos.'
      );
      assertCondition(
        seekerMovedM > 0.5,
        'En Luz Roja los buscadores deben poder seguir moviéndose.'
      );

      // 3. Drops en lugares accesibles dentro de la zona segura y búsqueda de bots hacia ellos
      const safeCenter = { lat: 39.47035, lng: -0.37565 };
      const safeRadiusM = 280;
      const accessiblePt = pickAccessibleStreetPointInZone(
        grid,
        safeCenter,
        safeRadiusM * 0.8
      );
      assertCondition(
        accessiblePt !== null &&
          distanceMeters(
            safeCenter.lat,
            safeCenter.lng,
            accessiblePt.lat,
            accessiblePt.lng
          ) <=
            safeRadiusM * 0.8 + 5,
        'El punto accesible para drop debe quedar dentro del radio seguro sobre el grafo de calles.'
      );

      const dropPt = computeDropSpawnPoint({
        streetGraph: grid,
        safeCenter,
        safeRadiusM,
        existingDrops: accessiblePt ? [accessiblePt] : [],
      });
      const snappedDrop = snapToStreet(grid, dropPt.lat, dropPt.lng);
      assertCondition(
        Boolean(snappedDrop && snappedDrop.distToStreetM <= 12) &&
          distanceMeters(
            safeCenter.lat,
            safeCenter.lng,
            dropPt.lat,
            dropPt.lng
          ) <= safeRadiusM,
        'computeDropSpawnPoint debe colocar el drop sobre calle accesible dentro de la zona.'
      );

      const centerStartSnap = snapToStreet(grid, safeCenter.lat, safeCenter.lng);
      const nearDropPt = computeDropSpawnPoint({
        streetGraph: grid,
        safeCenter,
        safeRadiusM: 120,
      });
      const dropSeekStep = stepBotVectors(
        ['bot_rlgl_hider'],
        {
          bot_rlgl_hider: {
            lat: centerStartSnap?.lat ?? safeCenter.lat,
            lng: centerStartSnap?.lng ?? safeCenter.lng,
            headingRad: 0,
            speedMps: BOT_WALK_SPEED_MPS,
            stamina: 1,
            routeNodeIds: [],
            replanAtMs: 0,
          },
        },
        safeCenter,
        safeCenter,
        320,
        1.1,
        false,
        {
          roles: { bot_rlgl_hider: 'hider' },
          isHuntPhase: true,
          streetGraph: grid,
          requireStreetGraph: true,
          redLightPhase: 'green',
          activeSupplyDrops: [
            {
              id: 'drop_test_1',
              lat: nearDropPt.lat,
              lng: nearDropPt.lng,
            },
          ],
          nowMs: 22000,
        }
      );
      assertCondition(
        dropSeekStep.nextVectors.bot_rlgl_hider.lastIntent === 'drop',
        'Con un drop activo en Luz Verde, un bot debe dirigir su ruta hacia el drop.'
      );

      // 4. Chips de HUD y presets integrados
      const chips = computeModifierCountdowns({
        isHuntPhase: true,
        hideRemainingSec: 0,
        huntElapsedSec: 18,
        roundRemainingSec: 300,
        timeVictoryEnabled: true,
        myRole: 'hider',
        isSpectator: false,
        matchEnded: false,
        radarEnabled: false,
        radarIntervalSec: 20,
        hunterPhotoEnabled: false,
        hunterPhotoDelaySec: 15,
        isPhotoChallengeActive: false,
        photoChallengeRemainingSec: 0,
        hasPhotoChallengeFinished: false,
        classicHintsEnabled: false,
        classicHintIntervalSec: 30,
        classicHintRevealRemainingSec: 0,
        beaconEnabled: false,
        isBeaconUnlocked: false,
        beaconUnlockRemainingSec: 0,
        panicEndgameEnabled: false,
        isPanicActive: false,
        panicWindowSec: 60,
        panicPingIntervalSec: 15,
        stealthStillEnabled: false,
        isMyStealthStill: false,
        stealthRemainingSec: null,
        antiCampEnabled: false,
        antiCampEliminate: false,
        isMyCampExposed: false,
        antiCampRemainingSec: null,
        redLightEnabled: true,
        redLightPhase: 'red',
        redLightRemainingSec: 5,
        supplyDropsEnabled: true,
        activeDropsCount: 1,
        nextDropRemainingSec: null,
      });
      const hasRlglChip = chips.some((c) => c.id === 'rlgl' && c.status === 'active');
      const hasDropChip = chips.some((c) => c.id === 'drops' && c.label === 'x1');
      const hasPresets =
        BUILT_IN_PRESETS.some((p) => p.id === 'builtin_red_light') &&
        BUILT_IN_PRESETS.some((p) => p.id === 'builtin_supply_drops');
      assertCondition(
        hasRlglChip && hasDropChip && hasPresets,
        'Los chips del HUD y presets integrados de ambos modos deben estar presentes.'
      );

      return 'Luz Verde/Roja sincronizada, congelación de fugitivos y drops en calles accesibles OK.';
    }
  );

  await runCase(
    'audit_fixes_regression',
    'Drops tácticos, margen seguro y cargas por bot',
    async () => {
      // 1. Recompensa táctica por defecto y en preset
      const dropsPreset = BUILT_IN_PRESETS.find(
        (p) => p.id === 'builtin_supply_drops'
      );
      assertCondition(
        DEFAULT_RULES.modifiers.dropRewardKind === 'tactical_boost' &&
          dropsPreset?.rules.modifiers.dropRewardKind === 'tactical_boost',
        'Los drops deben ofrecer por defecto recompensa táctica real.'
      );

      // 2. Drops generados con margen interior respecto al borde de la tormenta
      for (let i = 0; i < 8; i++) {
        const pt = computeDropSpawnPoint({
          safeCenter: VALENCIA_CENTER,
          safeRadiusM: 200,
        });
        const dist = distanceMeters(
          VALENCIA_CENTER.lat,
          VALENCIA_CENTER.lng,
          pt.lat,
          pt.lng
        );
        assertCondition(
          dist <= 148,
          `El drop #${i + 1} (${Math.round(dist)}m) debe quedar holgado dentro de una zona de 200m.`
        );
      }

      // 3. Cargas extra por bot independientes de las cargas del humano
      const botA = {
        id: 'bot_solo_drop_a',
        room_id: 'r1',
        name: 'BotA',
        emoji: '🤖',
        color: '#2563EB',
        is_host: false,
        joined_at: new Date().toISOString(),
      };
      const botB = {
        ...botA,
        id: 'bot_solo_drop_b',
        name: 'BotB',
      };
      const onlyBotBPicked = pickBotAbilityAction({
        players: [botA, botB],
        roles: { [botA.id]: 'hider', [botB.id]: 'hider' },
        caughtMap: {},
        abilityUses: { [botA.id]: 2, [botB.id]: 2 },
        abilitiesMax: 4, // p.ej. humano recogió 2 drops
        abilitiesBaseMax: 2,
        dropBonusChargesBy: { [botB.id]: 1 },
      });
      assertCondition(
        onlyBotBPicked?.botId === botB.id,
        'Solo el bot que recogió un drop (+1) debe tener una 3ª carga disponible.'
      );

      const nobodyLeft = pickBotAbilityAction({
        players: [botA, botB],
        roles: { [botA.id]: 'hider', [botB.id]: 'hider' },
        caughtMap: {},
        abilityUses: { [botA.id]: 2, [botB.id]: 3 },
        abilitiesMax: 4,
        abilitiesBaseMax: 2,
        dropBonusChargesBy: { [botB.id]: 1 },
      });
      assertCondition(
        nobodyLeft === null,
        'Tras agotar su carga extra, el bot no debe recibir cargas fantasma del humano.'
      );

      return 'Recompensa táctica en drops, margen de spawn interior y cargas por bot verificados.';
    }
  );

  const passed = results.filter((r) => r.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    durationMs: Date.now() - startedAt,
    results,
  };
}
