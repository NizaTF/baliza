import React, { useEffect, useLayoutEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  MapPin,
  Plus,
  User,
  X,
} from 'lucide-react';

export interface HelpTourStep {
  id: string;
  targetId: string;
  title: string;
  description: string;
  details?: string[];
  icon: 'profile' | 'create' | 'zones' | 'play';
  showZonePreview?: boolean;
}

export const HOME_HELP_STEPS: HelpTourStep[] = [
  {
    id: 'profile',
    targetId: 'help-target-profile',
    title: 'Tu perfil de jugador',
    description:
      'Elige tu apodo, emoji y color antes de empezar. Así te reconocerán en la sala y sobre el mapa.',
    icon: 'profile',
  },
  {
    id: 'create_room',
    targetId: 'help-target-create',
    title: 'Crear sala e invitar',
    description:
      'Elige un modo inicial y pulsa Crear sala nueva para obtener un código de 4 letras.',
    details: [
      'Comparte ese código o el enlace de invitación con tus amigos.',
      'Quien crea la sala es el anfitrión y puede ajustar reglas, reparto y mapa.',
    ],
    icon: 'create',
  },
  {
    id: 'draw_zones',
    targetId: 'help-target-create',
    title: 'Dibujar zonas en el mapa',
    description:
      'Dentro de la sala, entra en Cambiar reglas y mapa → pestaña Zonas para definir dónde se juega.',
    details: [
      'En Elegir en mapa, toca cualquier punto o arrastra el centro para colocar cada círculo seguro.',
      'Ajusta el radio (metros), tiempos de cierre y añade más fases; o activa Sorpresa para ocultarlas.',
    ],
    icon: 'zones',
    showZonePreview: true,
  },
  {
    id: 'play_goal',
    targetId: 'help-target-steps',
    title: 'Cómo se gana la partida',
    description:
      'Los fugitivos ganan aguantando el tiempo o capturando la Baliza verde; los buscadores deben atraparlos antes.',
    icon: 'play',
  },
];

