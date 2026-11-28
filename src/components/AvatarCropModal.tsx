import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  AvatarCropParams,
  LoadedAvatarSource,
  computeAvatarDrawMetrics,
  normalizeAvatarCrop,
  renderCroppedAvatarDataUrl,
} from '../lib/avatarPhoto';

interface AvatarCropModalProps {
  source: LoadedAvatarSource | null;
  accentColor?: string;
  onCancel: () => void;
  onPickAnother: () => void;
  onConfirm: (dataUrl: string) => void;
}

const PREVIEW_SIZE_PX = 224;

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  source,
  accentColor = '#059669',
  onCancel,
  onPickAnother,
  onConfirm,
}) => {
  const [crop, setCrop] = useState<AvatarCropParams>({
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    rotationDeg: 0,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  useEffect(() => {
    setCrop({ zoom: 1, offsetX: 0, offsetY: 0, rotationDeg: 0 });
    setErrorMsg(null);
  }, [source]);

  useEffect(() => {
    if (!source) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pxSize = Math.round(PREVIEW_SIZE_PX * dpr);
    canvas.width = pxSize;
    canvas.height = pxSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const metrics = computeAvatarDrawMetrics(
      source.width,
      source.height,
      pxSize,
      crop
    );
    ctx.clearRect(0, 0, pxSize, pxSize);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.save();
    ctx.translate(pxSize / 2 + metrics.shiftX, pxSize / 2 + metrics.shiftY);
    if (metrics.rotationRad !== 0) {
      ctx.rotate(metrics.rotationRad);
    }
    ctx.drawImage(
      source.element,
      -metrics.drawWidth / 2,
      -metrics.drawHeight / 2,
      metrics.drawWidth,
      metrics.drawHeight
    );
    ctx.restore();
  }, [source, crop]);

  if (!source) return null;

  const quarterTurn = crop.rotationDeg === 90 || crop.rotationDeg === 270;
  const effectiveW = quarterTurn ? source.height : source.width;
  const effectiveH = quarterTurn ? source.width : source.height;
  const baseScale = Math.max(
    PREVIEW_SIZE_PX / Math.max(1, effectiveW),
    PREVIEW_SIZE_PX / Math.max(1, effectiveH)
  );
  const renderedW = effectiveW * baseScale * crop.zoom;
  const renderedH = effectiveH * baseScale * crop.zoom;
  const maxPanPxX = Math.max(0, (renderedW - PREVIEW_SIZE_PX) / 2);
  const maxPanPxY = Math.max(0, (renderedH - PREVIEW_SIZE_PX) / 2);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOffsetX: crop.offsetX,
      startOffsetY: crop.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    setCrop((prev) =>
      normalizeAvatarCrop({
        ...prev,
        offsetX: maxPanPxX > 1 ? drag.startOffsetX + dx / maxPanPxX : 0,
        offsetY: maxPanPxY > 1 ? drag.startOffsetY + dy / maxPanPxY : 0,
      })
    );
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const handleConfirm = () => {
    try {
      const dataUrl = renderCroppedAvatarDataUrl(
        source.element,
        source.width,
        source.height,
        crop
      );
      onConfirm(dataUrl);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No se pudo procesar esta imagen.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="avatar-crop-title"
    >
      <div className="w-full max-w-sm rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3
              id="avatar-crop-title"
              className="font-display text-base font-bold text-slate-900"
            >
              Encuadra tu foto de perfil
            </h3>
            <p className="text-xs text-slate-500">
              Arrastra para mover y ajusta el zoom.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancelar recorte"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Vista previa circular interactiva */}
        <div className="flex justify-center">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onWheel={(e) => {
              e.preventDefault();
              const delta = e.deltaY < 0 ? 0.14 : -0.14;
              setCrop((prev) =>
                normalizeAvatarCrop({ ...prev, zoom: prev.zoom + delta })
              );
            }}
            className="relative h-56 w-56 cursor-grab touch-none overflow-hidden rounded-full border-4 bg-slate-100 shadow-inner active:cursor-grabbing"
            style={{ borderColor: accentColor }}
          >
            <canvas
              ref={canvasRef}
              className="h-full w-full pointer-events-none select-none"
            />
          </div>
        </div>

        {/* Controles de zoom y rotación */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setCrop((prev) =>
                  normalizeAvatarCrop({ ...prev, zoom: prev.zoom - 0.2 })
                )
              }
              aria-label="Alejar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <ZoomOut className="h-4 w-4" aria-hidden="true" />
            </button>
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={crop.zoom}
              aria-label="Zoom de la foto"
              onChange={(e) =>
                setCrop((prev) =>
                  normalizeAvatarCrop({
                    ...prev,
                    zoom: Number(e.target.value),
                  })
                )
              }
              className="h-2 w-full cursor-pointer accent-emerald-600"
            />
            <button
              type="button"
              onClick={() =>
                setCrop((prev) =>
                  normalizeAvatarCrop({ ...prev, zoom: prev.zoom + 0.2 })
                )
              }
              aria-label="Acercar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <ZoomIn className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() =>
                setCrop((prev) =>
                  normalizeAvatarCrop({
                    ...prev,
                    rotationDeg: prev.rotationDeg + 90,
                    offsetX: 0,
                    offsetY: 0,
                  })
                )
              }
              aria-label="Girar 90 grados"
              title="Girar 90°"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <button
              type="button"
              onClick={onPickAnother}
              className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
            >
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Importar otra imagen</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setCrop({ zoom: 1, offsetX: 0, offsetY: 0, rotationDeg: 0 })
              }
              className="font-medium text-slate-500 hover:text-slate-700"
            >
              Restablecer
            </button>
          </div>
        </div>

        {errorMsg && (
          <p className="text-xs font-semibold text-rose-600" role="alert">
            {errorMsg}
          </p>
        )}

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] flex-1 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            <span>Usar foto</span>
          </button>
        </div>
      </div>
    </div>
  );
};
