import React, { useCallback, useEffect, useState } from 'react';
import {
  BatteryCharging,
  CheckCircle2,
  MapPin,
  Mic,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import { loadPreferences, triggerHaptic } from '../lib/preferences';
import { playPixelUiClick, unlockRetroAudio } from '../lib/retroAudio';

interface PermissionsDiagnosticModalProps {
  onClose: () => void;
}

type CheckState = 'unknown' | 'checking' | 'ok' | 'warn' | 'error';

interface DiagnosticCheckItem {
  state: CheckState;
  detail: string;
}

interface BatteryInfo {
  supported: boolean;
  levelPct: number | null;
  charging: boolean;
}

export const PermissionsDiagnosticModal: React.FC<
  PermissionsDiagnosticModalProps
> = ({ onClose }) => {
  const [osGuide, setOsGuide] = useState<'android' | 'ios'>(() => {
    if (typeof navigator !== 'undefined') {
      return /iPad|iPhone|iPod/.test(navigator.userAgent) ? 'ios' : 'android';
    }
    return 'android';
  });

  const [gpsCheck, setGpsCheck] = useState<DiagnosticCheckItem>({
    state: 'unknown',
    detail: 'Pulsa comprobar para medir tu señal GPS real.',
  });
  const [micCheck, setMicCheck] = useState<DiagnosticCheckItem>({
    state: 'unknown',
    detail: 'Necesario para llamadas de equipo y Modo Radio.',
  });
  const [audioCheck, setAudioCheck] = useState<DiagnosticCheckItem>({
    state: 'unknown',
    detail: 'Pulsa probar para desbloquear el sonido del navegador.',
  });
  const [battery, setBattery] = useState<BatteryInfo>({
    supported: false,
    levelPct: null,
    charging: false,
  });

  const prefs = loadPreferences();
  const isSecure =
    typeof window !== 'undefined' ? Boolean(window.isSecureContext) : true;
  const supportsWakeLock =
    typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const supportsVibrate =
    typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

  const readPermissionStates = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.permissions) return;
    try {
      const geoPerm = await navigator.permissions.query({
        name: 'geolocation' as PermissionName,
      });
      if (geoPerm.state === 'denied') {
        setGpsCheck({
          state: 'error',
          detail: 'Permiso bloqueado en este navegador. Revisa la guía inferior.',
        });
      } else if (geoPerm.state === 'granted') {
        setGpsCheck((prev) =>
          prev.state === 'ok'
            ? prev
            : {
                state: 'ok',
                detail: 'Permiso concedido. Pulsa comprobar para medir precisión.',
              }
        );
      }
    } catch {
      // Safari / browsers without permissions.query for geolocation
    }

    try {
      const micPerm = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (micPerm.state === 'denied') {
        setMicCheck({
          state: 'error',
          detail: 'Micrófono bloqueado en ajustes del navegador.',
        });
      } else if (micPerm.state === 'granted') {
        setMicCheck((prev) =>
          prev.state === 'ok'
            ? prev
            : {
                state: 'ok',
                detail: 'Permiso de micrófono concedido.',
              }
        );
      }
    } catch {
      // Browsers without permissions.query for microphone
    }
  }, []);

  useEffect(() => {
    void readPermissionStates();
    const navWithBattery = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener?: (ev: string, cb: () => void) => void;
        removeEventListener?: (ev: string, cb: () => void) => void;
      }>;
    };
    if (typeof navWithBattery.getBattery === 'function') {
      void navWithBattery
        .getBattery()
        .then((bat) => {
          setBattery({
            supported: true,
            levelPct: Math.round(bat.level * 100),
            charging: bat.charging,
          });
        })
        .catch(() => {});
    }
  }, [readPermissionStates]);

  const runGpsDiagnostic = () => {
    if (!isSecure) {
      setGpsCheck({
        state: 'error',
        detail: 'La página debe cargarse en HTTPS para acceder al GPS.',
      });
      return;
    }
    if (!('geolocation' in navigator)) {
      setGpsCheck({
        state: 'error',
        detail: 'Este navegador no soporta geolocalización.',
      });
      return;
    }
    setGpsCheck({
      state: 'checking',
      detail: 'Midiendo ubicación real de alta precisión...',
    });
    const startedAt = performance.now();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ms = Math.round(performance.now() - startedAt);
        const acc = Math.round(pos.coords.accuracy);
        setGpsCheck({
          state: acc <= 45 ? 'ok' : 'warn',
          detail: `GPS activo · Precisión ±${acc} m · Respuesta ${ms} ms${
            acc > 45 ? ' (sal al exterior para mejorar)' : ''
          }`,
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsCheck({
            state: 'error',
            detail: 'Permiso denegado. Actívalo siguiendo los pasos de abajo.',
          });
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGpsCheck({
            state: 'warn',
            detail: 'Sin cobertura de satélites. Activa Ubicación del teléfono y prueba al aire libre.',
          });
        } else {
          setGpsCheck({
            state: 'warn',
            detail: 'Tiempo agotado buscando satélites. Reintenta en un espacio abierto.',
          });
        }
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 0 }
    );
  };

  const runMicDiagnostic = async () => {
    if (!isSecure) {
      setMicCheck({
        state: 'error',
        detail: 'El micrófono requiere conexión segura HTTPS.',
      });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicCheck({
        state: 'error',
        detail: 'Este navegador no permite captura de micrófono.',
      });
      return;
    }
    setMicCheck({
      state: 'checking',
      detail: 'Solicitando permiso de micrófono...',
    });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const trackLabel = stream.getAudioTracks()[0]?.label;
      stream.getTracks().forEach((track) => track.stop());
      setMicCheck({
        state: 'ok',
        detail: trackLabel
          ? `Listo (${trackLabel})`
          : 'Micrófono autorizado y operativo.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setMicCheck({
        state: 'error',
        detail:
          /denied|permission|NotAllowedError/i.test(msg)
            ? 'Permiso de micrófono denegado. Revisa la guía inferior.'
            : 'No se encontró micrófono disponible en el dispositivo.',
      });
    }
  };

  const runAudioDiagnostic = () => {
    try {
      unlockRetroAudio();
      playPixelUiClick('confirm');
      setAudioCheck({
        state: 'ok',
        detail:
          prefs.musicEnabled || prefs.sfxEnabled
            ? 'Sonido desbloqueado correctamente.'
            : 'Sonido listo (tienes música y efectos silenciados en Ajustes).',
      });
    } catch {
      setAudioCheck({
        state: 'warn',
        detail: 'No se pudo reproducir el tono de prueba.',
      });
    }
  };

  const renderStateBadge = (state: CheckState) => {
    if (state === 'ok') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          <span>Correcto</span>
        </span>
      );
    }
    if (state === 'warn') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <span>Revisar</span>
        </span>
      );
    }
    if (state === 'error') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
          <XCircle className="h-4 w-4" aria-hidden="true" />
          <span>Bloqueado</span>
        </span>
      );
    }
    if (state === 'checking') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>Probando...</span>
        </span>
      );
    }
    return <span className="text-xs font-medium text-slate-500">Sin probar</span>;
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Centro de diagnóstico y permisos"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4 backdrop-blur-xs overflow-y-auto"
    >
      <div className="my-auto flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Centro de diagnóstico
            </h2>
            <p className="text-xs text-slate-500">
              Comprueba GPS, micrófono y hardware antes de empezar una partida.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar diagnóstico"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Contenido */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Comprobaciones interactivas */}
          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            {/* GPS */}
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <MapPin className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  <span>GPS y ubicación precisa</span>
                </div>
                {renderStateBadge(gpsCheck.state)}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {gpsCheck.detail}
              </p>
              <button
                type="button"
                onClick={runGpsDiagnostic}
                disabled={gpsCheck.state === 'checking'}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
              >
                <MapPin className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Comprobar señal GPS</span>
              </button>
            </div>

            {/* Micrófono */}
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Mic className="h-4 w-4 text-sky-600" aria-hidden="true" />
                  <span>Micrófono (Llamadas y Radio)</span>
                </div>
                {renderStateBadge(micCheck.state)}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {micCheck.detail}
              </p>
              <button
                type="button"
                onClick={() => void runMicDiagnostic()}
                disabled={micCheck.state === 'checking'}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
              >
                <Mic className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                <span>Probar micrófono</span>
              </button>
            </div>

            {/* Audio */}
            <div className="p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Volume2 className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <span>Audio y alertas sonoras</span>
                </div>
                {renderStateBadge(audioCheck.state)}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {audioCheck.detail}
              </p>
              <button
                type="button"
                onClick={runAudioDiagnostic}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <Volume2 className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                <span>Reproducir tono de prueba</span>
              </button>
            </div>
          </div>

          {/* Estado de hardware del dispositivo */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
            <p className="text-xs font-semibold text-slate-900">
              Capacidades del dispositivo
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                <span className="flex items-center gap-1.5 text-slate-600">
                  <Smartphone className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Pantalla activa</span>
                </span>
                <span className="font-semibold text-slate-900">
                  {supportsWakeLock
                    ? prefs.keepScreenAwake
                      ? 'Activada'
                      : 'Desactivada'
                    : 'No soportada'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                <span className="flex items-center gap-1.5 text-slate-600">
                  <BatteryCharging className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Batería</span>
                </span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {battery.supported && battery.levelPct !== null
                    ? `${battery.levelPct}%${battery.charging ? ' · Cargando' : ''}`
                    : 'No expuesta'}
                </span>
              </div>
            </div>

            {supportsVibrate && (
              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="text-slate-600">
                  Vibración háptica: {prefs.vibrationEnabled ? 'Activa' : 'Silenciada'}
                </span>
                <button
                  type="button"
                  onClick={() => triggerHaptic([35, 30, 35])}
                  className="font-semibold text-emerald-700 hover:underline"
                >
                  Probar vibración
                </button>
              </div>
            )}
          </div>

          {/* Guía rápida por sistema */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-900">
                Si algún permiso está bloqueado
              </p>
              <div
                role="tablist"
                aria-label="Sistema operativo"
                className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={osGuide === 'android'}
                  onClick={() => setOsGuide('android')}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    osGuide === 'android'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Android
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={osGuide === 'ios'}
                  onClick={() => setOsGuide('ios')}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    osGuide === 'ios'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  iPhone / iOS
                </button>
              </div>
            </div>

            {osGuide === 'android' ? (
              <ol className="list-decimal list-inside space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700 leading-relaxed">
                <li>Pulsa el icono de ajustes o candado junto a la barra de dirección en Chrome.</li>
                <li>Entra en <strong>Permisos</strong> y activa <strong>Ubicación</strong> y <strong>Micrófono</strong>.</li>
                <li>Activa también la <strong>Ubicación precisa</strong> del teléfono en los ajustes rápidos de Android.</li>
                <li>Recarga esta pestaña y vuelve a pulsar «Comprobar señal GPS».</li>
              </ol>
            ) : (
              <ol className="list-decimal list-inside space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-700 leading-relaxed">
                <li>Abre <strong>Ajustes &gt; Privacidad y seguridad &gt; Localización</strong> y comprueba que Safari (o la app instalada) tenga permiso «Al usar la app» y <strong>Ubicación exacta</strong> activada.</li>
                <li>Dentro de Safari, pulsa <strong>aA</strong> (o el icono junto a la URL) &gt; <strong>Ajustes del sitio web</strong> y pon Ubicación y Micrófono en <strong>Permitir</strong>.</li>
                <li>Si usas Modo Bajo Consumo en iOS, el GPS puede actualizar más despacio al bloquear el móvil.</li>
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
