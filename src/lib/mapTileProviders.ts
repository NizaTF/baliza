export interface MapTileProvider {
  id: string;
  url: string;
  attribution: string;
  subdomains: string[];
  maxNativeZoom: number;
}

export const MAP_TILE_PROVIDERS: readonly MapTileProvider[] = [
  {
    id: 'osm_de',
    url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap',
    subdomains: [],
    maxNativeZoom: 19,
  },
  {
    id: 'esri_street',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &copy; OpenStreetMap',
    subdomains: [],
    maxNativeZoom: 18,
  },
  {
    id: 'osm_fr',
    url: 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap France',
    subdomains: ['a', 'b', 'c'],
    maxNativeZoom: 19,
  },
  {
    id: 'esri_topo',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &copy; OpenStreetMap',
    subdomains: [],
    maxNativeZoom: 18,
  },
];

let preferredProviderIdx = 0;

export function getPreferredMapTileProviderIdx(): number {
  return preferredProviderIdx;
}

export function setPreferredMapTileProviderIdx(idx: number): void {
  if (idx >= 0 && idx < MAP_TILE_PROVIDERS.length) {
    preferredProviderIdx = idx;
  }
}

export function getPreferredMapTileProvider(): MapTileProvider {
  return MAP_TILE_PROVIDERS[preferredProviderIdx] ?? MAP_TILE_PROVIDERS[0];
}

export function resetPreferredMapTileProvider(): void {
  preferredProviderIdx = 0;
}

export interface TileFailoverState {
  providerIdx: number;
  consecutiveErrors: number;
  lastSwitchAtMs: number;
}

export function stepTileFailoverOnError(
  state: TileFailoverState,
  nowMs: number,
  providerCount = MAP_TILE_PROVIDERS.length
): { nextState: TileFailoverState; switched: boolean } {
  const nextErrors = state.consecutiveErrors + 1;
  if (
    nextErrors >= 3 &&
    providerCount > 1 &&
    nowMs - state.lastSwitchAtMs >= 1000
  ) {
    return {
      switched: true,
      nextState: {
        providerIdx: (state.providerIdx + 1) % providerCount,
        consecutiveErrors: 0,
        lastSwitchAtMs: nowMs,
      },
    };
  }
  return {
    switched: false,
    nextState: {
      ...state,
      consecutiveErrors: nextErrors,
    },
  };
}

export function stepTileFailoverOnStall(
  state: TileFailoverState,
  nowMs: number,
  providerCount = MAP_TILE_PROVIDERS.length
): { nextState: TileFailoverState; switched: boolean } {
  if (providerCount <= 1 || nowMs - state.lastSwitchAtMs < 1500) {
    return { switched: false, nextState: state };
  }
  return {
    switched: true,
    nextState: {
      providerIdx: (state.providerIdx + 1) % providerCount,
      consecutiveErrors: 0,
      lastSwitchAtMs: nowMs,
    },
  };
}
