import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Headphones,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RadioAudience, VoiceChannelId } from '../types/game';
import { RadioSignalTier, VoiceCallSnapshot } from '../lib/voiceCall';

interface VoiceCallWidgetProps {
  channel: VoiceChannelId | null;
  radioModeEnabled: boolean;
  radioAudience: RadioAudience;
  snapshot: VoiceCallSnapshot;
  callNotice: string | null;
  onDismissNotice: () => void;
  onJoin: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onTogglePttMode: () => void;
  onPttChange: (active: boolean) => void;
}

function getChannelBadge(
  channel: VoiceChannelId,
  radioModeEnabled: boolean,
  radioAudience: RadioAudience
): { label: string; toneClass: string } {
  if (channel === 'all' || (radioModeEnabled && radioAudience === 'all')) {
    return {
      label: 'Radio · Todos',
      toneClass: 'bg-amber-500 text-slate-950',
    };
  }
  if (channel === 'seekers') {
    return {
      label: radioModeEnabled ? 'Radio · Buscadores' : 'Buscadores',
      toneClass: 'bg-rose-600 text-white',
    };
  }
  return {
    label: radioModeEnabled ? 'Radio · Fugitivos' : 'Fugitivos',
    toneClass: 'bg-emerald-600 text-white',
  };
}

function SignalBars({ tier }: { tier: RadioSignalTier }) {
  const activeCount =
    tier === 'clear' ? 4 : tier === 'good' ? 3 : tier === 'weak' ? 2 : 1;
  const barColor =
    tier === 'clear'
      ? 'bg-emerald-500'
      : tier === 'good'
      ? 'bg-lime-500'
      : tier === 'weak'
      ? 'bg-amber-500'
      : 'bg-rose-500';
  return (
    <span
      className="inline-flex items-end gap-0.5 h-3"
      aria-label={`Señal ${tier}`}
    >
      {[1, 2, 3, 4].map((level) => (
        <span
          key={level}
          className={`w-0.5 rounded-full ${
            level <= activeCount ? barColor : 'bg-slate-300'
          }`}
          style={{ height: `${level * 25}%` }}
        />
      ))}
    </span>
  );
}

