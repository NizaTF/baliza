import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Award,
  Check,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Footprints,
  History,
  Lock,
  MessageCircleQuestion,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Timer,
  Upload,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AchievementsModal } from './AchievementsModal';
import { MatchHistoryModal } from './MatchHistoryModal';
import { PermissionsDiagnosticModal } from './PermissionsDiagnosticModal';
import { QaModal } from './QaModal';
import {
  loadStatsAndAchievements,
  subscribeAchievements,
} from '../lib/achievements';
import {
  formatActivityCalories,
  formatActivityDistance,
  formatActivityDuration,
} from '../lib/activityStats';
import {
  AVATAR_EFFECT_COSMETICS,
  CosmeticKind,
  NAME_EFFECT_COSMETICS,
  getAchievementTitleById,
  sanitizeEquippedCosmetics,
} from '../lib/cosmetics';
import { PlatinumCustomizer, PlatinumTab } from './PlatinumCustomizer';
import { DebugUnlockModal } from './DebugUnlockModal';
import {
  APP_AUTHOR,
  APP_VERSION,
  AppFont,
  AppPreferences,
  AppTheme,
  BUY_ME_A_COFFEE_URL,
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
  subscribePreferences,
  syncDebugCosmeticsOnToggle,
  triggerHaptic,
} from '../lib/preferences';
import {
  exportBalizaBackupJson,
  importBalizaBackupJson,
} from '../lib/profileBackup';
import {
  playMusicPreviewSample,
  playPixelUiClick,
  playSecretUnlockChime,
  unlockRetroAudio,
} from '../lib/retroAudio';
import {
  isSecretSandboxUnlocked,
  setSecretSandboxUnlocked,
  subscribeSecretSandbox,
} from '../lib/soloSandbox';
import { loadProfile } from '../lib/storage';
import { PlayerCosmetics, PlayerProfile } from '../types/game';
import { PlayerAvatar } from './PlayerAvatar';
import { PlayerCosmeticName } from './PlayerCosmeticName';
import { ProfileCustomizer } from './ProfileCustomizer';
import { ShareAppButton } from './ShareAppButton';

interface SettingsPanelProps {
  onClose?: () => void;
  asModal?: boolean;
  profile?: PlayerProfile;
  onProfileChange?: (next: PlayerProfile) => void;
  isInRoom?: boolean;
  onOpenAchievements?: () => void;
  onOpenHistory?: () => void;
  onOpenDiagnostic?: () => void;
  onOpenQa?: () => void;
}

const THEME_OPTIONS: Array<{ id: AppTheme; label: string; hint: string }> = [
  { id: 'light', label: 'Claro', hint: 'Fondo limpio estándar para uso diario.' },
  { id: 'warm', label: 'Crema', hint: 'Tono cálido suave para descansar la vista.' },
  { id: 'sunlight', label: 'Sol', hint: 'Alto contraste reforzado para exterior bajo luz directa.' },
  { id: 'dark', label: 'Oscuro', hint: 'Pizarra oscura equilibrada para jugar de noche.' },
  { id: 'midnight', label: 'Táctico', hint: 'Negro OLED profundo con contraste máximo y ahorro de pantalla.' },
];

const FONT_OPTIONS: Array<{ id: AppFont; label: string; previewFont: string }> = [
  { id: 'sans', label: 'Moderna', previewFont: '"Plus Jakarta Sans", sans-serif' },
  { id: 'rounded', label: 'Redonda', previewFont: '"Nunito", sans-serif' },
  { id: 'mono', label: 'Técnica', previewFont: '"JetBrains Mono", monospace' },
  { id: 'serif', label: 'Clásica', previewFont: '"Lora", serif' },
];

interface SimpleSwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
}

