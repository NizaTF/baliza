import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Smartphone, X } from 'lucide-react';
import {
  LoadedAvatarSource,
  createAvatarSourceFromVideo,
} from '../lib/avatarPhoto';

interface CameraCaptureModalProps {
  open: boolean;
  accentColor?: string;
  onClose: () => void;
  onCaptured: (source: LoadedAvatarSource) => void;
  onFallbackFilePicked: (file: File) => void;
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  accentColor = '#059669',
  onClose,
  onCaptured,
  onFallbackFilePicked,
}) => {
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [status, setStatus] = useState<'starting' | 'ready' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignorar
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }

    let cancelled = false;
    setStatus('starting');
    setErrorMsg(null);

    const startCamera = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(
            'Tu navegador no permite abrir la cámara en directo aquí. Usa la cámara del dispositivo.'
          );
        }
        return;
      }

      stopStream();

      const tryAcquire = async (): Promise<MediaStream> => {
        try {
          return await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 960 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          return await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
      };

      try {
        const stream = await tryAcquire();
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        if (!cancelled) {
          setStatus('ready');
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            'Permiso de cámara denegado. Actívalo en el navegador o usa la cámara nativa.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg(
            'No se ha detectado cámara en este dispositivo. Prueba a importar una imagen.'
          );
        } else {
          setErrorMsg(
            'No se pudo iniciar la cámara en directo. Puedes usar la cámara nativa abajo.'
          );
        }
        setStatus('error');
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode, stopStream]);

  if (!open) return null;

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      const source = createAvatarSourceFromVideo(
        video,
        facingMode === 'user'
      );
      stopStream();
      onCaptured(source);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo capturar la foto. Inténtalo de nuevo.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/65 p-0 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-capture-title"
    >
      <div className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
        <input
          ref={nativeCameraInputRef}
          type="file"
          accept="image/*"
          capture={facingMode}
          aria-label="Hacer foto con cámara del dispositivo"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) {
              stopStream();
              onFallbackFilePicked(file);
            }
          }}
        />

        <div className="flex items-center justify-between gap-3">
          <div>
            <h3
              id="camera-capture-title"
              className="font-display text-base font-bold text-slate-900"
            >
              Sacar foto ahora
            </h3>
            <p className="text-xs text-slate-500">
              Colócate en el círculo y pulsa el disparador.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Cerrar cámara"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Visor circular en directo */}
        <div className="flex justify-center">
          <div
            className="relative flex h-60 w-60 items-center justify-center overflow-hidden rounded-full border-4 bg-slate-900 shadow-inner"
            style={{ borderColor: accentColor }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-cover ${
                facingMode === 'user' ? '-scale-x-100' : ''
              } ${status === 'ready' ? 'opacity-100' : 'opacity-0'}`}
            />
            {status === 'starting' && (
              <span className="absolute inset-0 flex items-center justify-center px-4 text-center text-xs font-medium text-slate-300">
                Encendiendo cámara…
              </span>
            )}
            {status === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-5 text-center">
                <Camera className="h-7 w-7 text-slate-400" aria-hidden="true" />
                <p className="text-xs font-medium text-slate-200 leading-snug">
                  {errorMsg}
                </p>
              </div>
            )}
          </div>
        </div>

        {status === 'ready' ? (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
              }
              aria-label="Cambiar de cámara frontal a trasera"
              title="Cambiar cámara"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Girar</span>
            </button>
            <button
              type="button"
              onClick={handleSnap}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Camera className="h-4 w-4" aria-hidden="true" />
              <span>Sacar foto</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => nativeCameraInputRef.current?.click()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Smartphone className="h-4 w-4" aria-hidden="true" />
              <span>Abrir cámara del dispositivo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopStream();
                onClose();
              }}
              className="min-h-[40px] w-full rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