export const VoiceCallWidget: React.FC<VoiceCallWidgetProps> = ({
  channel,
  radioModeEnabled,
  radioAudience,
  snapshot,
  callNotice,
  onDismissNotice,
  onJoin,
  onLeave,
  onToggleMute,
  onToggleSpeaker,
  onTogglePttMode,
  onPttChange,
}) => {
  const [expanded, setExpanded] = useState(false);

  // Si el jugador está eliminado / espectador (channel === null) y no hay aviso, la llamada desaparece
  if (!channel && !callNotice) {
    return null;
  }

  const badge = channel
    ? getChannelBadge(channel, radioModeEnabled, radioAudience)
    : null;

  const activeSpeakerCount =
    snapshot.peers.filter((p) => p.speaking).length +
    (snapshot.localSpeaking ? 1 : 0);

  return (
    <div className="flex flex-col items-end gap-1.5">
      {callNotice && (
        <button
          type="button"
          onClick={onDismissNotice}
          role="status"
          className="max-w-[230px] rounded-xl bg-slate-900/95 px-2.5 py-1.5 text-right text-[11px] font-semibold text-white shadow-lg backdrop-blur-xs"
        >
          {callNotice}
        </button>
      )}

      {channel && !snapshot.joined && snapshot.error && (
        <p
          role="alert"
          className="max-w-[230px] rounded-xl border border-rose-200 bg-rose-50/95 px-2.5 py-1.5 text-right text-[11px] font-medium text-rose-700 shadow-md"
        >
          {snapshot.error}
        </p>
      )}

      {channel && !snapshot.joined && (
        <button
          type="button"
          disabled={snapshot.connecting}
          onClick={onJoin}
          aria-label={
            radioModeEnabled
              ? 'Conectar radio de voz'
              : 'Unirse a la llamada de equipo'
          }
          title={
            radioModeEnabled
              ? 'Conectar a frecuencia de radio'
              : 'Llamada de equipo'
          }
          className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold shadow-md transition-colors disabled:opacity-60 ${
            radioModeEnabled
              ? 'border-emerald-300 bg-emerald-50/95 text-emerald-950 hover:bg-emerald-100'
              : 'border-slate-200/90 bg-white/95 text-slate-800 hover:bg-white'
          }`}
        >
          {radioModeEnabled ? (
            <Radio className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          ) : (
            <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          )}
          <span>
            {snapshot.connecting
              ? 'Conectando...'
              : radioModeEnabled
              ? radioAudience === 'all'
                ? 'Radio global'
                : 'Radio equipo'
              : 'Llamada'}
          </span>
        </button>
      )}

      {channel && snapshot.joined && badge && (
        <div className="w-56 sm:w-64 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-xl backdrop-blur-md space-y-2">
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            >
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold shrink-0 ${badge.toneClass}`}
              >
                {radioModeEnabled ? (
                  <Radio className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <Headphones className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{badge.label}</span>
              </span>
              <span className="truncate font-mono text-[10px] font-semibold text-slate-500 tabular-nums">
                {snapshot.peers.length + 1} en línea
              </span>
              {activeSpeakerCount > 0 && (
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              )}
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-auto" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-auto" />
              )}
            </button>

            <button
              type="button"
              onClick={onLeave}
              aria-label="Colgar llamada"
              title="Salir de la llamada"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white hover:bg-rose-700"
            >
              <PhoneOff className="h-3.5 w-3.5" />
            </button>
          </div>

          {snapshot.error && (
            <p className="rounded-lg bg-rose-50 px-2 py-1 text-[10px] font-medium text-rose-700">
              {snapshot.error}
            </p>
          )}

          {snapshot.activeSpeech && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/90 px-2 py-1 text-[10px] font-medium text-emerald-950">
              <span className="font-bold">🎙️ {snapshot.activeSpeech.botName}:</span>{' '}
              <span>«{snapshot.activeSpeech.line}»</span>
            </div>
          )}

          {expanded && (
            <div className="max-h-36 overflow-y-auto space-y-1 border-t border-slate-100 pt-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1">
                <span className="font-semibold text-slate-800 truncate">
                  Tú {snapshot.localSpeaking ? '🎙️' : ''}
                </span>
                <span className="text-[10px] text-slate-500">
                  {!snapshot.hasMic
                    ? 'Solo escucha (sin micro)'
                    : snapshot.muted
                    ? 'Silenciado'
                    : radioModeEnabled && snapshot.pttMode && !snapshot.pttActive
                    ? 'En espera (PTT)'
                    : 'Transmitiendo'}
                </span>
              </div>

              {snapshot.peers.length === 0 ? (
                <p className="px-1 py-1 text-[10px] text-slate-400">
                  Esperando a que otros jugadores entren al canal...
                </p>
              ) : (
                snapshot.peers.map((peer) => (
                  <div
                    key={peer.playerId}
                    className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                      peer.speaking
                        ? 'bg-emerald-50 text-emerald-950'
                        : 'bg-slate-50/70 text-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                          peer.speaking
                            ? 'bg-emerald-500'
                            : peer.connected
                            ? 'bg-slate-400'
                            : 'bg-amber-400'
                        }`}
                      />
                      <span className="truncate font-semibold">
                        {peer.isSimulated ? `🤖 ${peer.name}` : peer.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] tabular-nums">
                      {radioModeEnabled && (
                        <>
                          {peer.distanceM !== null && (
                            <span className="text-slate-500">
                              {Math.round(peer.distanceM)}m
                            </span>
                          )}
                          <SignalBars tier={peer.signal.tier} />
                        </>
                      )}
                      {peer.muted && (
                        <MicOff className="h-3 w-3 text-rose-500" aria-hidden="true" />
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            {(!radioModeEnabled || !snapshot.pttMode) && (
              <button
                type="button"
                onClick={onToggleMute}
                disabled={!snapshot.hasMic}
                className={`flex-1 inline-flex h-8 items-center justify-center gap-1 rounded-xl border px-2 text-[11px] font-semibold transition-colors disabled:opacity-65 ${
                  !snapshot.hasMic
                    ? 'border-slate-200 bg-slate-100 text-slate-600'
                    : snapshot.muted
                    ? 'border-rose-200 bg-rose-50 text-rose-700'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                }`}
              >
                {!snapshot.hasMic || snapshot.muted ? (
                  <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {!snapshot.hasMic
                    ? 'Solo escucha'
                    : snapshot.muted
                    ? 'Micro OFF'
                    : 'Micro ON'}
                </span>
              </button>
            )}

            {radioModeEnabled && snapshot.pttMode && (
              <button
                type="button"
                disabled={!snapshot.hasMic}
                onPointerDown={() => {
                  if (snapshot.hasMic) onPttChange(true);
                }}
                onPointerUp={() => onPttChange(false)}
                onPointerCancel={() => onPttChange(false)}
                onPointerLeave={() => {
                  if (snapshot.pttActive) onPttChange(false);
                }}
                className={`flex-1 inline-flex h-9 select-none touch-none items-center justify-center gap-1.5 rounded-xl px-2.5 text-[11px] font-bold transition-colors disabled:opacity-65 ${
                  !snapshot.hasMic
                    ? 'border border-slate-200 bg-slate-100 text-slate-600'
                    : snapshot.pttActive
                    ? 'bg-emerald-600 text-white shadow-inner'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {!snapshot.hasMic
                    ? 'Solo escucha'
                    : snapshot.pttActive
                    ? 'Hablando...'
                    : 'Mantén para hablar'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleSpeaker}
              aria-label={
                snapshot.speakerMuted ? 'Activar altavoz' : 'Silenciar altavoz'
              }
              title={snapshot.speakerMuted ? 'Activar audio' : 'Silenciar audio'}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                snapshot.speakerMuted
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {snapshot.speakerMuted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>

            {radioModeEnabled && (
              <button
                type="button"
                onClick={onTogglePttMode}
                title={
                  snapshot.pttMode
                    ? 'Cambiar a manos libres'
                    : 'Cambiar a pulsar para hablar'
                }
                className="flex h-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                {snapshot.pttMode ? 'PTT' : 'Libre'}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
