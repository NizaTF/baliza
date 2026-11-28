import { safeLocalGet, safeLocalSet, safeSessionGet, safeSessionSet } from './safeStorage';

const LAST_GPS_STORAGE_KEY = 'baliza_last_gps_v1';
const LAST_GPS_TTL_MS = 30 * 60 * 1000;

export interface CachedGpsPos {
  lat: number;
  lng: number;
  accuracy: number;
  atMs: number;
}

export type GeolocationFailureCode =
  | 'unsupported'
  | 'denied'
  | 'unavailable'
  | 'timeout';

export interface GeolocationFailure {
  code: GeolocationFailureCode;
  message: string;
  rawCode?: number;
}

let inMemoryLastGps: CachedGpsPos | null = null;

export function isGeolocationSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.geolocation);
}

export function recordLastKnownGpsPos(
  lat: number,
  lng: number,
  accuracy: number
): void {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const entry: CachedGpsPos = {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    accuracy: Number.isFinite(accuracy) ? Math.max(1, Math.round(accuracy)) : 25,
    atMs: Date.now(),
  };
  inMemoryLastGps = entry;
  const serialized = JSON.stringify(entry);
  safeSessionSet(LAST_GPS_STORAGE_KEY, serialized);
  safeLocalSet(LAST_GPS_STORAGE_KEY, serialized);
}

export function getLastKnownGpsPos(maxAgeMs = LAST_GPS_TTL_MS): CachedGpsPos | null {
  const now = Date.now();
  if (inMemoryLastGps && now - inMemoryLastGps.atMs <= maxAgeMs) {
    return inMemoryLastGps;
  }
  const raw = safeSessionGet(LAST_GPS_STORAGE_KEY) || safeLocalGet(LAST_GPS_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedGpsPos>;
    if (
      typeof parsed.lat === 'number' &&
      typeof parsed.lng === 'number' &&
      typeof parsed.atMs === 'number' &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      now - parsed.atMs <= maxAgeMs
    ) {
      const entry: CachedGpsPos = {
        lat: parsed.lat,
        lng: parsed.lng,
        accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : 25,
        atMs: parsed.atMs,
      };
      inMemoryLastGps = entry;
      return entry;
    }
  } catch {
    // Ignore malformed cache
  }
  return null;
}

export function mapGeolocationError(err?: GeolocationPositionError | null): GeolocationFailure {
  if (!isGeolocationSupported()) {
    return {
      code: 'unsupported',
      message: 'Tu navegador no admite GPS en vivo.',
    };
  }
  const rawCode = err?.code;
  if (rawCode === 1) {
    return {
      code: 'denied',
      rawCode,
      message: 'Permiso de ubicación denegado. Actívalo en los ajustes del navegador.',
    };
  }
  if (rawCode === 2) {
    return {
      code: 'unavailable',
      rawCode,
      message: 'Activa la ubicación/GPS del dispositivo para localizar tu posición.',
    };
  }
  return {
    code: 'timeout',
    rawCode,
    message: 'El GPS tarda en responder. Pulsa reintentar o muévete a un espacio abierto.',
  };
}

function getCurrentPositionOnce(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!isGeolocationSupported()) {
      reject(mapGeolocationError(null));
      return;
    }
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          recordLastKnownGpsPos(
            pos.coords.latitude,
            pos.coords.longitude,
            pos.coords.accuracy
          );
          resolve(pos);
        },
        (err) => {
          reject(err);
        },
        options
      );
    } catch {
      reject(mapGeolocationError(null));
    }
  });
}

/**
 * Obtiene la posición GPS actual intentando primero alta precisión y haciendo fallback
 * automático a ubicación estándar/Wi-Fi si el satélite tarda o falla.
 */
export async function getReliableCurrentPosition(options?: {
  highAccuracyTimeoutMs?: number;
  fallbackTimeoutMs?: number;
  maximumAgeMs?: number;
}): Promise<GeolocationPosition> {
  if (!isGeolocationSupported()) {
    throw mapGeolocationError(null);
  }

  const highTimeout = options?.highAccuracyTimeoutMs ?? 5500;
  const fallbackTimeout = options?.fallbackTimeoutMs ?? 8000;
  const maxAge = options?.maximumAgeMs ?? 12000;

  try {
    return await getCurrentPositionOnce({
      enableHighAccuracy: true,
      timeout: highTimeout,
      maximumAge: maxAge,
    });
  } catch (err) {
    const posErr = err as GeolocationPositionError | GeolocationFailure | undefined;
    if (posErr && 'code' in posErr && (posErr.code === 1 || posErr.code === 'denied')) {
      throw mapGeolocationError(posErr as GeolocationPositionError);
    }

    try {
      return await getCurrentPositionOnce({
        enableHighAccuracy: false,
        timeout: fallbackTimeout,
        maximumAge: Math.max(maxAge, 60000),
      });
    } catch (fallbackErr) {
      const fErr = fallbackErr as GeolocationPositionError | GeolocationFailure | undefined;
      if (fErr && typeof (fErr as GeolocationFailure).code === 'string') {
        throw fErr;
      }
      throw mapGeolocationError(fErr as GeolocationPositionError);
    }
  }
}

