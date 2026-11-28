import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileCode2,
  FlaskConical,
  KeyRound,
  Lock,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  copyProjectForChat,
  exportProjectForChat,
} from '../lib/projectExport';
import { ProjectExportFormat } from '../lib/projectExportFormat';

interface DebugUnlockModalProps {
  isCurrentlyUnlocked: boolean;
  onConfirmActivate: () => void;
  onConfirmDeactivate: () => void;
  onClose: () => void;
}

const VALID_CODES = new Set(['NIZACRAFT', 'BALIZA2026']);
const HOLD_DURATION_MS = 1200;

export const DebugUnlockModal: React.FC<DebugUnlockModalProps> = ({
  isCurrentlyUnlocked,
  onConfirmActivate,
  onConfirmDeactivate,
  onClose,
}) => {
  const [code, setCode] = useState('');
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);

  const normalizedCode = code.trim().toUpperCase();
  const isCodeValid = VALID_CODES.has(normalizedCode);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const stopHold = () => {
    setIsHolding(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHoldProgress(0);
  };

  const startHold = () => {
    if (!isCodeValid) {
      setError('Credencial incorrecta.');
      return;
    }
    setError(null);
    setIsHolding(true);
    holdStartRef.current = performance.now();

    const tick = (now: number) => {
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
      setHoldProgress(pct);
      if (pct >= 100) {
        rafRef.current = null;
        setIsHolding(false);
        onConfirmActivate();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  };

  const handleExport = async (format: ProjectExportFormat) => {
    if (exportBusy) return;
    setExportBusy(format);
    setExportError(null);
    setExportFeedback(null);
    try {
      const res = await exportProjectForChat(format);
      const kb = Math.max(1, Math.round(res.bytes / 1024));
      setExportFeedback(
        `Descargado ${res.filename} (${res.fileCount} archivos · ${kb} KB)`
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar el archivo de exportación.'
      );
    } finally {
      setExportBusy(null);
    }
  };

  const handleCopyTxt = async () => {
    if (exportBusy) return;
    setExportBusy('copy');
    setExportError(null);
    setExportFeedback(null);
    try {
      const res = await copyProjectForChat('txt');
      const kb = Math.max(1, Math.round(res.bytes / 1024));
      setExportFeedback(
        `Copiado al portapapeles (${res.fileCount} archivos · ${kb} KB)`
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'No se pudo copiar al portapapeles.'
      );
    } finally {
      setExportBusy(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Verificación"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-slate-900/65 p-0 sm:p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <FlaskConical className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                {isCurrentlyUnlocked ? 'Modo laboratorio activo' : 'Acceso interno'}
              </h2>
              <p className="text-xs text-slate-500">
                {isCurrentlyUnlocked
                  ? 'Tus estilos equipados aquí se guardarán.'
                  : 'Validación requerida'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar verificación"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isCurrentlyUnlocked ? (
            <>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs text-amber-950 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
                  <span>Laboratorio y estilos libres activos</span>
                </p>
                <p className="text-amber-900/90">
                  Si sales del modo laboratorio volverás al juego estándar, pero tus estilos equipados aquí quedarán guardados para cuando regreses.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
                <div className="flex items-start gap-2">
                  <FileCode2
                    className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      Exportar proyecto para otro chat
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Genera un único archivo compatible con chats (.txt, .md o .json en lugar de .zip o .tsx).
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'txt' as ProjectExportFormat, label: '.TXT' },
                      { id: 'md' as ProjectExportFormat, label: '.MD' },
                      { id: 'json' as ProjectExportFormat, label: '.JSON' },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={exportBusy !== null}
                      onClick={() => void handleExport(opt.id)}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span>
                        {exportBusy === opt.id ? 'Generando…' : opt.label}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={exportBusy !== null}
                    onClick={() => void handleCopyTxt()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    <Copy className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                    <span>{exportBusy === 'copy' ? 'Copiando…' : 'Copiar .TXT'}</span>
                  </button>
                </div>
                {exportFeedback && (
                  <p className="text-[11px] font-semibold text-emerald-700" role="status">
                    {exportFeedback}
                  </p>
                )}
                {exportError && (
                  <p className="text-[11px] font-semibold text-rose-600" role="alert">
                    {exportError}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Mantener activo
                </button>
                <button
                  type="button"
                  onClick={onConfirmDeactivate}
                  className="min-h-[44px] rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Salir de laboratorio
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <label
                  htmlFor="debug-access-code"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <KeyRound className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Credencial</span>
                </label>
                <input
                  id="debug-access-code"
                  type="password"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Introduce la clave…"
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.slice(0, 16));
                    setError(null);
                  }}
                  className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 font-mono text-sm font-semibold tracking-wider text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                />
                {error && (
                  <p className="text-xs font-semibold text-rose-600" role="alert">
                    {error}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Confirmación biométrica / presión</span>
                </p>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch {
                      // Ignorar si no soporta pointer capture
                    }
                    startHold();
                  }}
                  onPointerUp={stopHold}
                  onPointerCancel={stopHold}
                  onKeyDown={(e) => {
                    if ((e.key === ' ' || e.key === 'Enter') && !isHolding) {
                      e.preventDefault();
                      startHold();
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      stopHold();
                    }
                  }}
                  className="relative flex min-h-[48px] w-full touch-none items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-100 text-sm font-bold text-slate-700 transition-colors select-none"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 bg-amber-400 transition-[width] duration-75"
                    style={{ width: `${holdProgress}%` }}
                  />
                  <span className="relative z-10">
                    {isHolding
                      ? `Verificando… ${Math.round(holdProgress)}%`
                      : 'Mantener pulsado'}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
