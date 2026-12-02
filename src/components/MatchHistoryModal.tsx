import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronRight,
  Clock,
  Eye,
  Flame,
  Footprints,
  History,
  Route,
  Share2,
  Shield,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import {
  formatActivityCalories,
  formatActivityDistance,
  formatActivityDuration,
} from '../lib/activityStats';
import {
  clearMatchHistory,
  deleteMatchHistoryEntry,
  loadMatchHistory,
  MatchHistoryEntry,
  subscribeMatchHistory,
} from '../lib/matchHistory';
import {
  generateMatchShareCardBlob,
  shareOrDownloadMatchCard,
} from '../lib/shareCardCanvas';
import { MatchRecapMap } from './MatchRecapMap';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayerCosmeticName } from './PlayerCosmeticName';

interface MatchHistoryModalProps {
  onClose: () => void;
}

function formatPlayedAt(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Reciente';
    return d.toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Reciente';
  }
}

function formatReasonLabel(entry: MatchHistoryEntry): string {
  if (entry.winReason === 'beacon_extracted') {
    return 'Baliza de extracción activada';
  }
  if (entry.winReason === 'time_expired') {
    return 'Tiempo de ronda agotado';
  }
  if (entry.winner === 'hiders') {
    return 'Todos los buscadores eliminados';
  }
  return entry.infectionModeEnabled
    ? 'Todos los fugitivos infectados'
    : 'Todos los fugitivos cazados';
}