/**
 * Suscribe un seguimiento GPS resiliente:
 * - Arranca watchPosition en alta precisión + lectura inicial inmediata con fallback.
 * - Si el GPS de alta precisión da timeout/unavailable (común en interiores o PC),
 *   activa automáticamente un watchPosition estándar para no dejar al jugador sin señal.
 * - Solo notifica error si el permiso está denegado o ambos modos fallan sin lectura reciente.
 */
export function watchReliablePosition(
  onFix: (pos: GeolocationPosition) => void,
  onError: (err: GeolocationFailure) => void
): () => void {
  if (!isGeolocationSupported()) {
    onError(mapGeolocationError(null));
    return () => {};
  }

  let disposed = false;
  let highWatchId: number | null = null;
  let fallbackWatchId: number | null = null;
  let lastHighAccFixAt = 0;
  let lastAnyFixAt = 0;
  let consecutiveFailures = 0;

  const handleFix = (pos: GeolocationPosition, isHighAccSource: boolean) => {
    if (disposed) return;
    const now = Date.now();
    const acc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 50;

    if (isHighAccSource && acc <= 45) {
      lastHighAccFixAt = now;
    } else if (!isHighAccSource && now - lastHighAccFixAt < 7000 && acc > 50) {
      // No degradar una señal GPS nítida reciente con un ping Wi-Fi más impreciso
      return;
    }

    lastAnyFixAt = now;
    consecutiveFailures = 0;
    recordLastKnownGpsPos(
      pos.coords.latitude,
      pos.coords.longitude,
      pos.coords.accuracy
    );
    onFix(pos);
  };

  const ensureFallbackWatch = () => {
    if (disposed || fallbackWatchId !== null) return;
    try {
      fallbackWatchId = navigator.geolocation.watchPosition(
        (pos) => handleFix(pos, false),
        (err) => {
          if (disposed) return;
          if (err.code === 1) {
            onError(mapGeolocationError(err));
            return;
          }
          consecutiveFailures += 1;
          const stale = Date.now() - lastAnyFixAt > 20000;
          if (consecutiveFailures >= 2 && (lastAnyFixAt === 0 || stale)) {
            onError(mapGeolocationError(err));
          }
        },
        {
          enableHighAccuracy: false,
          maximumAge: 25000,
          timeout: 15000,
        }
      );
    } catch {
      // Ignore fallback watch failure
    }
  };

  try {
    highWatchId = navigator.geolocation.watchPosition(
      (pos) => handleFix(pos, true),
      (err) => {
        if (disposed) return;
        if (err.code === 1) {
          onError(mapGeolocationError(err));
          return;
        }
        // Activar seguimiento estándar de respaldo ante timeout o baja señal satelital
        ensureFallbackWatch();
        consecutiveFailures += 1;
        const stale = Date.now() - lastAnyFixAt > 20000;
        if (consecutiveFailures >= 2 && (lastAnyFixAt === 0 || stale)) {
          onError(mapGeolocationError(err));
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 12000,
      }
    );
  } catch {
    ensureFallbackWatch();
  }

  // Lectura rápida inicial para mostrar el punto cuanto antes sin esperar al ciclo de watchPosition
  void getReliableCurrentPosition({
    highAccuracyTimeoutMs: 4200,
    fallbackTimeoutMs: 7000,
    maximumAgeMs: 25000,
  })
    .then((pos) => handleFix(pos, pos.coords.accuracy <= 45))
    .catch((err: unknown) => {
      if (disposed) return;
      const failure =
        err && typeof (err as GeolocationFailure).code === 'string'
          ? (err as GeolocationFailure)
          : mapGeolocationError(err as GeolocationPositionError);
      if (failure.code === 'denied') {
        onError(failure);
      } else {
        ensureFallbackWatch();
        if (lastAnyFixAt === 0) {
          onError(failure);
        }
      }
    });

  return () => {
    disposed = true;
    if (highWatchId !== null) {
      navigator.geolocation.clearWatch(highWatchId);
    }
    if (fallbackWatchId !== null) {
      navigator.geolocation.clearWatch(fallbackWatchId);
    }
  };
}
