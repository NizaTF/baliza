import L from 'leaflet';
import {
  getPreferredMapTileProvider,
  getPreferredMapTileProviderIdx,
  MAP_TILE_PROVIDERS,
  MapTileProvider,
  resetPreferredMapTileProvider,
  setPreferredMapTileProviderIdx,
  stepTileFailoverOnError,
  stepTileFailoverOnStall,
  TileFailoverState,
} from './mapTileProviders';

export {
  getPreferredMapTileProvider,
  MAP_TILE_PROVIDERS,
  resetPreferredMapTileProvider,
  stepTileFailoverOnError,
  stepTileFailoverOnStall,
};
export type { MapTileProvider, TileFailoverState };

export interface ResilientTileLayerController {
  forceRefresh: (hard?: boolean) => void;
  setStyle: () => void;
  getProviderId: () => string;
  cleanup: () => void;
}

/**
 * Adjunta una capa de tiles a Leaflet con respaldo automático entre proveedores,
 * detección de bloqueos silenciosos (watchdog sin `tileerror`), preservación de tiles ya cargados
 * al redimensionar o rotar y recuperación ante errores tras cualquier zoom o desplazamiento.
 */
export function attachResilientTileLayer(
  map: L.Map
): ResilientTileLayerController {
  let disposed = false;
  let state: TileFailoverState = {
    providerIdx: getPreferredMapTileProviderIdx(),
    consecutiveErrors: 0,
    lastSwitchAtMs: 0,
  };
  let loadedInLayer = 0;
  let mountedAtMs = Date.now();
  let currentLayer: L.TileLayer | null = null;
  let retryTimerId: number | null = null;
  let stallTimerId: number | null = null;
  let wakeTimerId: number | null = null;

  const clearTimers = () => {
    if (retryTimerId !== null) {
      window.clearTimeout(retryTimerId);
      retryTimerId = null;
    }
    if (stallTimerId !== null) {
      window.clearTimeout(stallTimerId);
      stallTimerId = null;
    }
    if (wakeTimerId !== null) {
      window.clearTimeout(wakeTimerId);
      wakeTimerId = null;
    }
  };

  const hasBrokenTiles = (): boolean => {
    try {
      const container = map.getContainer();
      if (!container) return false;
      const imgs = Array.from(
        container.querySelectorAll<HTMLImageElement>('img.leaflet-tile')
      );
      if (imgs.length === 0) {
        return Date.now() - mountedAtMs > 2400;
      }
      const brokenImgs = imgs.filter(
        (img) => img.complete && img.naturalWidth === 0
      );
      const loadedImgs = imgs.filter(
        (img) => img.complete && img.naturalWidth > 0
      );
      if (brokenImgs.length > 0 && brokenImgs.length >= Math.max(1, loadedImgs.length)) {
        return true;
      }
      return loadedImgs.length === 0 && Date.now() - mountedAtMs > 2400;
    } catch {
      return false;
    }
  };

  const buildLayer = (provider: MapTileProvider): L.TileLayer => {
    const options: L.TileLayerOptions = {
      attribution: provider.attribution,
      maxZoom: 20,
      maxNativeZoom: provider.maxNativeZoom,
      keepBuffer: 4,
      updateWhenIdle: false,
      updateWhenZooming: false,
    };
    if (provider.subdomains.length > 0) {
      options.subdomains = provider.subdomains;
    }
    return L.tileLayer(provider.url, options);
  };

  const scheduleStallWatchdog = (expectedLayer: L.TileLayer) => {
    if (stallTimerId !== null) {
      window.clearTimeout(stallTimerId);
    }
    stallTimerId = window.setTimeout(() => {
      stallTimerId = null;
      if (disposed || currentLayer !== expectedLayer) return;
      if (loadedInLayer > 0) return;
      const size = map.getSize();
      if (size.x <= 0 || size.y <= 0) {
        map.invalidateSize({ animate: false, pan: false });
        scheduleStallWatchdog(expectedLayer);
        return;
      }
      const { nextState, switched } = stepTileFailoverOnStall(
        state,
        Date.now()
      );
      if (switched) {
        state = nextState;
        setPreferredMapTileProviderIdx(state.providerIdx);
        mountProvider(state.providerIdx);
      }
    }, 3400);
  };

  const mountProvider = (idx: number) => {
    if (disposed) return;
    if (retryTimerId !== null) {
      window.clearTimeout(retryTimerId);
      retryTimerId = null;
    }
    if (stallTimerId !== null) {
      window.clearTimeout(stallTimerId);
      stallTimerId = null;
    }
    if (currentLayer) {
      currentLayer.off();
      try {
        map.removeLayer(currentLayer);
      } catch {
        // Ignorar si ya fue removida
      }
      currentLayer = null;
    }
    loadedInLayer = 0;
    mountedAtMs = Date.now();

    const provider = MAP_TILE_PROVIDERS[idx] ?? MAP_TILE_PROVIDERS[0];
    const layer = buildLayer(provider);

    layer.on('tileload', () => {
      if (disposed || currentLayer !== layer) return;
      loadedInLayer++;
      state = { ...state, consecutiveErrors: 0 };
      if (stallTimerId !== null) {
        window.clearTimeout(stallTimerId);
        stallTimerId = null;
      }
    });

    layer.on('tileerror', () => {
      if (disposed || currentLayer !== layer) return;
      const now = Date.now();
      const { nextState, switched } = stepTileFailoverOnError(state, now);
      state = nextState;
      if (switched) {
        setPreferredMapTileProviderIdx(state.providerIdx);
        mountProvider(state.providerIdx);
      } else if (retryTimerId === null) {
        retryTimerId = window.setTimeout(() => {
          retryTimerId = null;
          if (disposed || currentLayer !== layer) return;
          if (state.consecutiveErrors > 0 && hasBrokenTiles()) {
            const stallRes = stepTileFailoverOnStall(state, Date.now());
            if (stallRes.switched) {
              state = stallRes.nextState;
              setPreferredMapTileProviderIdx(state.providerIdx);
              mountProvider(state.providerIdx);
            } else {
              map.invalidateSize({ animate: false, pan: false });
              layer.redraw();
            }
          }
        }, 2000);
      }
    });

    layer.addTo(map);
    layer.bringToBack();
    currentLayer = layer;
    scheduleStallWatchdog(layer);
  };

  mountProvider(state.providerIdx);

  const forceRefresh = (hard = false) => {
    if (disposed) return;
    map.invalidateSize({ animate: false, pan: false });
    if (!currentLayer || !map.hasLayer(currentLayer)) {
      mountProvider(state.providerIdx);
      return;
    }
    const elapsedSinceMount = Date.now() - mountedAtMs;
    const needsRepair =
      hard ||
      state.consecutiveErrors > 0 ||
      (loadedInLayer === 0 && elapsedSinceMount > 2400) ||
      hasBrokenTiles();

    if (needsRepair) {
      if (state.consecutiveErrors >= 2 || (loadedInLayer === 0 && elapsedSinceMount > 3200)) {
        const res = stepTileFailoverOnStall(state, Date.now());
        if (res.switched) {
          state = res.nextState;
          setPreferredMapTileProviderIdx(state.providerIdx);
          mountProvider(state.providerIdx);
          return;
        }
      }
      currentLayer.redraw();
    }
  };

  const handleViewportSettled = () => {
    if (disposed || !currentLayer) return;
    if (state.consecutiveErrors > 0 || (loadedInLayer === 0 && Date.now() - mountedAtMs > 2600)) {
      scheduleStallWatchdog(currentLayer);
    }
  };

  const handleWake = () => {
    if (disposed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return;
    }
    if (wakeTimerId !== null) {
      window.clearTimeout(wakeTimerId);
    }
    wakeTimerId = window.setTimeout(() => {
      wakeTimerId = null;
      if (disposed) return;
      map.invalidateSize({ animate: false, pan: false });
      if (!currentLayer || !map.hasLayer(currentLayer)) {
        mountProvider(state.providerIdx);
        return;
      }
      const elapsedSinceMount = Date.now() - mountedAtMs;
      if (
        state.consecutiveErrors > 0 ||
        (loadedInLayer === 0 && elapsedSinceMount > 2400) ||
        hasBrokenTiles()
      ) {
        mountProvider(state.providerIdx);
      }
    }, 140);
  };

  map.on('moveend zoomend', handleViewportSettled);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleWake);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleWake);
  }

  return {
    forceRefresh,
    setStyle: () => {
      forceRefresh(false);
    },
    getProviderId: () =>
      (MAP_TILE_PROVIDERS[state.providerIdx] ?? MAP_TILE_PROVIDERS[0]).id,
    cleanup: () => {
      disposed = true;
      clearTimers();
      map.off('moveend zoomend', handleViewportSettled);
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
