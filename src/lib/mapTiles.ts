import L from 'leaflet';

export interface MapTileProvider {
  id: string;
  url: string;
  attribution: string;
  subdomains: string[];
  maxNativeZoom: number;
}

export const MAP_TILE_PROVIDERS: readonly MapTileProvider[] = [
  {
    id: 'carto_voyager',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: ['a', 'b', 'c', 'd'],
    maxNativeZoom: 19,
  },
  {
    id: 'osm_standard',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap',
    subdomains: ['a', 'b', 'c'],
    maxNativeZoom: 19,
  },
  {
    id: 'carto_light',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
    subdomains: ['a', 'b', 'c', 'd'],
    maxNativeZoom: 19,
  },
  {
    id: 'esri_street',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri &copy; OpenStreetMap',
    subdomains: [],
    maxNativeZoom: 18,
  },
];

let preferredProviderIdx = 0;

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

export interface ResilientTileLayerController {
  forceRefresh: () => void;
  setStyle: () => void;
  getProviderId: () => string;
  cleanup: () => void;
}

/**
 * Adjunta una capa de tiles a Leaflet con respaldo automático entre proveedores,
 * tolerancia a fallos de red/iframe (`referrerPolicy: 'no-referrer'`), precarga de bordes
 * (`keepBuffer: 4`) y recuperación automática al recuperar pestaña o conexión.
 */
export function attachResilientTileLayer(
  map: L.Map
): ResilientTileLayerController {
  let disposed = false;
  let state: TileFailoverState = {
    providerIdx: preferredProviderIdx,
    consecutiveErrors: 0,
    lastSwitchAtMs: 0,
  };
  let lastTileSuccessMs = 0;
  let currentLayer: L.TileLayer | null = null;
  let retryTimerId: number | null = null;

  const buildLayer = (provider: MapTileProvider): L.TileLayer => {
    const options: L.TileLayerOptions & { referrerPolicy?: string } = {
      attribution: provider.attribution,
      maxZoom: 20,
      maxNativeZoom: provider.maxNativeZoom,
      keepBuffer: 4,
      updateWhenIdle: false,
      updateWhenZooming: false,
      referrerPolicy: 'no-referrer',
    };
    if (provider.subdomains.length > 0) {
      options.subdomains = provider.subdomains;
    }
    return L.tileLayer(provider.url, options);
  };

  const mountProvider = (idx: number) => {
    if (disposed) return;
    if (currentLayer) {
      currentLayer.off();
      map.removeLayer(currentLayer);
      currentLayer = null;
    }
    const provider = MAP_TILE_PROVIDERS[idx] ?? MAP_TILE_PROVIDERS[0];
    const layer = buildLayer(provider);

    layer.on('tileload', () => {
      if (disposed || currentLayer !== layer) return;
      state = { ...state, consecutiveErrors: 0 };
      lastTileSuccessMs = Date.now();
    });

    layer.on('tileerror', () => {
      if (disposed || currentLayer !== layer) return;
      const now = Date.now();
      const { nextState, switched } = stepTileFailoverOnError(state, now);
      state = nextState;
      if (switched) {
        preferredProviderIdx = state.providerIdx;
        mountProvider(state.providerIdx);
      } else if (retryTimerId === null && lastTileSuccessMs === 0) {
        retryTimerId = window.setTimeout(() => {
          retryTimerId = null;
          if (disposed || !currentLayer) return;
          if (lastTileSuccessMs === 0 && state.consecutiveErrors > 0) {
            map.invalidateSize({ animate: false, pan: false });
            currentLayer.redraw();
          }
        }, 2400);
      }
    });

    layer.addTo(map);
    // Asegurar que la capa de mapa quede siempre por debajo de overlays vectoriales
    layer.bringToBack();
    currentLayer = layer;
  };

  mountProvider(state.providerIdx);

  const forceRefresh = () => {
    if (disposed) return;
    map.invalidateSize({ animate: false, pan: false });
    if (currentLayer) {
      currentLayer.redraw();
    } else {
      mountProvider(state.providerIdx);
    }
  };

  const handleWake = () => {
    if (disposed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    window.setTimeout(() => {
      if (disposed) return;
      map.invalidateSize({ animate: false, pan: false });
      if (state.consecutiveErrors > 0 || lastTileSuccessMs === 0) {
        mountProvider(state.providerIdx);
      } else {
        currentLayer?.redraw();
      }
    }, 120);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleWake);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleWake);
  }

  return {
    forceRefresh,
    setStyle: () => {
      forceRefresh();
    },
    getProviderId: () =>
      (MAP_TILE_PROVIDERS[state.providerIdx] ?? MAP_TILE_PROVIDERS[0]).id,
    cleanup: () => {
      disposed = true;
      if (retryTimerId !== null) {
        window.clearTimeout(retryTimerId);
        retryTimerId = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleWake);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleWake);
      }
      if (currentLayer) {
        currentLayer.off();
        try {
          map.removeLayer(currentLayer);
        } catch {
          // El mapa ya se desmontó
        }
        currentLayer = null;
      }
    },
  };
}
