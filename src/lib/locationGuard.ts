import { LocationGuardStatus } from '../types/game';
import {
  GeolocationFailure,
  getReliableCurrentPosition,
  isGeolocationSupported,
} from './geolocation';

let lastObservedLiveFixAtMs = 0;
const guardActiveCallbacks = new Set<() => void>();

export function notifyLocationGuardActive(): void {
  lastObservedLiveFixAtMs = Date.now();
  guardActiveCallbacks.forEach((cb) => cb());
}

/**
 * Comprueba en tiempo real si la ubicación / GPS del dispositivo está activa y permitida.
 */
export async function checkLocationAvailability(): Promise<LocationGuardStatus> {
  if (!isGeolocationSupported()) {
    return 'unsupported';
  }

  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    try {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      if (perm.state === 'denied') {
        return 'disabled';
      }
    } catch {
      // Algunos navegadores (como Safari) pueden fallar en permissions.query
    }
  }

  try {
    await getReliableCurrentPosition({
      highAccuracyTimeoutMs: 4500,
      fallbackTimeoutMs: 5500,
      maximumAgeMs: 20000,
    });
    lastObservedLiveFixAtMs = Date.now();
    return 'active';
  } catch {
    return 'disabled';
  }
}

/**
 * Suscribe un monitor continuo al estado de la ubicación/GPS del dispositivo.
 * Usa fallback de precisión estándar y respeta lecturas recientes del watchPosition activo
 * para evitar falsos positivos en interiores o dispositivos sin chip GPS dedicado.
 */
export function subscribeLocationGuard(
  onStatusChange: (status: LocationGuardStatus) => void
): () => void {
  if (!isGeolocationSupported()) {
    onStatusChange('unsupported');
    return () => {};
  }

  let disposed = false;
  let lastStatus: LocationGuardStatus | null = null;
  let consecutiveFailures = 0;
  let hasHadActiveFix = lastObservedLiveFixAtMs > 0;
  let permStatus: PermissionStatus | null = null;
  let inFlight = false;

  const emit = (next: LocationGuardStatus) => {
    if (disposed || next === lastStatus) return;
    lastStatus = next;
    onStatusChange(next);
  };

  const handleExternalActive = () => {
    if (disposed) return;
    consecutiveFailures = 0;
    hasHadActiveFix = true;
    emit('active');
  };
  guardActiveCallbacks.add(handleExternalActive);

  const probe = () => {
    if (disposed || inFlight) return;
    if (permStatus && permStatus.state === 'denied') {
      consecutiveFailures = 3;
      emit('disabled');
      return;
    }

    // Si MatchScreen ya recibió un fix GPS reciente, no duplicar peticiones al hardware
    if (Date.now() - lastObservedLiveFixAtMs < 6500) {
      consecutiveFailures = 0;
      hasHadActiveFix = true;
      emit('active');
      return;
    }

    inFlight = true;
    void getReliableCurrentPosition({
      highAccuracyTimeoutMs: 4200,
      fallbackTimeoutMs: 5500,
      maximumAgeMs: 20000,
    })
      .then(() => {
        inFlight = false;
        consecutiveFailures = 0;
        hasHadActiveFix = true;
        lastObservedLiveFixAtMs = Date.now();
        emit('active');
      })
      .catch((err: unknown) => {
        inFlight = false;
        const failure = err as Partial<GeolocationFailure> | undefined;
        if (failure?.code === 'denied') {
          consecutiveFailures = 3;
          emit('disabled');
          return;
        }

        consecutiveFailures += 1;
        const threshold =
          permStatus?.state === 'granted' && failure?.code === 'timeout' ? 3 : 2;
        if (
          consecutiveFailures >= threshold ||
          (!hasHadActiveFix && failure?.code === 'unavailable')
        ) {
          emit('disabled');
        }
      });
  };

  if (navigator.permissions && typeof navigator.permissions.query === 'function') {
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (disposed) return;
        permStatus = status;
        if (status.state === 'denied') {
          emit('disabled');
        } else {
          probe();
        }
        status.onchange = () => {
          if (disposed) return;
          if (status.state === 'denied') {
            consecutiveFailures = 3;
            emit('disabled');
          } else {
            consecutiveFailures = 0;
            probe();
          }
        };
      })
      .catch(() => {
        probe();
      });
  } else {
    probe();
  }

  const handleVisibilityOrFocus = () => {
    if (document.visibilityState === 'visible') {
      probe();
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityOrFocus);
  window.addEventListener('focus', handleVisibilityOrFocus);
  const pollId = window.setInterval(probe, 6500);

  return () => {
    disposed = true;
    window.clearInterval(pollId);
    guardActiveCallbacks.delete(handleExternalActive);
    document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    window.removeEventListener('focus', handleVisibilityOrFocus);
    if (permStatus) {
      permStatus.onchange = null;
    }
  };
}
