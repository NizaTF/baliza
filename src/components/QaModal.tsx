import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Mail,
  MessageCircleQuestion,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  QA_CATEGORIES,
  QaCategoryFilter,
  QaCategoryKey,
  QaItem,
  loadQaItems,
} from '../lib/qaData';
import { playPixelUiClick } from '../lib/retroAudio';
import { loadProfile } from '../lib/storage';
import {
  SuggestionKind,
  resolveSuggestionRelayConfig,
  submitSuggestionViaThirdParty,
} from '../lib/suggestions';

interface QaModalProps {
  onClose: () => void;
}

export const QaModal: React.FC<QaModalProps> = ({ onClose }) => {
  const [items] = useState<QaItem[]>(() => loadQaItems());
  const [categoryFilter, setCategoryFilter] = useState<QaCategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(
    () => loadQaItems()[0]?.id ?? null
  );

  // Estado del formulario de sugerencias hacia servicio externo (terceros)
  const [sugKind, setSugKind] = useState<SuggestionKind>('suggestion');
  const [sugName, setSugName] = useState(() => loadProfile().name || '');
  const [sugMessage, setSugMessage] = useState('');
  const [sugHoneypot, setSugHoneypot] = useState('');
  const [sugSending, setSugSending] = useState(false);
  const [sugStatus, setSugStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const feedbackAnchorRef = useRef<HTMLDivElement | null>(null);

  const relayConfig = useMemo(() => resolveSuggestionRelayConfig(), []);

  const answeredCount = useMemo(
    () => items.filter((item) => item.answer.trim().length > 0).length,
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q)
      );
    });
  }, [items, categoryFilter, searchQuery]);

  const categoryLabelMap = useMemo(() => {
    const map: Record<QaCategoryKey, string> = {
      gameplay: 'Cómo jugar',
      gps: 'GPS y móvil',
      modes: 'Modos y reglas',
      voice: 'Voz y chat',
      account: 'Cuenta y datos',
      creator: 'Sobre el creador',
    };
    QA_CATEGORIES.forEach((c) => {
      map[c.id] = c.label;
    });
    return map;
  }, []);

  const handleJumpToSuggestions = () => {
    playPixelUiClick('tap');
    setSearchQuery('');
    setCategoryFilter('creator');
    setExpandedId('qa_creator_feedback');
    window.setTimeout(() => {
      feedbackAnchorRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 60);
  };

  const handleSubmitSuggestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sugSending) return;
    setSugSending(true);
    setSugStatus(null);
    const res = await submitSuggestionViaThirdParty({
      kind: sugKind,
      senderName: sugName,
      message: sugMessage,
      honeypot: sugHoneypot,
    });
    setSugSending(false);
    if (res.ok) {
      playPixelUiClick('confirm');
      setSugMessage('');
      setSugStatus({
        ok: true,
        text: '¡Gracias! Tu mensaje se ha enviado al creador de forma segura.',
      });
    } else {
      setSugStatus({
        ok: false,
        text: res.error || 'No se pudo enviar la sugerencia.',
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Preguntas frecuentes (Q&A)"
      className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
    >
      <div className="my-auto flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <MessageCircleQuestion className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 truncate">
                Preguntas frecuentes (Q&A)
              </h2>
              <p className="text-xs text-slate-500">
                {answeredCount} de {items.length} respondidas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleJumpToSuggestions}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 sm:px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
            >
              <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Sugerencias</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar Q&A"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Buscador y filtros por categoría */}
        <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-3 space-y-2.5 shrink-0">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar pregunta o palabra clave..."
              aria-label="Buscar preguntas frecuentes"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`min-h-[32px] shrink-0 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                categoryFilter === 'all'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
              }`}
            >
              Todas ({items.length})
            </button>
            {QA_CATEGORIES.map((cat) => {
              const active = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`min-h-[32px] shrink-0 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Lista de preguntas y respuestas */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {filteredItems.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-8 text-center">
              <p className="text-sm font-medium text-slate-600">
                No hay preguntas que coincidan con esa búsqueda.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
              {filteredItems.map((item) => {
                const isOpen = expandedId === item.id;
                const hasAnswer = item.answer.trim().length > 0;
                const isSuggestionItem = item.id === 'qa_creator_feedback';
                return (
                  <div
                    key={item.id}
                    ref={isSuggestionItem ? feedbackAnchorRef : undefined}
                    className="bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playPixelUiClick('tap');
                        setExpandedId((curr) =>
                          curr === item.id ? null : item.id
                        );
                      }}
                      aria-expanded={isOpen}
                      className="flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-slate-50/80"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                          <span className="text-emerald-700">
                            {categoryLabelMap[item.category]}
                          </span>
                          {!hasAnswer && (
                            <span className="text-amber-700">
                              · Pendiente de respuesta
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 leading-snug">
                          {item.question}
                        </p>
                      </div>
                      <ChevronDown
                        className={`mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {isOpen && (
                      <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-3 space-y-3">
                        {hasAnswer ? (
                          <p className="text-xs sm:text-sm leading-relaxed text-slate-700 whitespace-pre-line">
                            {item.answer}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-500">
                            Esta pregunta está pendiente de respuesta por parte del creador.
                          </p>
                        )}

                        {isSuggestionItem && (
                          <form
                            onSubmit={(e) => void handleSubmitSuggestion(e)}
                            className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                                <Mail className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                <span>Enviar mensaje al creador</span>
                              </span>
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500">
                                <ShieldCheck className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                                <span>Vía servicio externo</span>
                              </span>
                            </div>

                            {relayConfig.mode === 'unconfigured' && (
                              <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-950">
                                El buzón de sugerencias no está disponible en este momento.
                              </div>
                            )}

                            {/* Campo trampa oculto contra bots */}
                            <input
                              type="text"
                              name="_gotcha"
                              tabIndex={-1}
                              autoComplete="off"
                              value={sugHoneypot}
                              onChange={(e) => setSugHoneypot(e.target.value)}
                              className="hidden"
                              aria-hidden="true"
                            />

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div>
                                <label
                                  htmlFor="qa-sug-kind"
                                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                                >
                                  Tipo de mensaje
                                </label>
                                <select
                                  id="qa-sug-kind"
                                  value={sugKind}
                                  onChange={(e) =>
                                    setSugKind(e.target.value as SuggestionKind)
                                  }
                                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
                                >
                                  <option value="suggestion">Sugerencia o idea</option>
                                  <option value="bug">Reportar un fallo</option>
                                  <option value="other">Otro comentario</option>
                                </select>
                              </div>

                              <div>
                                <label
                                  htmlFor="qa-sug-name"
                                  className="mb-1 block text-[11px] font-semibold text-slate-600"
                                >
                                  Tu nombre o apodo (opcional)
                                </label>
                                <input
                                  id="qa-sug-name"
                                  type="text"
                                  maxLength={40}
                                  value={sugName}
                                  onChange={(e) => setSugName(e.target.value)}
                                  placeholder="Jugador anónimo"
                                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                                />
                              </div>
                            </div>

                            <div>
                              <label
                                htmlFor="qa-sug-message"
                                className="mb-1 block text-[11px] font-semibold text-slate-600"
                              >
                                Mensaje
                              </label>
                              <textarea
                                id="qa-sug-message"
                                rows={3}
                                maxLength={1200}
                                required
                                value={sugMessage}
                                onChange={(e) => {
                                  setSugMessage(e.target.value);
                                  if (sugStatus) setSugStatus(null);
                                }}
                                placeholder="Cuéntanos tu idea, mejora o qué fallo has encontrado..."
                                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                              />
                            </div>

                            {sugStatus && (
                              <p
                                role="status"
                                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                                  sugStatus.ok
                                    ? 'bg-emerald-50 text-emerald-900'
                                    : 'bg-rose-50 text-rose-800'
                                }`}
                              >
                                {sugStatus.text}
                              </p>
                            )}

                            <div className="flex items-center justify-end">
                              <button
                                type="submit"
                                disabled={
                                  sugSending ||
                                  sugMessage.trim().length < 5 ||
                                  relayConfig.mode === 'unconfigured'
                                }
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {sugSending ? 'Enviando...' : 'Enviar sugerencia'}
                                </span>
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
