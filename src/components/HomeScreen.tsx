import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  Compass,
  Flag,
  FlaskConical,
  HelpCircle,
  History,
  Plus,
  QrCode,
  RotateCcw,
  Shield,
  Stethoscope,
} from 'lucide-react';
import { BUILT_IN_PRESETS, loadCustomPresets } from '../lib/presets';
import {
  formatRecentRoomAge,
  loadLastRoomSetup,
  loadRecentRoomEntries,
} from '../lib/quickSetup';
import { sanitizeRoomCode } from '../lib/storage';
import { PlayerProfile, RoomRules } from '../types/game';
import { HomeHelpTour } from './HomeHelpTour';
import { ProfileCustomizer } from './ProfileCustomizer';
import { RoomQrScannerModal } from './RoomQrScannerModal';
import { ShareAppButton } from './ShareAppButton';

interface HomeScreenProps {
  profile: PlayerProfile;
  onProfileChange: (next: PlayerProfile) => void;
  onCreateRoom: (presetRules?: RoomRules) => Promise<void>;
  onJoinRoom: (code: string) => Promise<void>;
  initialJoinCode?: string;
  isBusy: boolean;
  joinError: string | null;
  onClearJoinError: () => void;
  sandboxUnlocked?: boolean;
  onQuickStartSoloSandbox?: (infectionMode: boolean) => Promise<void>;
  onOpenAchievements?: () => void;
  onOpenHistory?: () => void;
  onOpenDiagnostic?: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  profile,
  onProfileChange,
  onCreateRoom,
  onJoinRoom,
  initialJoinCode = '',
  isBusy,
  joinError,
  onClearJoinError,
  sandboxUnlocked = false,
  onQuickStartSoloSandbox,
  onOpenAchievements,
  onOpenHistory,
  onOpenDiagnostic,
}) => {
  const [roomCode, setRoomCode] = useState(initialJoinCode);
  const [nameError, setNameError] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('default');
  const [showAllPresetDescriptions, setShowAllPresetDescriptions] = useState(false);
  const [showHelpTour, setShowHelpTour] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrNotice, setQrNotice] = useState<string | null>(null);

  const allPresets = useMemo(
    () => [...loadCustomPresets(), ...BUILT_IN_PRESETS],
    []
  );
  const lastRoomSetup = useMemo(() => loadLastRoomSetup(), []);
  const recentRoomEntries = useMemo(() => loadRecentRoomEntries(), []);

  useEffect(() => {
    if (initialJoinCode) {
      setRoomCode(sanitizeRoomCode(initialJoinCode));
    }
  }, [initialJoinCode]);

  const validateName = (): boolean => {
    const trimmed = profile.name.trim();
    if (trimmed.length < 2) {
      setNameError('Escribe un nombre de al menos 2 letras.');
      document.getElementById('player-name-input')?.focus();
      return false;
    }
    setNameError(null);
    return true;
  };

  const handleCreate = async () => {
    if (!validateName()) return;
    const picked = allPresets.find((p) => p.id === selectedPresetId);
    await onCreateRoom(picked?.rules);
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateName()) return;
    await onJoinRoom(roomCode);
  };

  return (
    <div className="mx-auto max-w-5xl py-1 sm:py-6">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:items-center lg:gap-12">
        {/* Panel principal: entra o crea sala en 10 segundos */}
        <section className="clean-card p-5 sm:p-7 space-y-6 lg:col-span-7 lg:order-last">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Empezar a jugar
              </h1>
              <p className="text-sm text-slate-500">
                Pon tu nombre, crea una sala o introduce el código de tus amigos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHelpTour(true)}
              aria-label="Abrir guía de ayuda"
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <HelpCircle className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              <span>Ayuda</span>
            </button>
          </div>

          <div id="help-target-profile" className="rounded-xl">
            <ProfileCustomizer
              profile={profile}
              onChange={(next) => {
                if (nameError && next.name.trim().length >= 2) {
                  setNameError(null);
                }
                onProfileChange(next);
              }}
              nameError={nameError}
            />
          </div>

          <div className="space-y-4 border-t border-slate-100 pt-5">
            {/* Crear sala */}
            <div id="help-target-create" className="space-y-2.5 rounded-xl">
              <button
                type="button"
                onClick={handleCreate}
                disabled={isBusy}
                className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-base font-semibold text-white hover:bg-emerald-700 active:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
              >
                <Plus className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{isBusy ? 'Creando sala...' : 'Crear sala nueva'}</span>
              </button>

              {lastRoomSetup && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    if (!validateName()) return;
                    void onCreateRoom(lastRoomSetup.rules);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2 text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 transition-colors"
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <RotateCcw className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                    <span className="truncate">Repetir última sala</span>
                  </span>
                  <span className="font-mono text-[11px] font-medium text-slate-500 shrink-0">
                    {lastRoomSetup.label}
                  </span>
                </button>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2.5">
                  <label
                    htmlFor="home-preset-select"
                    className="text-xs font-semibold text-slate-600 whitespace-nowrap"
                  >
                    Modo inicial
                  </label>
                  <select
                    id="home-preset-select"
                    value={selectedPresetId}
                    onChange={(e) => setSelectedPresetId(e.target.value)}
                    className="h-9 max-w-[230px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-800 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  >
                    <option value="default">Estándar (recomendado)</option>
                    {allPresets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="rounded-xl border border-slate-200/80 bg-slate-50/90 px-3 py-2.5 space-y-1.5">
                  <p className="text-xs sm:text-[13px] leading-relaxed text-slate-700">
                    {selectedPresetId === 'default'
                      ? 'Partida clásica equilibrada con zona progresiva, habilidades tácticas y baliza de extracción.'
                      : allPresets.find((p) => p.id === selectedPresetId)?.description ?? ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAllPresetDescriptions((v) => !v)}
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-2"
                  >
                    {showAllPresetDescriptions ? 'Ocultar todos los modos' : 'Comparar todos los modos'}
                  </button>
                </div>

                {showAllPresetDescriptions && (
                  <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPresetId('default');
                        setShowAllPresetDescriptions(false);
                      }}
                      className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        selectedPresetId === 'default'
                          ? 'border-emerald-600 bg-emerald-50/70'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs sm:text-sm font-bold text-slate-900">
                        Estándar (recomendado)
                      </div>
                      <p className="mt-0.5 text-xs sm:text-[13px] leading-relaxed text-slate-600">
                        Partida clásica equilibrada con zona progresiva, habilidades tácticas y baliza de extracción.
                      </p>
                    </button>
                    {allPresets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedPresetId(p.id);
                          setShowAllPresetDescriptions(false);
                        }}
                        className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          selectedPresetId === p.id
                            ? 'border-emerald-600 bg-emerald-50/70'
                            : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-xs sm:text-sm font-bold text-slate-900">
                          {p.name}
                        </div>
                        <p className="mt-0.5 text-xs sm:text-[13px] leading-relaxed text-slate-600">
                          {p.description}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-slate-200" />
              <span className="mx-3 shrink-0 text-xs font-medium text-slate-400">
                o únete con código
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            {/* Unirse con código o QR */}
            <form onSubmit={handleJoinSubmit} className="space-y-2">
              <div className="flex gap-2">
                <input
                  id="room-code-input"
                  type="text"
                  inputMode="text"
                  autoCapitalize="characters"
                  autoComplete="off"
                  maxLength={6}
                  placeholder="Código (ej. K7X2)"
                  aria-label="Código de la sala"
                  value={roomCode}
                  onChange={(e) => {
                    onClearJoinError();
                    setQrNotice(null);
                    setRoomCode(sanitizeRoomCode(e.target.value));
                  }}
                  className="h-12 w-full flex-1 rounded-xl border border-slate-300 bg-white px-4 text-center font-mono text-lg font-bold tracking-[0.2em] text-slate-900 uppercase placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:normal-case placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                />
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setQrNotice(null);
                    setShowQrScanner(true);
                  }}
                  aria-label="Escanear QR de sala"
                  title="Escanear código QR"
                  className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 transition-colors shrink-0"
                >
                  <QrCode className="h-4.5 w-4.5 text-emerald-600" aria-hidden="true" />
                  <span className="hidden sm:inline">QR</span>
                </button>
                <button
                  type="submit"
                  disabled={isBusy || roomCode.length < 4}
                  className="inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Entrar</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {joinError && (
                <p role="alert" className="text-xs font-semibold text-rose-600">
                  {joinError}
                </p>
              )}
              {qrNotice && !joinError && (
                <p role="status" className="text-xs font-semibold text-emerald-700">
                  {qrNotice}
                </p>
              )}
              {recentRoomEntries.length > 0 && !roomCode && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span className="text-[11px] font-medium text-slate-500">
                    Recientes:
                  </span>
                  {recentRoomEntries.map((entry) => {
                    const ageLabel = formatRecentRoomAge(entry.savedAt);
                    return (
                      <button
                        key={entry.code}
                        type="button"
                        onClick={() => {
                          onClearJoinError();
                          setQrNotice(null);
                          setRoomCode(entry.code);
                        }}
                        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-800 hover:bg-slate-100"
                      >
                        <span className="font-mono font-bold tracking-wider">
                          {entry.code}
                        </span>
                        {entry.hostName && (
                          <span className="max-w-[95px] truncate font-medium text-slate-600">
                            · {entry.hostName}
                          </span>
                        )}
                        {ageLabel && (
                          <span className="font-mono text-[10px] text-slate-500">
                            · {ageLabel}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </form>

            {sandboxUnlocked && onQuickStartSoloSandbox && (
              <div className="rounded-xl border border-violet-200 bg-violet-50/70 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-violet-900">
                    <FlaskConical className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />
                    <span>Laboratorio Solo (Sin DB)</span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-violet-700 tabular-nums">
                    Tú + 3 bots
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (!validateName()) return;
                      void onQuickStartSoloSandbox(true);
                    }}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <span>Probar Infección</span>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (!validateName()) return;
                      void onQuickStartSoloSandbox(false);
                    }}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-violet-300 bg-white px-3 py-2 text-xs font-bold text-violet-900 hover:bg-violet-100/60 disabled:opacity-50"
                  >
                    <span>Probar Clásico</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Explicación visual breve y directa */}
        <div className="space-y-6 lg:col-span-5">
          <div className="space-y-2.5">
            <p className="font-mono text-[11px] font-bold uppercase tracking-[0.18em] text-emerald-700">
              Baliza Hunt · Escondite GPS
            </p>
            <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance leading-[1.12]">
              Escondite en el mundo real sobre el mapa
            </h2>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
              Sin cuentas ni registros. Todos usáis el GPS del móvil dentro de una zona que se va cerrando.
            </p>
          </div>

          <ol
            id="help-target-steps"
            className="divide-y divide-slate-200/80 border-y border-slate-200/80 text-sm rounded-xl"
          >
            <li className="flex items-start gap-3 py-3.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                <Shield className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="font-semibold text-slate-900">1. Escóndete en la zona</p>
                <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
                  Aprovecha los segundos iniciales para alejarte sin salir del círculo seguro.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                <Compass className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="font-semibold text-slate-900">2. Busca o infecta</p>
                <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
                  Usa el radar, brújula o pistas para localizar y atrapar a los fugitivos.
                </p>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <Flag className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="font-semibold text-slate-900">3. Aguanta o toma la Baliza</p>
                <p className="mt-0.5 text-xs sm:text-sm text-slate-500">
                  Sobrevive hasta el final o conquista la bandera verde antes que los buscadores.
                </p>
              </div>
            </li>
          </ol>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex-1 min-w-[200px]">
              <ShareAppButton variant="card" />
            </div>
            {onOpenHistory && (
              <button
                type="button"
                onClick={onOpenHistory}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <History className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                <span>Historial</span>
              </button>
            )}
            {onOpenAchievements && (
              <button
                type="button"
                onClick={onOpenAchievements}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <Award className="h-4 w-4 text-amber-600" aria-hidden="true" />
                <span>Logros</span>
              </button>
            )}
            {onOpenDiagnostic && (
              <button
                type="button"
                onClick={onOpenDiagnostic}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <Stethoscope className="h-4 w-4 text-sky-600" aria-hidden="true" />
                <span>Permisos</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <HomeHelpTour
        open={showHelpTour}
        onClose={() => setShowHelpTour(false)}
      />

      {showQrScanner && (
        <RoomQrScannerModal
          onDetected={(detectedCode) => {
            setShowQrScanner(false);
            onClearJoinError();
            setRoomCode(detectedCode);
            if (profile.name.trim().length >= 2) {
              setNameError(null);
              setQrNotice(null);
              void onJoinRoom(detectedCode);
            } else {
              setQrNotice(`Código ${detectedCode} leído. Pon tu nombre y pulsa Entrar.`);
              document.getElementById('player-name-input')?.focus();
            }
          }}
          onClose={() => setShowQrScanner(false)}
        />
      )}
    </div>
  );
};
