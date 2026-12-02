import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, ImageUp, QrCode, RefreshCw, X } from 'lucide-react';
import { sanitizeRoomCode } from '../lib/storage';

interface RoomQrScannerModalProps {
  onDetected: (roomCode: string) => void;
  onClose: () => void;
}

export function extractRoomCodeFromQrPayload(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (trimmed.includes('://') || trimmed.includes('sala=')) {
    try {
      const candidateUrl = trimmed.includes('://')
        ? new URL(trimmed)
        : new URL(trimmed, 'https://baliza.local');
      const salaParam = candidateUrl.searchParams.get('sala');
      if (salaParam) {
        const clean = sanitizeRoomCode(salaParam);
        if (clean.length >= 4 && clean.length <= 6 && /^[A-Z0-9]{4,6}$/.test(clean)) {
          return clean;
        }
      }
    } catch {
      // Seguir con búsqueda explícita de sala=
    }
    const match = trimmed.match(/sala=([A-Za-z0-9]{4,6})/i);
    if (match?.[1]) {
      const clean = sanitizeRoomCode(match[1]);
      if (clean.length >= 4) return clean;
    }
    return null;
  }

  if (/^[A-Za-z0-9]{4,6}$/.test(trimmed)) {
    const clean = sanitizeRoomCode(trimmed);
    if (clean.length >= 4 && clean.length <= 6) {
      return clean;
    }
  }

  return null;
}

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
}

export const RoomQrScannerModal: React.FC<RoomQrScannerModalProps> = ({
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraStatus, setCameraStatus] = useState<
    'starting' | 'scanning' | 'error'
  >('starting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retrySeed, setRetrySeed] = useState(0);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const handleDecodedRaw = (raw: string) => {
    if (detectedRef.current) return false;
    const code = extractRoomCodeFromQrPayload(raw);
    if (!code) return false;
    detectedRef.current = true;
    stopCamera();
    onDetected(code);
    return true;
  };

  useEffect(() => {
    let cancelled = false;
    let timerId = 0;

    const startCamera = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraStatus('error');
        setErrorMessage(
          'Este navegador no permite abrir la cámara en directo. Sube una captura o foto del QR.'
        );
        return;
      }

      setCameraStatus('starting');
      setErrorMessage(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});
        if (cancelled) return;
        setCameraStatus('scanning');

        let nativeDetector: BarcodeDetectorLike | null = null;
        const BD = (
          window as unknown as {
            BarcodeDetector?: new (opts: {
              formats: string[];
            }) => BarcodeDetectorLike;
          }
        ).BarcodeDetector;
        if (BD) {
          try {
            nativeDetector = new BD({ formats: ['qr_code'] });
          } catch {
            nativeDetector = null;
          }
        }

        const tickScan = async () => {
          if (cancelled || detectedRef.current) return;
          const v = videoRef.current;
          if (v && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            if (nativeDetector) {
              try {
                const hits = await nativeDetector.detect(v);
                for (const hit of hits) {
                  if (hit.rawValue && handleDecodedRaw(hit.rawValue)) {
                    return;
                  }
                }
              } catch {
                nativeDetector = null;
              }
            }

            const canvas =
              canvasRef.current || document.createElement('canvas');
            canvasRef.current = canvas;
            const maxDim = 640;
            const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
            const cw = Math.max(1, Math.round(v.videoWidth * scale));
            const ch = Math.max(1, Math.round(v.videoHeight * scale));
            if (canvas.width !== cw || canvas.height !== ch) {
              canvas.width = cw;
              canvas.height = ch;
            }
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, cw, ch);
              const imgData = ctx.getImageData(0, 0, cw, ch);
              const qr = jsQR(imgData.data, cw, ch, {
                inversionAttempts: 'dontInvert',
              });
              if (qr?.data && handleDecodedRaw(qr.data)) {
                return;
              }
            }
          }
          if (!cancelled && !detectedRef.current) {
            timerId = window.setTimeout(() => {
              void tickScan();
            }, 150);
          }
        };

        timerId = window.setTimeout(() => {
          void tickScan();
        }, 180);
      } catch (err) {
        if (cancelled) return;
        setCameraStatus('error');
        const msg =
          err instanceof Error &&
          (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
            ? 'Permiso de cámara denegado. Actívalo en el navegador o sube una imagen del QR.'
            : 'No pudimos acceder a la cámara trasera. También puedes subir una imagen con el QR.';
        setErrorMessage(msg);
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
      stopCamera();
    };
  }, [retrySeed]);

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onerror = () => {
      setErrorMessage('No se pudo leer la imagen seleccionada.');
    };
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => {
        setErrorMessage('El archivo no es una imagen válida.');
      };
      img.onload = () => {
        const canvas = canvasRef.current || document.createElement('canvas');
        canvasRef.current = canvas;
        const maxDim = 1024;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const cw = Math.max(1, Math.round(img.width * scale));
        const ch = Math.max(1, Math.round(img.height * scale));
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, cw, ch);
        const imgData = ctx.getImageData(0, 0, cw, ch);
        const qr = jsQR(imgData.data, cw, ch, {
          inversionAttempts: 'attemptBoth',
        });
        if (qr?.data && handleDecodedRaw(qr.data)) {
          return;
        }
        setErrorMessage(
          'No encontramos ningún QR de sala de Baliza Hunt en esa imagen.'
        );
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Escanear código QR de sala"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/70 p-0 sm:p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <QrCode className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Escanear QR de sala
              </h2>
              <p className="text-xs text-slate-500">
                Apunta al código QR en la pantalla del anfitrión.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Cerrar escáner QR"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Visor de cámara */}
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 aspect-square w-full max-h-[320px] mx-auto flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`h-full w-full object-cover ${
              cameraStatus === 'error' ? 'opacity-20' : 'opacity-100'
            }`}
          />

          {/* Guía visual de encuadre */}
          {cameraStatus !== 'error' && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center"
            >
              <div className="h-48 w-48 rounded-2xl border-2 border-emerald-400/85 shadow-[0_0_0_9999px_rgba(2,6,23,0.35)]" />
            </div>
          )}

          {cameraStatus === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/75 px-4 text-center text-white">
              <Camera className="h-7 w-7 text-emerald-400 animate-pulse" aria-hidden="true" />
              <p className="text-xs font-medium">Abriendo cámara...</p>
            </div>
          )}

          {cameraStatus === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
              <Camera className="h-8 w-8 text-amber-400" aria-hidden="true" />
              <p className="text-xs leading-relaxed text-slate-200">
                {errorMessage || 'Cámara no disponible.'}
              </p>
              <button
                type="button"
                onClick={() => setRetrySeed((v) => v + 1)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reintentar cámara</span>
              </button>
            </div>
          )}
        </div>

        {cameraStatus !== 'error' && errorMessage && (
          <p
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900"
          >
            {errorMessage}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
          >
            <ImageUp className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            <span>Subir imagen con QR</span>
          </button>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageFileChange}
          className="hidden"
        />
      </div>
    </div>
  );
};