export const MatchHistoryModal: React.FC<MatchHistoryModalProps> = ({
  onClose,
}) => {
  const [entries, setEntries] = useState<MatchHistoryEntry[]>(() =>
    loadMatchHistory()
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'scoreboard' | 'recap'>('scoreboard');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [shareCardState, setShareCardState] = useState<'idle' | 'busy' | 'done'>('idle');

  useEffect(() => {
    setShareCardState('idle');
  }, [selectedId]);

  useEffect(() => {
    const unsub = subscribeMatchHistory(() => {
      setEntries(loadMatchHistory());
    });
    return unsub;
  }, []);

  const selectedEntry =
    entries.find((item) => item.id === selectedId) ?? null;

  const handleDeleteEntry = (id: string) => {
    const next = deleteMatchHistoryEntry(id);
    setEntries(next);
    if (selectedId === id) {
      setSelectedId(null);
    }
  };

  const handleClearAll = () => {
    if (!confirmClearAll) {
      setConfirmClearAll(true);
      return;
    }
    clearMatchHistory();
    setEntries([]);
    setSelectedId(null);
    setConfirmClearAll(false);
  };

  const handleShareSelectedCard = async () => {
    if (!selectedEntry || shareCardState === 'busy') return;
    setShareCardState('busy');
    try {
      const me =
        selectedEntry.players.find((p) => p.id === selectedEntry.currentPlayerId) ??
        selectedEntry.players[0];
      const blob = await generateMatchShareCardBlob({
        didWin: selectedEntry.didWin,
        playerName: me?.name || 'Jugador',
        playerEmoji: me?.emoji || '🦊',
        myRole: selectedEntry.myRole,
        modeLabel: selectedEntry.modeLabel,
        reasonText: formatReasonLabel(selectedEntry),
        playedAtIso: selectedEntry.playedAt,
        meters: selectedEntry.meters,
        caloriesKcal: selectedEntry.caloriesKcal,
        estimatedSteps: selectedEntry.estimatedSteps,
        activeSec: selectedEntry.activeSec,
        avgSpeedKmh: selectedEntry.avgSpeedKmh,
        routePoints:
          selectedEntry.recapRoutes[selectedEntry.currentPlayerId]?.points ?? [],
        activeZones: selectedEntry.activeZones,
        extractionBeacon: selectedEntry.extractionBeacon,
      });
      await shareOrDownloadMatchCard(
        blob,
        `baliza-hunt-${selectedEntry.didWin ? 'victoria' : 'resumen'}.png`,
        `${selectedEntry.didWin ? 'Victoria' : 'Resumen'} en Baliza Hunt`
      );
      setShareCardState('done');
      window.setTimeout(() => setShareCardState('idle'), 2400);
    } catch {
      setShareCardState('idle');
    }
  };

  const hiders = selectedEntry
    ? selectedEntry.players.filter(
        (p) => (selectedEntry.roles[p.id] ?? 'hider') === 'hider'
      )
    : [];
  const seekers = selectedEntry
    ? selectedEntry.players.filter(
        (p) => (selectedEntry.roles[p.id] ?? 'hider') === 'seeker'
      )
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Historial de partidas"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4 backdrop-blur-xs overflow-y-auto"
    >
      <div
        className={`my-auto flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all ${
          selectedEntry && detailTab === 'recap' ? 'max-w-2xl' : 'max-w-lg'
        }`}
      >
        {/* Cabecera */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {selectedEntry ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setDetailTab('scoreboard');
                }}
                aria-label="Volver al listado"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <History className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 truncate">
                {selectedEntry
                  ? selectedEntry.didWin
                    ? 'Victoria · Detalle'
                    : 'Derrota · Detalle'
                  : 'Historial de partidas'}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {selectedEntry
                  ? `${formatPlayedAt(selectedEntry.playedAt)} · ${selectedEntry.modeLabel}`
                  : `${entries.length} ${
                      entries.length === 1 ? 'partida guardada' : 'partidas guardadas'
                    } en este móvil`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar historial"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Cuerpo */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!selectedEntry ? (
            entries.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 px-5 py-10 text-center space-y-2">
                <History
                  className="mx-auto h-8 w-8 text-slate-400"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-slate-900">
                  Aún no hay partidas guardadas
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                  Al terminar cada partida real se guardarán aquí tu distancia, calorías, marcador y la repetición completa de recorridos.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  {entries.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(item.id);
                          setDetailTab('scoreboard');
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left min-h-[44px]"
                      >
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                            item.didWin
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          <Trophy className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                            <span
                              className={
                                item.didWin ? 'text-emerald-700' : 'text-rose-700'
                              }
                            >
                              {item.didWin ? 'Victoria' : 'Derrota'}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="truncate font-semibold text-slate-800">
                              {item.myRole === 'seeker' ? 'Buscador' : 'Fugitivo'}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-500 font-mono tabular-nums">
                            {formatPlayedAt(item.playedAt)} ·{' '}
                            {formatActivityDistance(item.meters)} ·{' '}
                            {item.caloriesKcal} kcal · {item.players.length} jug.
                          </p>
                        </div>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(item.id)}
                        aria-label="Eliminar partida del historial"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-500">
                    Se conservan hasta las últimas 15 partidas.
                  </span>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                      confirmClearAll
                        ? 'bg-rose-600 text-white hover:bg-rose-700'
                        : 'text-rose-600 hover:bg-rose-50'
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {confirmClearAll ? 'Confirmar borrado' : 'Vaciar historial'}
                    </span>
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-4">
              {/* Pestañas Marcador / Recorridos */}
              <div
                role="tablist"
                aria-label="Vistas de partida guardada"
                className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === 'scoreboard'}
                  onClick={() => setDetailTab('scoreboard')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    detailTab === 'scoreboard'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Marcador</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailTab === 'recap'}
                  onClick={() => setDetailTab('recap')}
                  className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                    detailTab === 'recap'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Route className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Recorridos</span>
                </button>
              </div>

              {detailTab === 'recap' ? (
                <MatchRecapMap
                  players={selectedEntry.players}
                  roles={selectedEntry.roles}
                  caughtMap={selectedEntry.caughtMap}
                  infectedMap={selectedEntry.infectedMap}
                  recapRoutes={selectedEntry.recapRoutes}
                  activeZones={selectedEntry.activeZones}
                  extractionBeacon={selectedEntry.extractionBeacon}
                  matchDurationSec={selectedEntry.matchDurationSec}
                  matchStartedAt={selectedEntry.matchStartedAt}
                  rouletteDurationMs={selectedEntry.rouletteDurationMs}
                  playerCosmetics={selectedEntry.playerCosmetics}
                />
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`flex flex-1 min-w-[200px] items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium ${
                        selectedEntry.winner === 'hiders'
                          ? 'bg-emerald-50 text-emerald-900'
                          : 'bg-rose-50 text-rose-900'
                      }`}
                    >
                      <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{formatReasonLabel(selectedEntry)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleShareSelectedCard()}
                      disabled={shareCardState === 'busy'}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 shrink-0"
                    >
                      <Share2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span>
                        {shareCardState === 'busy'
                          ? 'Generando...'
                          : shareCardState === 'done'
                          ? 'Tarjeta lista ✓'
                          : 'Compartir tarjeta'}
                      </span>
                    </button>
                  </div>

                  {/* Actividad física */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                        <Activity
                          className="h-3.5 w-3.5 text-emerald-600"
                          aria-hidden="true"
                        />
                        <span>Tu actividad</span>
                      </span>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-500">
                        {formatActivityDuration(selectedEntry.activeSec)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 divide-x divide-slate-200 text-center">
                      <div className="px-1">
                        <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-slate-900">
                          {formatActivityDistance(selectedEntry.meters)}
                        </p>
                        <p className="inline-flex items-center justify-center gap-1 text-[11px] text-slate-500">
                          <Footprints
                            className="h-3 w-3 text-sky-600"
                            aria-hidden="true"
                          />
                          <span>Distancia</span>
                        </p>
                      </div>
                      <div className="px-1">
                        <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-slate-900">
                          {formatActivityCalories(selectedEntry.caloriesKcal)}
                        </p>
                        <p className="inline-flex items-center justify-center gap-1 text-[11px] text-slate-500">
                          <Flame
                            className="h-3 w-3 text-orange-600"
                            aria-hidden="true"
                          />
                          <span>Quemadas</span>
                        </p>
                      </div>
                      <div className="px-1">
                        <p className="font-mono text-sm sm:text-base font-bold tabular-nums text-slate-900">
                          {selectedEntry.estimatedSteps.toLocaleString('es-ES')}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Pasos · {selectedEntry.avgSpeedKmh.toFixed(1)} km/h
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Equipos */}
                  <div className="space-y-4">
                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Fugitivos ({hiders.length})</span>
                      </p>
                      <ul className="divide-y divide-slate-100 border-t border-slate-100">
                        {hiders.map((p) => {
                          const caught = selectedEntry.caughtMap[p.id];
                          const pCos = selectedEntry.playerCosmetics[p.id];
                          return (
                            <li
                              key={p.id}
                              className="flex items-center justify-between gap-2 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <PlayerAvatar
                                  emoji={p.emoji}
                                  color={p.color}
                                  size="sm"
                                  name={p.name}
                                  eliminated={Boolean(caught)}
                                  avatarEffectId={pCos?.avatarEffectId}
                                  platinumAvatar={pCos?.platinumAvatar}
                                />
                                <PlayerCosmeticName
                                  name={p.name}
                                  cosmetics={pCos}
                                  eliminated={Boolean(caught)}
                                  compactTitle
                                />
                              </div>
                              <span
                                className={`text-xs font-medium shrink-0 ${
                                  caught ? 'text-slate-500' : 'text-emerald-700'
                                }`}
                              >
                                {caught ? 'Eliminado' : 'A salvo'}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div>
                      <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Buscadores ({seekers.length})</span>
                      </p>
                      <ul className="divide-y divide-slate-100 border-t border-slate-100">
                        {seekers.map((p) => {
                          const caught = selectedEntry.caughtMap[p.id];
                          const pCos = selectedEntry.playerCosmetics[p.id];
                          const catchesCount =
                            Object.values(selectedEntry.caughtMap).filter(
                              (c) => c.byPlayerId === p.id
                            ).length +
                            Object.values(selectedEntry.infectedMap).filter(
                              (c) => c.byPlayerId === p.id
                            ).length;
                          return (
                            <li
                              key={p.id}
                              className="flex items-center justify-between gap-2 py-2"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <PlayerAvatar
                                  emoji={p.emoji}
                                  color={p.color}
                                  size="sm"
                                  name={p.name}
                                  eliminated={Boolean(caught)}
                                  avatarEffectId={pCos?.avatarEffectId}
                                  platinumAvatar={pCos?.platinumAvatar}
                                />
                                <PlayerCosmeticName
                                  name={p.name}
                                  cosmetics={pCos}
                                  eliminated={Boolean(caught)}
                                  compactTitle
                                />
                              </div>
                              <span className="text-xs font-medium text-slate-600 font-mono tabular-nums shrink-0">
                                {catchesCount}{' '}
                                {catchesCount === 1 ? 'captura' : 'capturas'}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
