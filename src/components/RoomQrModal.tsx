import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Link2, QrCode, Share2, X } from 'lucide-react';

interface RoomQrModalProps {
  roomCode: string;
  shareUrl: string;
  onClose: () => void;
}

export const RoomQrModal: React.FC<RoomQrModalProps> = ({
  roomCode,
  shareUrl,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setQrError(false);
    void QRCode.toDataURL(shareUrl, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#090E1A',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [shareUrl]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      await handleCopyLink();
      return;
    }
    try {
      await navigator.share({
        title: `Únete a Baliza Hunt (${roomCode})`,
        text: `Entra con el código ${roomCode}`,
        url: shareUrl,
      });
    } catch {
      // Ignored if user cancelled
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Código QR de la sala ${roomCode}`}
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <QrCode className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Unirse escaneando QR
              </h2>
              <p className="text-xs text-slate-500">
                Apunta con la cámara de cualquier móvil
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar código QR"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 flex flex-col items-center gap-4 text-center">
          {/* Fondo blanco fijo incluso en temas oscuros para máxima legibilidad de cámara */}
          <div className="qr-paper rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
            {qrError ? (
              <div className="flex h-56 w-56 items-center justify-center text-xs text-slate-600 px-4">
                No pudimos generar el QR. Comparte el código o enlace abajo.
              </div>
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`Código QR para entrar a la sala ${roomCode}`}
                className="h-56 w-56 block"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center text-xs text-slate-500">
                Generando QR...
              </div>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">Código manual</p>
            <p className="font-mono text-3xl font-extrabold tracking-[0.2em] text-slate-900 select-all">
              {roomCode}
            </p>
          </div>

          <div className="grid w-full grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleCopyCode()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {copiedCode ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  <span className="text-emerald-700">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Copiar código</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {copiedLink ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  <span className="text-emerald-700">Enlace listo</span>
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" aria-hidden="true" />
                  <span>Copiar enlace</span>
                </>
              )}
            </button>
          </div>

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>Enviar invitación</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
