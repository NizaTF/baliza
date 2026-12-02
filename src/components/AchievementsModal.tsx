import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Flame, Footprints, Gift, RotateCcw, Trophy, X } from 'lucide-react';
import {
  ACHIEVEMENT_CATEGORY_LABELS,
  AchievementCategory,
  loadStatsAndAchievements,
  resetAllAchievements,
  subscribeAchievements,
} from '../lib/achievements';
import {
  cosmeticKindLabel,
  getCosmeticsForAchievement,
} from '../lib/cosmetics';

interface AchievementsModalProps {
  onClose: () => void;
}

const CATEGORY_ORDER: AchievementCategory[] = [
  'presets',
  'infection',
  'objectives',
  'tactics',
  'career',
];

export const AchievementsModal: React.FC<AchievementsModalProps> = ({
  onClose,
}) => {
  const [refreshTick, setRefreshTick] = useState(0);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  useEffect(
    () => subscribeAchievements(() => setRefreshTick((v) => v + 1)),
    []
  );

  const { stats, achievements } = useMemo(
    () => loadStatsAndAchievements(),
    [refreshTick]
  );
  const unlockedCount = achievements.filter((a) => a.unlocked).length;
  const hasAnyProgress =
    unlockedCount > 0 ||
    stats.matchesPlayed > 0 ||
    stats.totalMeters > 0 ||
    stats.abilitiesUsed > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Logros y estadísticas"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/55 p-0 sm:p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Award className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                Logros y estadísticas
              </h2>
              <p className="text-xs text-slate-500">
                {unlockedCount} de {achievements.length} desafíos · Equipa recompensas en Ajustes
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar logros"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {/* Resumen numérico */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <Trophy className="mx-auto h-4 w-4 text-emerald-600" aria-hidden="true" />
              <p className="mt-1 font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900">
                {stats.wins}/{stats.matchesPlayed}
              </p>
              <p className="text-[11px] font-medium text-slate-500">Victorias</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <Footprints className="mx-auto h-4 w-4 text-sky-600" aria-hidden="true" />
              <p className="mt-1 font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900">
                {stats.totalMeters >= 1000
                  ? `${(stats.totalMeters / 1000).toFixed(1)} km`
                  : `${stats.totalMeters} m`}
              </p>
              <p className="text-[11px] font-medium text-slate-500">Distancia</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <Flame className="mx-auto h-4 w-4 text-orange-600" aria-hidden="true" />
              <p className="mt-1 font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900">
                {Math.round(stats.totalCaloriesKcal).toLocaleString('es-ES')}
              </p>
              <p className="text-[11px] font-medium text-slate-500">kcal totales</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              <Award className="mx-auto h-4 w-4 text-amber-600" aria-hidden="true" />
              <p className="mt-1 font-mono text-base sm:text-lg font-bold tabular-nums text-slate-900">
                {stats.bestWinStreak}
              </p>
              <p className="text-[11px] font-medium text-slate-500">Mejor racha</p>
            </div>
          </div>

          {resetNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              {resetNotice}
            </div>
          )}

          {confirmingReset ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 space-y-2.5">
              <p className="text-xs font-semibold text-rose-900">
                ¿Seguro que quieres resetear todos tus logros y estadísticas a 0? Esta acción no se puede deshacer.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="min-h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAllAchievements();
                    setConfirmingReset(false);
                    setResetNotice('Logros y estadísticas reiniciados a 0.');
                    setRefreshTick((v) => v + 1);
                  }}
                  className="min-h-[34px] rounded-lg bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700"
                >
                  Sí, resetear todo
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5">
              <span className="text-xs text-slate-500">
                {hasAnyProgress
                  ? 'Las partidas en modo debug no cuentan.'
                  : 'Sin progreso acumulado (modo debug excluido).'}
              </span>
              <button
                type="button"
                disabled={!hasAnyProgress}
                onClick={() => {
                  setResetNotice(null);
                  setConfirmingReset(true);
                }}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Resetear logros</span>
              </button>
            </div>
          )}

          {/* Logros agrupados por categoría */}
          <div className="space-y-5">
            {CATEGORY_ORDER.map((category) => {
              const items = achievements.filter((a) => a.category === category);
              if (items.length === 0) return null;
              const catUnlocked = items.filter((a) => a.unlocked).length;
              return (
                <section key={category} className="space-y-2">
                  <div className="flex items-center justify-between px-0.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {ACHIEVEMENT_CATEGORY_LABELS[category]}
                    </h3>
                    <span className="font-mono text-[11px] font-semibold text-slate-400">
                      {catUnlocked}/{items.length}
                    </span>
                  </div>

                  <ul className="space-y-2">
                    {items.map((item) => {
                      const pct = Math.min(
                        100,
                        Math.round((item.current / item.target) * 100)
                      );
                      const isPlatinum = item.id === 'platinum_master';
                      const rewards = getCosmeticsForAchievement(item.id);
                      return (
                        <li
                          key={item.id}
                          className={`rounded-xl border p-3.5 transition-colors ${
                            item.unlocked
                              ? isPlatinum
                                ? 'border-amber-300 bg-amber-50/70'
                                : 'border-emerald-200 bg-emerald-50/40'
                              : isPlatinum
                              ? 'border-amber-200/70 bg-amber-50/20'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <span
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base ${
                                  item.unlocked
                                    ? isPlatinum
                                      ? 'bg-amber-200/80'
                                      : 'bg-emerald-100'
                                    : 'bg-slate-100 grayscale opacity-70'
                                }`}
                                aria-hidden="true"
                              >
                                {item.icon}
                              </span>
                              <div className="min-w-0 space-y-1">
                                <p className="text-sm font-semibold text-slate-900">
                                  {item.title}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {item.description}
                                </p>
                                {rewards.length > 0 && (
                                  <div className="flex flex-wrap gap-1 pt-0.5">
                                    {rewards.map((rw) => (
                                      <span
                                        key={rw.id}
                                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                          item.unlocked
                                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                            : 'border-slate-200 bg-slate-50 text-slate-600'
                                        }`}
                                      >
                                        <Gift className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        <span>
                                          {cosmeticKindLabel(rw.kind)}: {rw.label}
                                        </span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            {item.unlocked ? (
                              <CheckCircle2
                                className={`h-5 w-5 shrink-0 ${
                                  isPlatinum
                                    ? 'text-amber-600'
                                    : 'text-emerald-600'
                                }`}
                                aria-label="Desbloqueado"
                              />
                            ) : (
                              <span className="font-mono text-xs font-semibold tabular-nums text-slate-500 shrink-0">
                                {Math.min(item.current, item.target).toLocaleString('es-ES')}/
                                {item.target.toLocaleString('es-ES')}
                              </span>
                            )}
                          </div>

                          {!item.unlocked && (
                            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  isPlatinum ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
