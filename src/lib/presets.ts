import { DEFAULT_RULES, RoomRules } from '../types/game';
import { safeLocalGet, safeLocalSet } from './safeStorage';
import { generateRandomZones, VALENCIA_CENTER } from './zones';

export interface RulePreset {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  rules: RoomRules;
}

const CUSTOM_PRESETS_KEY = 'baliza_custom_presets_v1';

export const BUILT_IN_PRESETS: RulePreset[] = [
  {
    id: 'builtin_express',
    name: '⚡ Express 5 min',
    description: 'Ronda frenética con escuadra fugitiva visible entre sí, termómetro y baliza temprana.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 5,
      hideTimeSec: 20,
      stormGraceSec: 20,
      hidersCanSeeHiders: true,
      zonesConfig: {
        mode: 'random',
        zones: generateRandomZones({
          anchorLat: VALENCIA_CENTER.lat,
          anchorLng: VALENCIA_CENTER.lng,
          count: 3,
          initialRadius: 420,
          defaultWaitSec: 55,
          defaultShrinkSec: 30,
        }),
      },
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        radarEnabled: true,
        radarIntervalSec: 15,
        radarRangeM: 220,
        hotColdEnabled: true,
        hotColdNearM: 35,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_infection_night',
    name: '🧟 Noche de Infección',
    description: 'Cada fugitivo cazado se infecta con Pulso Fantasma: si corres, te delatas.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 10,
      hideTimeSec: 25,
      stormGraceSec: 25,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        infectionModeEnabled: true,
        fogEnabled: true,
        fogRadiusM: 75,
        radarEnabled: true,
        radarIntervalSec: 20,
        radarRangeM: 280,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_contracts',
    name: '🌡️ Depredador Térmico',
    description: 'Caza por objetivos con radar térmico pulsante, rastro y paso sigiloso.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 12,
      hideTimeSec: 30,
      stormGraceSec: 25,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        contractHuntEnabled: true,
        hotColdEnabled: true,
        hotColdNearM: 40,
        trailEnabled: true,
        trailDurationSec: 75,
        stealthStillEnabled: true,
        stealthStillDelaySec: 4,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_no_stop',
    name: '🏃 Sin Frenos (Turbo)',
    description: 'Anti-camper mortal a 12 s: prohíbe parar y activa el sensor térmico en equipo.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 8,
      hideTimeSec: 15,
      stormGraceSec: 15,
      hidersCanSeeHiders: true,
      zonesConfig: {
        mode: 'random',
        zones: generateRandomZones({
          anchorLat: VALENCIA_CENTER.lat,
          anchorLng: VALENCIA_CENTER.lng,
          count: 4,
          initialRadius: 480,
          defaultWaitSec: 45,
          defaultShrinkSec: 25,
        }),
      },
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        antiCampEnabled: true,
        antiCampEliminate: true,
        antiCampLimitSec: 12,
        antiCampRadiusM: 15,
        mustMove: true,
        hotColdEnabled: true,
        hotColdNearM: 35,
        abilitiesEnabled: false,
        radarEnabled: true,
        radarIntervalSec: 20,
        radarRangeM: 280,
      },
    },
  },
  {
    id: 'builtin_blackout',
    name: '⚡ Pulso Fantasma',
    description: 'Solo detectas pasos cercanos (45 m) o a quien esprinte. Si caminas lento eres sombra.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 10,
      hideTimeSec: 25,
      stormGraceSec: 20,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        fogEnabled: true,
        fogRadiusM: 45,
        stealthStillEnabled: true,
        stealthStillDelaySec: 4,
        trailEnabled: true,
        trailDurationSec: 45,
        radarEnabled: false,
        hotColdEnabled: false,
        classicModeEnabled: false,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_paparazzi',
    name: '📸 Blitz Fotográfico',
    description: 'Foto al buscador con +15 s de revisión, recta final caótica y sensor de calor.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 10,
      hideTimeSec: 20,
      stormGraceSec: 15,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        hunterPhotoEnabled: true,
        hunterPhotoWindowSec: 35,
        hunterPhotoDelaySec: 12,
        hotColdEnabled: true,
        hotColdNearM: 35,
        panicEndgameEnabled: true,
        panicWindowSec: 45,
        panicPingIntervalSec: 10,
        beaconHoldSec: 8,
        beaconRadiusM: 22,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_pandemic_zero',
    name: '☣️ Pandemia Cero',
    description: 'Un único Paciente Cero contra supervivientes coordinados que se ven en el mapa.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 12,
      seekersCount: 1,
      roleAssignment: 'random',
      hideTimeSec: 20,
      stormGraceSec: 20,
      hidersCanSeeHiders: true,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        infectionModeEnabled: true,
        contractHuntEnabled: true,
        trailEnabled: true,
        trailDurationSec: 120,
        radarEnabled: true,
        radarIntervalSec: 25,
        radarRangeM: 320,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_stealth_ops',
    name: '🥷 Operación Sigilo',
    description: 'Muévete a paso sigiloso para borrar tu señal, lee pistas clásicas y conquista la Baliza.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 11,
      hideTimeSec: 25,
      stormGraceSec: 25,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        stealthStillEnabled: true,
        stealthStillDelaySec: 4,
        fogEnabled: true,
        fogRadiusM: 65,
        classicModeEnabled: true,
        classicHintIntervalSec: 25,
        classicHintsIncludeSeeker: false,
        hotColdEnabled: true,
        hotColdNearM: 30,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_radio_ops',
    name: '📻 Frecuencia Táctica',
    description:
      'Modo Radio por equipos: audio nítido de cerca y con estática realista al alejarse.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 11,
      hideTimeSec: 25,
      stormGraceSec: 25,
      hidersCanSeeHiders: true,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        radioModeEnabled: true,
        radioAudience: 'team',
        radioClearRangeM: 45,
        radioMaxRangeM: 220,
        radarEnabled: true,
        radarIntervalSec: 20,
        radarRangeM: 260,
        hotColdEnabled: true,
        hotColdNearM: 35,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_red_light',
    name: '🚦 Luz Verde, Luz Roja',
    description:
      'Los fugitivos pueden moverse en Luz Verde pero deben congelarse al instante en Luz Roja.',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 9,
      hideTimeSec: 20,
      stormGraceSec: 20,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        redLightGreenLightEnabled: true,
        rlglGreenSec: 13,
        rlglRedSec: 6,
        rlglEliminate: true,
        radarEnabled: true,
        radarIntervalSec: 25,
        radarRangeM: 280,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
  {
    id: 'builtin_supply_drops',
    name: '📦 Suministros Urbanos',
    description:
      'Cajas tácticas caen en calles accesibles dentro de la zona segura (+1 habilidad y ventaja de rol).',
    builtIn: true,
    rules: {
      ...structuredClone(DEFAULT_RULES),
      roundDuration: 11,
      hideTimeSec: 25,
      stormGraceSec: 25,
      hidersCanSeeHiders: true,
      modifiers: {
        ...structuredClone(DEFAULT_RULES.modifiers),
        supplyDropsEnabled: true,
        dropIntervalSec: 40,
        dropMaxActive: 2,
        dropPickupRadiusM: 22,
        dropRewardKind: 'tactical_boost',
        hotColdEnabled: true,
        hotColdNearM: 35,
        abilitiesEnabled: true,
        abilitiesPerPlayer: 2,
      },
    },
  },
];

