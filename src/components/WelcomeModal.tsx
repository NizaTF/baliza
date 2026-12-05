import React, { useEffect, useState } from 'react';
import { Heart, MessageCircleQuestion, Sparkles, X } from 'lucide-react';
import { safeLocalGet, safeLocalSet } from '../lib/safeStorage';
import { playPixelUiClick } from '../lib/retroAudio';

interface WelcomeModalProps {
  onOpenQa?: () => void;
}

const WELCOME_SEEN_KEY = 'baliza_welcome_seen_v1';

export const WelcomeModal: React.FC<WelcomeModalProps> = ({ onOpenQa }) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const seen = safeLocalGet(WELCOME_SEEN_KEY);
    if (!seen) {
      setOpen(true);
    }
  }, []);

  const handleClose = () => {
    playPixelUiClick('confirm');
    safeLocalSet(WELCOME_SEEN_KEY, '1');
    setOpen(false);
  };

  const handleOpenQa = () => {
    handleClose();
    if (onOpenQa) {
      onOpenQa();
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bienvenida a Baliza Hunt"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs overflow-y-auto"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4.5 bg-emerald-50/70">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <Sparkles className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                Baliza Hunt
              </p>
              <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                ¡Bienvenido y muchas gracias!
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar bienvenida"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-sm text-slate-700 leading-relaxed">
          <p className="font-medium text-slate-900">
            Muchas gracias por jugar a Baliza Hunt. Este es un juego que llevaba planeando desde hace varios años, y me hace una ilusión enorme ver que por fin la gente lo juega y lo disfruta.
          </p>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2 text-xs sm:text-sm">
            <p className="flex items-center gap-2 font-bold text-emerald-950">
              <Heart className="h-4 w-4 text-rose-500 fill-rose-500 shrink-0" aria-hidden="true" />
              <span>100 % Gratuito y sin anuncios</span>
            </p>
            <p className="text-emerald-900/90">
              El juego es totalmente libre, sin publicidad ni microtransacciones de ningún tipo.
            </p>
          </div>

          <p>
            Estaría muy agradecido si me enviasis vuestras ideas, opiniones y sugerencias para juntos seguir creando la mejor versión posible de Baliza Hunt. Si queréis, podéis enviármelas de forma totalmente segura desde la sección de <strong>Q&A (Preguntas frecuentes)</strong>.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
          {onOpenQa ? (
            <button
              type="button"
              onClick={handleOpenQa}
              className="inline-flex min-h-[42px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <MessageCircleQuestion className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>Abrir Q&A y Sugerencias</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={handleClose}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-sm font-bold text-white hover:bg-emerald-700 active:scale-[0.99] transition-all shadow-md"
          >
            <span>¡Empezar a jugar!</span>
          </button>
        </div>
      </div>
    </div>
  );
};