interface HomeHelpTourProps {
  open: boolean;
  onClose: () => void;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export const HomeHelpTour: React.FC<HomeHelpTourProps> = ({ open, onClose }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState({ width: 390, height: 844 });

  const step = HOME_HELP_STEPS[stepIdx] ?? HOME_HELP_STEPS[0];

  useEffect(() => {
    if (!open) {
      setStepIdx(0);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight') {
        setStepIdx((i) => Math.min(HOME_HELP_STEPS.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const el = document.getElementById(step.targetId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [open, step.targetId, stepIdx]);

  useLayoutEffect(() => {
    if (!open) return;

    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ width: vw, height: vh });
      const el = document.getElementById(step.targetId);
      if (!el) {
        setTargetRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      const pad = 6;
      setTargetRect({
        top: Math.max(8, r.top - pad),
        left: Math.max(8, r.left - pad),
        width: Math.min(vw - 16, r.width + pad * 2),
        height: r.height + pad * 2,
      });
    };

    measure();
    const t = window.setTimeout(measure, 220);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step.targetId, stepIdx]);

  if (!open) return null;

  const tooltipWidth = Math.min(360, viewport.width - 24);
  const placeAbove =
    targetRect !== null &&
    targetRect.top + targetRect.height + 240 > viewport.height &&
    targetRect.top > 240;

  let tooltipLeft = (viewport.width - tooltipWidth) / 2;
  if (targetRect) {
    const center = targetRect.left + targetRect.width / 2;
    tooltipLeft = Math.max(
      12,
      Math.min(viewport.width - tooltipWidth - 12, center - tooltipWidth / 2)
    );
  }

  const arrowLeft = targetRect
    ? Math.max(
        20,
        Math.min(
          tooltipWidth - 28,
          targetRect.left + targetRect.width / 2 - tooltipLeft - 6
        )
      )
    : tooltipWidth / 2 - 6;

  const tooltipStyle: React.CSSProperties = targetRect
    ? placeAbove
      ? {
          width: tooltipWidth,
          left: tooltipLeft,
          bottom: Math.max(12, viewport.height - targetRect.top + 12),
        }
      : {
          width: tooltipWidth,
          left: tooltipLeft,
          top: Math.min(
            viewport.height - 230,
            targetRect.top + targetRect.height + 12
          ),
        }
    : {
        width: tooltipWidth,
        left: tooltipLeft,
        top: '50%',
        transform: 'translateY(-50%)',
      };

  const renderStepIcon = () => {
    switch (step.icon) {
      case 'profile':
        return <User className="h-4 w-4 text-emerald-700" aria-hidden="true" />;
      case 'create':
        return <Plus className="h-4 w-4 text-emerald-700" aria-hidden="true" />;
      case 'zones':
        return <MapPin className="h-4 w-4 text-violet-700" aria-hidden="true" />;
      case 'play':
        return <Compass className="h-4 w-4 text-amber-700" aria-hidden="true" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-tour-title"
    >
      {/* Clic fuera cierra la guía */}
      <div
        className="absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Foco luminoso sobre el elemento contextual */}
      {targetRect ? (
        <div
          aria-hidden="true"
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.56)',
          }}
          className="pointer-events-none fixed rounded-2xl ring-2 ring-emerald-500 transition-all duration-200"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 bg-slate-950/55"
        />
      )}

      {/* Tooltip contextual flotante */}
      <div
        style={tooltipStyle}
        className="fixed z-50 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl transition-all duration-200"
      >
        {targetRect && (
          <div
            aria-hidden="true"
            style={{ left: arrowLeft }}
            className={`absolute h-3 w-3 rotate-45 border-slate-200 bg-white ${
              placeAbove
                ? '-bottom-1.5 border-r border-b'
                : '-top-1.5 border-l border-t'
            }`}
          />
        )}

        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100">
              {renderStepIcon()}
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-400 tabular-nums">
                Paso {stepIdx + 1} de {HOME_HELP_STEPS.length}
              </p>
              <h3
                id="help-tour-title"
                className="font-display text-sm sm:text-base font-bold text-slate-900 leading-tight"
              >
                {step.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ayuda"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2.5 text-xs sm:text-sm text-slate-600 leading-relaxed">
          {step.description}
        </p>

        {step.details && step.details.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-slate-500">
            {step.details.map((line) => (
              <li key={line} className="flex items-start gap-1.5">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        )}

        {step.showZonePreview && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <div className="flex items-center gap-2.5">
              <svg
                viewBox="0 0 44 44"
                className="h-9 w-9 shrink-0"
                aria-hidden="true"
              >
                <rect
                  x="1"
                  y="1"
                  width="42"
                  height="42"
                  rx="8"
                  fill="#f1f5f9"
                  stroke="#cbd5e1"
                />
                <circle
                  cx="21"
                  cy="22"
                  r="14"
                  fill="rgba(16,185,129,0.14)"
                  stroke="#059669"
                  strokeWidth="1.5"
                />
                <circle
                  cx="24"
                  cy="21"
                  r="7"
                  fill="rgba(124,58,237,0.15)"
                  stroke="#7c3aed"
                  strokeWidth="1.5"
                  strokeDasharray="2 2"
                />
                <circle cx="24" cy="21" r="2.5" fill="#7c3aed" />
              </svg>
              <div>
                <p className="font-semibold text-slate-800">
                  Z1 segura → Z2 cierre
                </p>
                <p className="text-slate-500">
                  Toca el mapa para mover el centro y simula con ▶
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-1.5" aria-label="Pasos">
            {HOME_HELP_STEPS.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStepIdx(idx)}
                aria-label={`Ir al paso ${idx + 1}: ${item.title}`}
                className={`h-2 rounded-full transition-all ${
                  idx === stepIdx
                    ? 'w-5 bg-emerald-600'
                    : 'w-2 bg-slate-200 hover:bg-slate-300'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {stepIdx > 0 && (
              <button
                type="button"
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Anterior</span>
              </button>
            )}

            {stepIdx < HOME_HELP_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() =>
                  setStepIdx((i) =>
                    Math.min(HOME_HELP_STEPS.length - 1, i + 1)
                  )
                }
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <span>Siguiente</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-[38px] items-center rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Entendido
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
