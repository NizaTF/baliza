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
  RefreshCw,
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
  onJoinListenOnly?: () => void;
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onTogglePttMode: () => void;
  onPttChange: (active: boolean) => void;
  onUnlockAudio?: () => void;
  onReconnect?: () => void;
}

function getChannelBadge(
  channel: VoiceChannelId,
  radioModeEnabled: boolean,
  _radioAudience: RadioAudience
): { label: string; toneClass: string } {
  if (channel === 'all') {
    return radioModeEnabled
      ? {
          label: 'Radio · Todos',
          toneClass: 'bg-amber-500 text-slate-950',
        }
      : {
          label: 'Todos',
          toneClass: 'bg-emerald-600 text-white',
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
  onJoinListenOnly,
  onLeave,
  onToggleMute,
  onToggleSpeaker,
  onTogglePttMode,
  onPttChange,
  onUnlockAudio,
  onReconnect,
}) => {
  const [expanded, setExpanded] = useState(false);

  // Si el jugador está eliminado / espectador (channel === null) y no hay aviso, la llamada desaparece
  if (!channel && !callNotice) {
    return null;
  }

  const badge = channel
    ? getChannelBadge(channel, radioModeEnabled, radioAudience)
    : null;

  const connectedPeers = snapshot.peers.filter((p) => p.connected);
  const connectingPeers = snapshot.peers.filter((p) => !p.connected);
  const speakingPeers = connectedPeers.filter((p) => p.speaking);
  const pendingSpeakingPeers = connectingPeers.filter((p) => p.signalSpeaking);

  const activeSpeakerCount =
    speakingPeers.length + (snapshot.localSpeaking ? 1 : 0);

  let headerSummary = 'Esperando equipo...';
  if (snapshot.peers.length > 0) {
    if (speakingPeers.length > 0) {
      const first = speakingPeers[0].name;
      headerSummary =
        speakingPeers.length > 1
          ? `🎙️ ${first} +${speakingPeers.length - 1}`
          : `🎙️ ${first}`;
    } else if (pendingSpeakingPeers.length > 0) {
      headerSummary = `Conectando con ${pendingSpeakingPeers[0].name}...`;
    } else if (connectedPeers.length === 0) {
      headerSummary = 'Conectando audio...';
    } else if (connectingPeers.length > 0) {
      headerSummary = `${connectedPeers.length}/${snapshot.peers.length} audio OK`;
    } else {
      headerSummary =
        connectedPeers.length === 1
          ? '1 conectado'
          : `${connectedPeers.length} conectados`;
    }
  }

  return (
    <div className="flex flex-col items-end gap-1.5">
      {callNotice && (
        <button
          type="button"
          onClick={onDismissNotice}
          role="status"
          className="max-w-[240px] rounded-xl bg-slate-900/95 px-2.5 py-1.5 text-right text-[11px] font-semibold text-white shadow-lg backdrop-blur-xs"
        >
          {callNotice}
        </button>
      )}

      {channel && !snapshot.joined && snapshot.error && (
        <div
          role="alert"
          className="max-w-[240px] rounded-xl border border-rose-200 bg-rose-50/95 p-2 text-right text-[11px] font-medium text-rose-800 shadow-md space-y-1.5"
        >
          <p>{snapshot.error}</p>
          {onJoinListenOnly && (
            <button
              type="button"
              onClick={onJoinListenOnly}
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-[10px] font-bold text-white hover:bg-slate-800"
            >
              <Headphones className="h-3 w-3" aria-hidden="true" />
              <span>Entrar solo a escuchar</span>
            </button>
          )}
        </div>
      )}

      {channel && !snapshot.joined && (
        <button
          type="button"
          disabled={snapshot.connecting}
          onClick={onJoin}
          aria-label={
            radioModeEnabled
              ? 'Conectar radio de voz'
              : 'Unirse a la llamada grupal'
          }
          title={
            radioModeEnabled
              ? 'Conectar a frecuencia de radio'
              : 'Llamada grupal con toda la sala'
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
              ? 'Radio grupal'
              : 'Llamada'}
          </span>
        </button>
      )}

      {channel && snapshot.joined && badge && (
        <div className="w-60 sm:w-68 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-xl backdrop-blur-md space-y-2">
          {snapshot.playbackBlocked && onUnlockAudio && (
            <button
              type="button"
              onClick={onUnlockAudio}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 shadow-xs hover:bg-amber-400 animate-pulse"
            >
              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Pulsa para activar el audio</span>
            </button>
          )}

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
              <span
                className={`truncate text-[10px] font-semibold tabular-nums ${
                  speakingPeers.length > 0
                    ? 'text-emerald-700'
                    : connectingPeers.length > 0
                    ? 'text-amber-700'
                    : 'text-slate-500'
                }`}
              >
                {headerSummary}
              </span>
              {activeSpeakerCount > 0 ? (
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              ) : connectingPeers.length > 0 ? (
                <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
              ) : null}
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-auto" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 text-slate-400 shrink-0 ml-auto" />
              )}
            </button>

            {connectingPeers.length > 0 && onReconnect && (
              <button
                type="button"
                onClick={onReconnect}
                aria-label="Reconectar audio"
                title="Reintentar conexión de audio"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            )}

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
            <div className="max-h-40 overflow-y-auto space-y-1 border-t border-slate-100 pt-1.5 text-[11px]">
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
                    ? 'Pulsa para hablar (PTT)'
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
                        : !peer.connected
                        ? 'bg-amber-50/80 text-amber-950'
                        : 'bg-slate-50/70 text-slate-700'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                          peer.speaking
                            ? 'bg-emerald-500'
                            : peer.connected
                            ? 'bg-emerald-400'
                            : 'bg-amber-500 animate-pulse'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold leading-tight">
                          {peer.isSimulated ? `🤖 ${peer.name}` : peer.name}
                        </p>
                        <p className="text-[9px] leading-tight text-slate-500">
                          {!peer.connected
                            ? peer.signalSpeaking
                              ? 'Hablando (conectando audio...)'
                              : 'Conectando audio...'
                            : peer.speaking
                            ? 'Hablando'
                            : peer.muted
                            ? 'Silenciado'
                            : peer.transport === 'relay'
                            ? 'Conectado (relay)'
                            : 'Audio conectado'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] tabular-nums">
                      {radioModeEnabled && peer.connected && (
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

              {connectingPeers.length > 0 && onReconnect && (
                <button
                  type="button"
                  onClick={onReconnect}
                  className="mt-1 flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Reintentar conexión de audio</span>
                </button>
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