export function loadCustomPresets(): RulePreset[] {
  try {
    const raw = safeLocalGet(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RulePreset =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Boolean(item.rules && typeof item.rules === 'object')
    );
  } catch {
    return [];
  }
}

export function saveCustomPreset(name: string, rules: RoomRules): RulePreset[] {
  const cleanName = name.trim().slice(0, 32) || 'Mi preset';
  const sanitizedRules: RoomRules = {
    ...structuredClone(rules),
    matchState: null,
    lobbyCountdown: null,
    roomLocked: false,
    playerCosmetics: undefined,
  };
  const current = loadCustomPresets();
  const next: RulePreset[] = [
    {
      id: `custom_${Date.now()}`,
      name: cleanName,
      description: `${sanitizedRules.roundDuration} min · ${
        sanitizedRules.modifiers.infectionModeEnabled
          ? 'Infección'
          : sanitizedRules.modifiers.contractHuntEnabled
          ? 'Contratos'
          : 'Clásico'
      }`,
      builtIn: false,
      rules: sanitizedRules,
    },
    ...current,
  ].slice(0, 12);
  safeLocalSet(CUSTOM_PRESETS_KEY, JSON.stringify(next));
  return next;
}

export function deleteCustomPreset(id: string): RulePreset[] {
  const next = loadCustomPresets().filter((p) => p.id !== id);
  safeLocalSet(CUSTOM_PRESETS_KEY, JSON.stringify(next));
  return next;
}

export function replaceCustomPresets(presets: RulePreset[]): RulePreset[] {
  const sanitized = presets
    .filter(
      (item): item is RulePreset =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Boolean(item.rules && typeof item.rules === 'object')
    )
    .slice(0, 12)
    .map((item) => ({
      ...item,
      builtIn: false,
      rules: {
        ...structuredClone(item.rules),
        matchState: null,
        lobbyCountdown: null,
        roomLocked: false,
        playerCosmetics: undefined,
      },
    }));
  safeLocalSet(CUSTOM_PRESETS_KEY, JSON.stringify(sanitized));
  return sanitized;
}