const SimpleSwitch: React.FC<SimpleSwitchProps> = ({
  checked,
  onToggle,
  ariaLabel,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={onToggle}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors ${
      checked ? 'bg-emerald-600' : 'bg-slate-300'
    }`}
  >
    <span
      className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
        checked ? 'translate-x-5' : 'translate-x-0'
      }`}
    />
  </button>
);

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  onClose,
  asModal = false,
  profile,
  onProfileChange,
  isInRoom = false,
  onOpenAchievements,
  onOpenHistory,
  onOpenDiagnostic,
  onOpenQa,
}) => {
  const [prefs, setPrefs] = useState<AppPreferences>(() => loadPreferences());
  const [settingsTab, setSettingsTab] = useState<
    'perfil' | 'aspecto' | 'audio' | 'datos'
  >(() => (profile ? 'perfil' : 'aspecto'));
  const [localAchievementsOpen, setLocalAchievementsOpen] = useState(false);
  const [localHistoryOpen, setLocalHistoryOpen] = useState(false);
  const [localDiagnosticOpen, setLocalDiagnosticOpen] = useState(false);
  const [localQaOpen, setLocalQaOpen] = useState(false);
  const [cosmeticTab, setCosmeticTab] = useState<CosmeticKind>('nameEffect');
  const [platinumModalTab, setPlatinumModalTab] = useState<PlatinumTab | null>(null);
  const [showDebugModal, setShowDebugModal] = useState(false);
  const [showPasteBackup, setShowPasteBackup] = useState(false);
  const [pasteBackupText, setPasteBackupText] = useState('');
  const [backupCopied, setBackupCopied] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);
  const [debugUnlockAll, setDebugUnlockAll] = useState(() =>
    isSecretSandboxUnlocked()
  );
  const secretTapRef = useRef<{ count: number; lastMs: number }>({
    count: 0,
    lastMs: 0,
  });
  const armedUntilRef = useRef<number>(0);

  const [achievementsVersion, setAchievementsVersion] = useState(0);

  useEffect(() => subscribePreferences(setPrefs), []);
  useEffect(() => subscribeSecretSandbox(setDebugUnlockAll), []);
  useEffect(
    () => subscribeAchievements(() => setAchievementsVersion((v) => v + 1)),
    []
  );

  const { stats: playerStats, unlockedAchievementIds } = useMemo(() => {
    const { stats, achievements } = loadStatsAndAchievements();
    return {
      stats,
      unlockedAchievementIds: new Set(
        achievements.filter((a) => a.unlocked).map((a) => a.id)
      ),
    };
  }, [localAchievementsOpen, achievementsVersion]);

  const equippedCosmetics = useMemo(
    () =>
      sanitizeEquippedCosmetics(
        prefs.equippedCosmetics,
        unlockedAchievementIds,
        debugUnlockAll
      ),
    [prefs.equippedCosmetics, unlockedAchievementIds, debugUnlockAll]
  );

  const previewProfile = useMemo(
    () => profile ?? loadProfile(),
    [profile]
  );

  const handleVersionTap = () => {
    const now = Date.now();
    if (now - secretTapRef.current.lastMs > 2500) {
      secretTapRef.current.count = 0;
    }
    secretTapRef.current.count += 1;
    secretTapRef.current.lastMs = now;
    if (secretTapRef.current.count >= 5) {
      secretTapRef.current.count = 0;
      if (debugUnlockAll) {
        armedUntilRef.current = 0;
        unlockRetroAudio();
        playPixelUiClick('toggle');
        setShowDebugModal(true);
      } else {
        armedUntilRef.current = now + 15000;
      }
    }
  };

  const handleBuyMeACoffeeClick = (
    e: React.MouseEvent<HTMLAnchorElement>
  ) => {
    const now = Date.now();
    if (now <= armedUntilRef.current) {
      e.preventDefault();
      armedUntilRef.current = 0;
      secretTapRef.current = { count: 0, lastMs: 0 };
      unlockRetroAudio();
      playPixelUiClick('toggle');
      setShowDebugModal(true);
    }
  };

  const updatePrefs = (patch: Partial<AppPreferences>) => {
    const next = savePreferences({ ...prefs, ...patch });
    setPrefs(next);
  };

  const handleDownloadBackup = () => {
    try {
      const json = exportBalizaBackupJson(APP_VERSION);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `baliza-hunt-copia-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        ok: true,
        message: 'Archivo de copia de seguridad descargado.',
      });
    } catch {
      setBackupFeedback({
        ok: false,
        message: 'No se pudo descargar el archivo en este navegador.',
      });
    }
  };

  const handleCopyBackupJson = async () => {
    try {
      const json = exportBalizaBackupJson(APP_VERSION);
      await navigator.clipboard.writeText(json);
      setBackupCopied(true);
      setTimeout(() => setBackupCopied(false), 2000);
      setBackupFeedback({
        ok: true,
        message: 'Copia copiada al portapapeles.',
      });
    } catch {
      setBackupFeedback({
        ok: false,
        message: 'No pudimos copiar al portapapeles. Usa «Descargar .json».',
      });
    }
  };

  const handleApplyBackupRaw = (raw: string) => {
    try {
      const summary = importBalizaBackupJson(raw);
      if (onProfileChange) {
        onProfileChange(summary.profile);
      }
      setPrefs(loadPreferences());
      setShowPasteBackup(false);
      setPasteBackupText('');
      setBackupFeedback({
        ok: true,
        message: `Copia restaurada: ${summary.achievementsCount} logros, ${summary.matchesRestored} partidas y ${summary.presetsRestored} modos.`,
      });
    } catch (err) {
      setBackupFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'No se pudo importar la copia de seguridad.',
      });
    }
  };

  const handleBackupFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleApplyBackupRaw(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const isAllAudioMuted = !prefs.musicEnabled && !prefs.sfxEnabled;

  const trimmedNameLength = profile ? profile.name.trim().length : 0;
  const profileNameError =
    profile && trimmedNameLength < 2 && (isInRoom || trimmedNameLength > 0)
      ? 'Mínimo 2 letras.'
      : null;

  const content = (
    <div className="clean-card overflow-hidden">
      {/* Cabecera */}
      <div className="border-b border-slate-100 px-4 py-4 sm:px-6 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Configuración
            </h1>
            <p className="text-xs text-slate-500">
              Todo ordenado por pestañas para llegar en un toque.
            </p>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar configuración"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Secciones de configuración"
          className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1"
        >
          {(
            [
              { id: 'perfil' as const, label: 'Perfil', Icon: User },
              { id: 'aspecto' as const, label: 'Aspecto', Icon: Palette },
              { id: 'audio' as const, label: 'Sonido', Icon: Volume2 },
              { id: 'datos' as const, label: 'Datos', Icon: Activity },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = settingsTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSettingsTab(id)}
                className={`inline-flex min-h-[40px] flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 rounded-lg px-1.5 py-1 text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="divide-y divide-slate-100 px-4 sm:px-6">
        {/* PESTAÑA PERFIL: jugador y cosméticos */}
        {settingsTab === 'perfil' && profile && onProfileChange && (
          <section className="py-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Perfil de jugador
              </h2>
              <span className="text-[11px] font-medium text-slate-500">
                {isInRoom
                  ? 'Se sincroniza automáticamente con la sala'
                  : 'Guardado en tu dispositivo'}
              </span>
            </div>

            <ProfileCustomizer
              profile={profile}
              onChange={onProfileChange}
              defaultExpanded={true}
              nameError={profileNameError}
            />
          </section>
        )}

        {/* 0.5. Colores de texto y efectos de icono desbloqueables por logros */}
        {settingsTab === 'perfil' && (
          <section className="py-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Colores de texto y efectos de icono
              </h2>
              {debugUnlockAll && (
                <button
                  type="button"
                  onClick={() => setShowDebugModal(true)}
                  className="text-[11px] font-medium text-slate-400 hover:text-slate-600"
                >
                  Modo Lab
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() =>
                  setPlatinumModalTab(
                    cosmeticTab === 'avatarEffect' ? 'avatar' : 'name'
                  )
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Personalizar Platino</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onOpenAchievements) {
                    onOpenAchievements();
                  } else {
                    setLocalAchievementsOpen(true);
                  }
                }}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Ver logros
              </button>
            </div>
          </div>

          {/* Vista previa equipada */}
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <PlayerAvatar
              emoji={previewProfile.emoji}
              color={previewProfile.color}
              size="md"
              name={previewProfile.name || 'Jugador'}
              photoUrl={previewProfile.avatarPhoto}
              avatarEffectId={equippedCosmetics.avatarEffectId}
              platinumAvatar={equippedCosmetics.platinumAvatar}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-slate-500">
                Vista previa equipada
              </p>
              <PlayerCosmeticName
                name={previewProfile.name.trim() || 'Tu nombre'}
                cosmetics={equippedCosmetics}
                className="text-sm font-bold text-slate-900"
              />
            </div>
            {(equippedCosmetics.nameEffectId === 'name_platino' ||
              equippedCosmetics.avatarEffectId === 'avatar_platino') && (
              <button
                type="button"
                onClick={() =>
                  setPlatinumModalTab(
                    equippedCosmetics.avatarEffectId === 'avatar_platino' &&
                      cosmeticTab === 'avatarEffect'
                      ? 'avatar'
                      : 'name'
                  )
                }
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar 100%</span>
              </button>
            )}
          </div>

          {/* Pestañas Color de texto / Efecto de icono */}
          <div
            role="tablist"
            aria-label="Categoría de cosméticos"
            className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1"
          >
            {(
              [
                {
                  id: 'nameEffect' as CosmeticKind,
                  label: 'Color de texto',
                  count: debugUnlockAll
                    ? NAME_EFFECT_COSMETICS.length
                    : NAME_EFFECT_COSMETICS.filter((c) =>
                        unlockedAchievementIds.has(c.unlockAchievementId)
                      ).length,
                  total: NAME_EFFECT_COSMETICS.length,
                },
                {
                  id: 'avatarEffect' as CosmeticKind,
                  label: 'Efecto de icono',
                  count: debugUnlockAll
                    ? AVATAR_EFFECT_COSMETICS.length
                    : AVATAR_EFFECT_COSMETICS.filter((c) =>
                        unlockedAchievementIds.has(c.unlockAchievementId)
                      ).length,
                  total: AVATAR_EFFECT_COSMETICS.length,
                },
              ]
            ).map((tab) => {
              const active = cosmeticTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCosmeticTab(tab.id)}
                  className={`min-h-[36px] rounded-lg px-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label} ({tab.count}/{tab.total})
                </button>
              );
            })}
          </div>

          {/* Lista de cosméticos de la pestaña */}
          {(() => {
            const list =
              cosmeticTab === 'nameEffect'
                ? NAME_EFFECT_COSMETICS
                : AVATAR_EFFECT_COSMETICS;
            const currentId =
              cosmeticTab === 'nameEffect'
                ? equippedCosmetics.nameEffectId
                : equippedCosmetics.avatarEffectId;
            const handleEquip = (nextId?: string) => {
              unlockRetroAudio();
              playPixelUiClick('confirm');
              triggerHaptic(14);
              const nextCosmetics: PlayerCosmetics = {
                ...equippedCosmetics,
                ...(prefs.equippedCosmetics.platinumName
                  ? { platinumName: prefs.equippedCosmetics.platinumName }
                  : {}),
                ...(prefs.equippedCosmetics.platinumAvatar
                  ? { platinumAvatar: prefs.equippedCosmetics.platinumAvatar }
                  : {}),
              };
              if (cosmeticTab === 'nameEffect') {
                if (nextId) nextCosmetics.nameEffectId = nextId;
                else delete nextCosmetics.nameEffectId;
              } else {
                if (nextId) nextCosmetics.avatarEffectId = nextId;
                else delete nextCosmetics.avatarEffectId;
              }
              updatePrefs({ equippedCosmetics: nextCosmetics });
            };

            return (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 max-h-68 overflow-y-auto pr-0.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => handleEquip(undefined)}
                    className={`flex min-h-[48px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                      !currentId
                        ? 'border-emerald-500 bg-emerald-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {cosmeticTab === 'nameEffect'
                          ? 'Color estándar'
                          : 'Marco estándar'}
                      </p>
                      <p className="text-[11px] text-slate-500">Por defecto</p>
                    </div>
                    {!currentId && (
                      <Check className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    )}
                  </button>

                  {list.map((item) => {
                    const unlocked =
                      debugUnlockAll ||
                      unlockedAchievementIds.has(item.unlockAchievementId);
                    const selected = currentId === item.id;
                    const reqTitle = getAchievementTitleById(item.unlockAchievementId);
                    const isPlatinumItem =
                      item.id === 'name_platino' || item.id === 'avatar_platino';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!unlocked}
                        onClick={() => handleEquip(item.id)}
                        className={`flex min-h-[56px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                          selected
                            ? 'border-emerald-500 bg-emerald-50/70'
                            : unlocked
                            ? 'border-slate-200 bg-white hover:bg-slate-50'
                            : 'border-slate-200 bg-slate-50/70 opacity-65 cursor-not-allowed'
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          {item.kind === 'nameEffect' ? (
                            <PlayerCosmeticName
                              name={item.label}
                              cosmetics={{
                                nameEffectId: item.id,
                                platinumName: prefs.equippedCosmetics.platinumName,
                              }}
                              className="text-xs font-bold text-slate-900"
                            />
                          ) : (
                            <div className="flex items-center gap-2.5">
                              <PlayerAvatar
                                emoji={previewProfile.emoji}
                                color={previewProfile.color}
                                size="sm"
                                photoUrl={previewProfile.avatarPhoto}
                                avatarEffectId={item.id}
                                platinumAvatar={prefs.equippedCosmetics.platinumAvatar}
                              />
                              <span className="truncate text-xs font-semibold text-slate-900">
                                {item.label}
                              </span>
                            </div>
                          )}
                          <p className="truncate text-[11px] text-slate-500">
                            {unlockedAchievementIds.has(item.unlockAchievementId)
                              ? item.description
                              : debugUnlockAll
                              ? `Modo Lab · Logro: ${reqTitle}`
                              : `Logro: ${reqTitle}`}
                          </p>
                        </div>

                        {selected ? (
                          <Check
                            className="h-4 w-4 shrink-0 text-emerald-600"
                            aria-label="Equipado"
                          />
                        ) : !unlocked ? (
                          <Lock
                            className="h-3.5 w-3.5 shrink-0 text-slate-400"
                            aria-label={isPlatinumItem ? 'Platino bloqueado' : 'Bloqueado'}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Acceso directo al Estudio Platino 100% personalizable */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200/80 bg-amber-50/50 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900">
                      Recompensa de todos los logros · 100 % personalizable
                    </p>
                    <p className="text-[11px] text-slate-600">
                      Elige tus propios colores, degradados, animación, patrón e insignia.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setPlatinumModalTab(
                        cosmeticTab === 'avatarEffect' ? 'avatar' : 'name'
                      )
                    }
                    className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 px-3 text-xs font-bold text-slate-950 hover:bg-amber-400"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {debugUnlockAll || unlockedAchievementIds.has('platinum_master')
                        ? 'Personalizar 100 %'
                        : 'Probar estudio'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}
          </section>
        )}

        {/* PESTAÑA DATOS: actividad acumulada, diagnóstico, backup y créditos */}
        {settingsTab === 'datos' && (
          <section className="py-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900">
                Tu actividad acumulada
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (onOpenHistory) {
                    onOpenHistory();
                  } else {
                    setLocalHistoryOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:underline"
              >
                <History className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Historial</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onOpenAchievements) {
                    onOpenAchievements();
                  } else {
                    setLocalAchievementsOpen(true);
                  }
                }}
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                Ver logros ({unlockedAchievementIds.size})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Footprints className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                <span>Distancia total</span>
              </div>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                {formatActivityDistance(playerStats.totalMeters)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                Mejor: {formatActivityDistance(playerStats.bestMatchMeters)}
              </p>
            </div>

            <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 sm:col-span-1">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Flame className="h-3.5 w-3.5 text-orange-600" aria-hidden="true" />
                <span>Calorías quemadas</span>
              </div>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                {formatActivityCalories(playerStats.totalCaloriesKcal)}
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                Récord: {playerStats.bestMatchCaloriesKcal.toLocaleString('es-ES')} kcal
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <Timer className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Pasos y tiempo</span>
              </div>
              <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900">
                {playerStats.totalSteps.toLocaleString('es-ES')} pasos
              </p>
              <p className="text-[11px] font-mono tabular-nums text-slate-500">
                Activo: {formatActivityDuration(playerStats.totalActiveSec)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span className="font-mono tabular-nums">
              Partidas: <strong className="text-slate-800">{playerStats.matchesPlayed}</strong> · Victorias:{' '}
              <strong className="text-slate-800">{playerStats.wins}</strong> · Capturas:{' '}
              <strong className="text-slate-800">{playerStats.totalCatches + playerStats.totalInfections}</strong>
            </span>
            <span className="text-[11px] text-slate-400">
              Solo partidas reales (sin modo debug)
            </span>
          </div>
          </section>
        )}

        {/* PESTAÑA ASPECTO: tema, fuente, escala y mapa */}
        {settingsTab === 'aspecto' && (
          <section className="py-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Apariencia</h2>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500">Tema</p>
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:grid-cols-5">
              {THEME_OPTIONS.map((opt) => {
                const active = prefs.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePrefs({ theme: opt.id })}
                    className={`min-h-[38px] rounded-lg px-2 text-xs sm:text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-500">
              {THEME_OPTIONS.find((t) => t.id === prefs.theme)?.hint}
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-500">Fuente</p>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:grid-cols-4">
              {FONT_OPTIONS.map((opt) => {
                const active = prefs.font === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePrefs({ font: opt.id })}
                    style={{ fontFamily: opt.previewFont }}
                    className={`min-h-[38px] rounded-lg px-2 text-xs sm:text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-500">
              Tamaño de texto y botones
            </p>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              {(
                [
                  { id: 'normal' as const, label: 'Normal' },
                  { id: 'large' as const, label: 'Grande (fácil lectura)' },
                ]
              ).map((opt) => {
                const active = prefs.uiScale === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updatePrefs({ uiScale: opt.id })}
                    className={`min-h-[38px] rounded-lg px-2 text-xs sm:text-sm font-semibold transition-colors ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5 border-t border-slate-100 pt-4">
              <p className="text-sm font-semibold text-slate-900">
                Orientación del mapa
              </p>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                {(
                  [
                    { id: 'north' as const, label: 'Norte arriba' },
                    { id: 'heading' as const, label: 'Hacia donde miro' },
                  ]
                ).map((opt) => {
                  const active = prefs.mapOrientation === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updatePrefs({ mapOrientation: opt.id })}
                      className={`min-h-[38px] rounded-lg px-2 text-xs sm:text-sm font-semibold transition-colors ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500">
                «Hacia donde miro» gira el mapa con la brújula de tu móvil.
              </p>
            </div>
          </section>
        )}

        {/* PESTAÑA AUDIO Y JUEGO */}
        {settingsTab === 'audio' && (
          <section className="py-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Música y sonidos
            </h2>
            <button
              type="button"
              onClick={() => {
                const enableBoth = isAllAudioMuted;
                updatePrefs({
                  musicEnabled: enableBoth,
                  sfxEnabled: enableBoth,
                });
              }}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {isAllAudioMuted ? (
                <>
                  <Volume2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Activar audio</span>
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Silenciar todo</span>
                </>
              )}
            </button>
          </div>

          {/* Música */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Música</p>
                <p className="text-xs text-slate-500">
                  Sintonías de inicio, ruleta, espera y resultado.
                </p>
              </div>
              <SimpleSwitch
                checked={prefs.musicEnabled}
                ariaLabel="Activar o silenciar música"
                onToggle={() =>
                  updatePrefs({ musicEnabled: !prefs.musicEnabled })
                }
              />
            </div>

            {prefs.musicEnabled && (
              <div className="flex items-center gap-3">
                <Volume2 className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={prefs.musicVolume}
                  aria-label="Volumen de música"
                  onChange={(e) =>
                    updatePrefs({ musicVolume: Number(e.target.value) })
                  }
                  className="h-1.5 flex-1 cursor-pointer accent-emerald-600"
                />
                <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-slate-600">
                  {prefs.musicVolume}%
                </span>
                <button
                  type="button"
                  onClick={() => playMusicPreviewSample()}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-2 shrink-0"
                >
                  Probar
                </button>
              </div>
            )}
          </div>

          {/* Efectos de sonido */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Efectos y alertas
                </p>
                <p className="text-xs text-slate-500">
                  Avisos de captura, cuenta atrás, radar y clics.
                </p>
              </div>
              <SimpleSwitch
                checked={prefs.sfxEnabled}
                ariaLabel="Activar o silenciar efectos de sonido"
                onToggle={() => updatePrefs({ sfxEnabled: !prefs.sfxEnabled })}
              />
            </div>

            {prefs.sfxEnabled && (
              <div className="flex items-center gap-3">
                <Volume2 className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={prefs.sfxVolume}
                  aria-label="Volumen de efectos de sonido"
                  onChange={(e) =>
                    updatePrefs({ sfxVolume: Number(e.target.value) })
                  }
                  className="h-1.5 flex-1 cursor-pointer accent-emerald-600"
                />
                <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums text-slate-600">
                  {prefs.sfxVolume}%
                </span>
                <button
                  type="button"
                  onClick={() => {
                    unlockRetroAudio();
                    playPixelUiClick('confirm');
                  }}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-2 shrink-0"
                >
                  Probar
                </button>
              </div>
            )}
          </div>
          </section>
        )}

        {/* 3. Extras de partida dentro de Audio y Juego */}
        {settingsTab === 'audio' && (
          <section className="py-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Sensores, pantalla y juego
            </h2>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Vibración</p>
                <p className="text-xs text-slate-500">
                  Vibra en avisos importantes (si el móvil lo permite).
                </p>
              </div>
              <SimpleSwitch
                checked={prefs.vibrationEnabled}
                ariaLabel="Activar o desactivar vibración"
                onToggle={() => {
                  const next = !prefs.vibrationEnabled;
                  updatePrefs({ vibrationEnabled: next });
                  if (next) triggerHaptic(20);
                }}
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Mantener pantalla encendida
                </p>
                <p className="text-xs text-slate-500">
                  Evita que el móvil se bloquee durante la partida. Desactívalo si juegas en el bolsillo para ahorrar batería.
                </p>
              </div>
              <SimpleSwitch
                checked={prefs.keepScreenAwake}
                ariaLabel="Mantener pantalla siempre encendida"
                onToggle={() =>
                  updatePrefs({ keepScreenAwake: !prefs.keepScreenAwake })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Avisos por voz en partida
                </p>
                <p className="text-xs text-slate-500">
                  Frases cortas al empezar la caza, cerrarse la zona o acercarse un rival.
                </p>
              </div>
              <SimpleSwitch
                checked={prefs.voiceAlertsEnabled}
                ariaLabel="Activar avisos por voz en partida"
                onToggle={() =>
                  updatePrefs({ voiceAlertsEnabled: !prefs.voiceAlertsEnabled })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Animaciones suaves
                </p>
                <p className="text-xs text-slate-500">
                  Reduce efectos rápidos de movimiento en la interfaz.
                </p>
              </div>
              <SimpleSwitch
                checked={prefs.reducedMotion}
                ariaLabel="Reducir animaciones"
                onToggle={() =>
                  updatePrefs({ reducedMotion: !prefs.reducedMotion })
                }
              />
            </div>
          </section>
        )}

        {/* 3.5. Diagnóstico y Copia de seguridad (dentro de Datos) */}
        {settingsTab === 'datos' && (
          <section className="py-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <button
                type="button"
                onClick={() => {
                  if (onOpenDiagnostic) {
                    onOpenDiagnostic();
                  } else {
                    setLocalDiagnosticOpen(true);
                  }
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Stethoscope className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                <span>Centro de diagnóstico y permisos</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (onOpenQa) {
                    onOpenQa();
                  } else {
                    setLocalQaOpen(true);
                  }
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <MessageCircleQuestion className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                <span>Preguntas frecuentes (Q&A)</span>
              </button>

              <button
                type="button"
                onClick={() => savePreferences({ ...DEFAULT_PREFERENCES })}
                className="min-h-[38px] text-xs font-semibold text-slate-500 hover:text-slate-900 underline underline-offset-2"
              >
                Restablecer ajustes
              </button>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Copia de seguridad y traspaso
              </h2>
            <p className="text-xs text-slate-500">
              Guarda o pasa a otro móvil tu perfil, logros, estadísticas, historial y modos personalizados.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Exportar .json</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyBackupJson()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              {backupCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span className="text-emerald-700">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>Copiar código</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => backupFileInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
              <span>Importar archivo</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPasteBackup((v) => !v)}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              <span>{showPasteBackup ? 'Ocultar pegado' : 'Pegar texto'}</span>
            </button>

            <input
              ref={backupFileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleBackupFileSelected}
              className="hidden"
            />
          </div>

          {showPasteBackup && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
              <textarea
                rows={3}
                value={pasteBackupText}
                onChange={(e) => setPasteBackupText(e.target.value)}
                placeholder="Pega aquí el contenido JSON de tu copia de seguridad..."
                className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={!pasteBackupText.trim()}
                onClick={() => handleApplyBackupRaw(pasteBackupText)}
                className="inline-flex min-h-[38px] items-center rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Restaurar copia pegada
              </button>
            </div>
          )}

          {backupFeedback && (
            <p
              role="status"
              className={`rounded-xl px-3 py-2 text-xs font-medium ${
                backupFeedback.ok
                  ? 'bg-emerald-50 text-emerald-900'
                  : 'bg-rose-50 text-rose-900'
              }`}
            >
              {backupFeedback.message}
            </p>
          )}
          </section>
        )}

        {/* 4. Versión, autor y Buy Me a Coffee */}
        {settingsTab === 'datos' && (
          <section className="py-5 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p
                  onClick={handleVersionTap}
                  className="text-sm font-semibold text-slate-900 select-none cursor-default touch-manipulation"
                >
                  Baliza Hunt · v{APP_VERSION}
                </p>
                <p className="text-xs text-slate-500 select-none cursor-default">
                  Creado por <strong className="text-slate-700">{APP_AUTHOR}</strong>
                </p>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenAchievements) {
                      onOpenAchievements();
                    } else {
                      setLocalAchievementsOpen(true);
                    }
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Award className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <span>Logros</span>
                </button>
                <ShareAppButton variant="settings" />
                <a
                  href={BUY_ME_A_COFFEE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleBuyMeACoffeeClick}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#FFDD00] px-4 py-2 text-sm font-bold text-slate-950 shadow-xs transition-transform hover:brightness-95 active:scale-[0.99]"
                >
                  <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Invítame a un café · Buy Me a Coffee</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden="true" />
                </a>
              </div>
            </div>
          </section>
        )}
      </div>
      {localAchievementsOpen && (
        <AchievementsModal onClose={() => setLocalAchievementsOpen(false)} />
      )}
      {localHistoryOpen && (
        <MatchHistoryModal onClose={() => setLocalHistoryOpen(false)} />
      )}
      {localDiagnosticOpen && (
        <PermissionsDiagnosticModal
          onClose={() => setLocalDiagnosticOpen(false)}
        />
      )}
      {localQaOpen && <QaModal onClose={() => setLocalQaOpen(false)} />}
      {platinumModalTab && (
        <PlatinumCustomizer
          initialTab={platinumModalTab}
          profile={previewProfile}
          platinumName={prefs.equippedCosmetics.platinumName}
          platinumAvatar={prefs.equippedCosmetics.platinumAvatar}
          unlocked={debugUnlockAll || unlockedAchievementIds.has('platinum_master')}
          onChangePlatinumName={(nextName, equipToo) => {
            updatePrefs({
              equippedCosmetics: {
                ...prefs.equippedCosmetics,
                platinumName: nextName,
                ...(equipToo ? { nameEffectId: 'name_platino' } : {}),
              },
            });
          }}
          onChangePlatinumAvatar={(nextAvatar, equipToo) => {
            updatePrefs({
              equippedCosmetics: {
                ...prefs.equippedCosmetics,
                platinumAvatar: nextAvatar,
                ...(equipToo ? { avatarEffectId: 'avatar_platino' } : {}),
              },
            });
          }}
          onClose={() => setPlatinumModalTab(null)}
        />
      )}
      {showDebugModal && (
        <DebugUnlockModal
          isCurrentlyUnlocked={debugUnlockAll}
          onConfirmActivate={() => {
            setSecretSandboxUnlocked(true);
            syncDebugCosmeticsOnToggle(true);
            unlockRetroAudio();
            playSecretUnlockChime();
          }}
          onConfirmDeactivate={() => {
            setSecretSandboxUnlocked(false);
            syncDebugCosmeticsOnToggle(false);
            setShowDebugModal(false);
          }}
          onClose={() => setShowDebugModal(false)}
        />
      )}
    </div>
  );

  if (asModal) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Configuración de Baliza"
        className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-xs overflow-y-auto"
      >
        <div className="my-auto w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl shadow-xl">
          {content}
        </div>
      </div>
    );
  }

  return <div className="mx-auto max-w-2xl">{content}</div>;
};
