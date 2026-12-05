import {
  PlayerLocationPayload,
  PlayerRole,
  RadioAudience,
  VoiceChannelId,
} from '../types/game';
import { isForceLocalSandboxEnabled } from './soloSandbox';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { distanceMeters } from './zones';

export type RadioSignalTier = 'clear' | 'good' | 'weak' | 'static';

export interface RadioSignalQuality {
  distanceM: number | null;
  clarity: number; // 0..1
  gain: number; // 0..1
  lowpassHz: number;
  highpassHz: number;
  noiseLevel: number; // 0..0.42
  tier: RadioSignalTier;
}

export type VoicePeerTransport = 'webrtc' | 'relay' | 'connecting';

export interface VoicePeerState {
  playerId: string;
  name: string;
  channel: VoiceChannelId;
  muted: boolean;
  speaking: boolean;
  signalSpeaking?: boolean;
  connected: boolean;
  connectionState: string;
  transport?: VoicePeerTransport;
  distanceM: number | null;
  signal: RadioSignalQuality;
  isSimulated?: boolean;
}

export interface SimulatedVoicePeerInput {
  playerId: string;
  name: string;
  role: PlayerRole;
  channel: VoiceChannelId;
}

export interface SimulatedSpeechResult {
  botId: string;
  botName: string;
  role: PlayerRole;
  line: string;
  signal: RadioSignalQuality;
}

export interface VoiceCallSnapshot {
  joined: boolean;
  connecting: boolean;
  channel: VoiceChannelId | null;
  muted: boolean;
  speakerMuted: boolean;
  pttMode: boolean;
  pttActive: boolean;
  localSpeaking: boolean;
  hasMic: boolean;
  playbackBlocked?: boolean;
  connectedCount?: number;
  connectingCount?: number;
  error: string | null;
  activeSpeech: { botId: string; botName: string; line: string } | null;
  peers: VoicePeerState[];
}

export function resolveVoiceChannel(params: {
  myRole: PlayerRole;
  isEliminated: boolean;
  isSpectator: boolean;
  radioModeEnabled: boolean;
  radioAudience?: RadioAudience;
}): VoiceChannelId | null {
  if (params.isEliminated || params.isSpectator) {
    return null;
  }
  if (params.radioModeEnabled && params.radioAudience === 'all') {
    return 'all';
  }
  return params.myRole === 'seeker' ? 'seekers' : 'hiders';
}

export function computeRadioSignalQuality(
  distanceM: number | null,
  clearRangeM = 45,
  maxRangeM = 240
): RadioSignalQuality {
  const safeClear = Math.max(5, clearRangeM);
  const safeMax = Math.max(safeClear + 15, maxRangeM);

  if (distanceM === null || !Number.isFinite(distanceM) || distanceM < 0) {
    return {
      distanceM: null,
      clarity: 0.78,
      gain: 0.9,
      lowpassHz: 3200,
      highpassHz: 260,
      noiseLevel: 0.06,
      tier: 'good',
    };
  }

  if (distanceM <= safeClear) {
    return {
      distanceM,
      clarity: 1,
      gain: 1,
      lowpassHz: 14000,
      highpassHz: 80,
      noiseLevel: 0,
      tier: 'clear',
    };
  }

  const t = Math.max(
    0,
    Math.min(1, (distanceM - safeClear) / (safeMax - safeClear))
  );
  const clarity = Number(Math.max(0.08, 1 - t * 0.92).toFixed(3));
  const gain = Number(Math.max(0.22, 1 - Math.pow(t, 1.15) * 0.76).toFixed(3));
  const highpassHz = Math.round(280 + t * 290);
  const lowpassHz = Math.round(3600 - t * 2450);
  const noiseLevel = Number((0.03 + Math.pow(t, 1.15) * 0.35).toFixed(3));

  const tier: RadioSignalTier =
    t <= 0.35 ? 'good' : t <= 0.72 ? 'weak' : 'static';

  return {
    distanceM,
    clarity,
    gain,
    lowpassHz,
    highpassHz,
    noiseLevel,
    tier,
  };
}

export type VoiceSignalMessage =
  | {
      type: 'hello';
      fromId: string;
      toId?: string;
      fromName: string;
      channel: VoiceChannelId;
      muted: boolean;
      speaking: boolean;
    }
  | {
      type: 'renegotiate';
      fromId: string;
      toId: string;
      channel: VoiceChannelId;
      iceRestart?: boolean;
    }
  | {
      type: 'offer';
      fromId: string;
      toId: string;
      fromName: string;
      channel: VoiceChannelId;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'answer';
      fromId: string;
      toId: string;
      channel: VoiceChannelId;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'ice';
      fromId: string;
      toId: string;
      candidate: RTCIceCandidateInit;
    }
  | {
      type: 'state';
      fromId: string;
      fromName: string;
      channel: VoiceChannelId;
      muted: boolean;
      speaking: boolean;
    }
  | {
      type: 'pcm';
      fromId: string;
      toId: string;
      channel: VoiceChannelId;
      sr: number;
      data: string;
    }
  | {
      type: 'leave';
      fromId: string;
    };

export interface VoiceSignalingHandle {
  send: (msg: VoiceSignalMessage) => void;
  unsubscribe: () => void;
}

export type VoiceSignalingFactory = (
  roomId: string,
  onMessage: (msg: VoiceSignalMessage) => void,
  onSubscribed?: () => void
) => VoiceSignalingHandle;

function shouldUseRemoteVoice(): boolean {
  return Boolean(
    isSupabaseConfigured && supabase && !isForceLocalSandboxEnabled()
  );
}

function subscribeVoiceSignaling(
  roomId: string,
  onMessage: (msg: VoiceSignalMessage) => void,
  onSubscribed?: () => void
): VoiceSignalingHandle {
  if (shouldUseRemoteVoice() && supabase) {
    const client = supabase;
    let isSubscribed = false;
    let disposed = false;
    let retryTimer: number | null = null;
    const queue: VoiceSignalMessage[] = [];
    let activeChannel: ReturnType<typeof client.channel> | null = null;

    const flushQueue = () => {
      if (!isSubscribed || !activeChannel) return;
      while (queue.length > 0) {
        const next = queue.shift();
        if (next) {
          void activeChannel.send({
            type: 'broadcast',
            event: 'voice_signal',
            payload: next,
          });
        }
      }
    };

    const connectChannel = () => {
      if (disposed) return;
      if (activeChannel) {
        try {
          void client.removeChannel(activeChannel);
        } catch {
          // ignore
        }
        activeChannel = null;
      }

      const channel = client.channel(`room-voice-${roomId}`, {
        config: { broadcast: { self: false } },
      });
      activeChannel = channel;

      channel
        .on('broadcast', { event: 'voice_signal' }, (payload) => {
          const data = payload.payload as VoiceSignalMessage | undefined;
          if (data && typeof data.fromId === 'string') {
            onMessage(data);
          }
        })
        .subscribe((status) => {
          if (disposed) return;
          if (status === 'SUBSCRIBED') {
            isSubscribed = true;
            flushQueue();
            onSubscribed?.();
          } else if (
            status === 'CHANNEL_ERROR' ||
            status === 'TIMED_OUT' ||
            status === 'CLOSED'
          ) {
            isSubscribed = false;
            if (typeof window !== 'undefined' && retryTimer === null) {
              retryTimer = window.setTimeout(() => {
                retryTimer = null;
                connectChannel();
              }, 2000);
            }
          }
        });
    };

    connectChannel();

    return {
      send: (msg) => {
        if (disposed) return;
        if (!isSubscribed || !activeChannel) {
          // Evitar acumular chunks PCM viejos mientras reconecta
          if (msg.type === 'pcm') return;
          if (queue.length >= 40) {
            queue.shift();
          }
          queue.push(msg);
          return;
        }
        void activeChannel.send({
          type: 'broadcast',
          event: 'voice_signal',
          payload: msg,
        });
      },
      unsubscribe: () => {
        disposed = true;
        isSubscribed = false;
        queue.length = 0;
        if (retryTimer !== null && typeof window !== 'undefined') {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
        if (activeChannel) {
          void client.removeChannel(activeChannel);
          activeChannel = null;
        }
      },
    };
  }

  let localChannel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    localChannel = new BroadcastChannel(`baliza-voice-${roomId}`);
    localChannel.onmessage = (ev: MessageEvent<VoiceSignalMessage>) => {
      if (ev.data && typeof ev.data.fromId === 'string') {
        onMessage(ev.data);
      }
    };
  }
  if (onSubscribed) {
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(onSubscribed);
    } else {
      setTimeout(onSubscribed, 0);
    }
  }

  return {
    send: (msg) => {
      localChannel?.postMessage(msg);
    },
    unsubscribe: () => {
      localChannel?.close();
      localChannel = null;
    },
  };
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 2,
};

function createRadioDistortionCurve(amount = 14): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  if (amount <= 0.5) {
    for (let i = 0; i < samples; i++) {
      curve[i] = (i * 2) / samples - 1;
    }
    return curve;
  }
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] =
      ((3 + amount) * x * 20 * (Math.PI / 180)) /
      (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

function getOrCreateAudioHost(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let host = document.getElementById('baliza-voice-audio-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'baliza-voice-audio-host';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText =
      'position:fixed;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none;';
    document.body.appendChild(host);
  }
  return host;
}

function int16ToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(
    samples.buffer,
    samples.byteOffset,
    samples.byteLength
  );
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16(b64: string): Int16Array | null {
  try {
    const binary = atob(b64);
    const len = binary.length;
    if (len < 2 || len % 2 !== 0) return null;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Int16Array(bytes.buffer);
  } catch {
    return null;
  }
}

interface InternalPeerRuntime {
  playerId: string;
  name: string;
  channel: VoiceChannelId;
  muted: boolean;
  signalSpeaking: boolean;
  audioSpeaking: boolean;
  speaking: boolean;
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingCandidates: RTCIceCandidateInit[];
  createdAt: number;
  lastOfferAt: number;
  lastHelloBackAt: number;
  iceRestartCount: number;
  rebuildCount: number;
  remoteStream: MediaStream | null;
  audioEl: HTMLAudioElement | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  highpassNode: BiquadFilterNode | null;
  lowpassNode: BiquadFilterNode | null;
  shaperNode: WaveShaperNode | null;
  voiceGainNode: GainNode | null;
  analyserNode: AnalyserNode | null;
  dspConnectedToMaster: boolean;
  forceDomAudioFallback: boolean;
  silentRmsWhileSpeakingSince: number;
  noiseSrcNode: AudioBufferSourceNode | null;
  noiseFilterNode: BiquadFilterNode | null;
  noiseGainNode: GainNode | null;
  relayActive: boolean;
  nextRelayPlayAt: number;
  lastRelayHeardAt: number;
  distanceM: number | null;
  signal: RadioSignalQuality;
}

export interface VoiceCallManagerOptions {
  roomId: string;
  playerId: string;
  playerName: string;
  radioModeEnabled: boolean;
  radioClearRangeM: number;
  radioMaxRangeM: number;
  onSnapshot: (snapshot: VoiceCallSnapshot) => void;
  signalingFactory?: VoiceSignalingFactory;
}

export class VoiceCallManager {
  private roomId: string;
  private playerId: string;
  private playerName: string;
  private radioModeEnabled: boolean;
  private radioClearRangeM: number;
  private radioMaxRangeM: number;
  private onSnapshot: (snapshot: VoiceCallSnapshot) => void;
  private signalingFactory?: VoiceSignalingFactory;

  private joined = false;
  private connecting = false;
  private activeChannel: VoiceChannelId | null = null;
  private muted = false;
  private speakerMuted = false;
  private pttMode = false;
  private pttActive = false;
  private localSpeaking = false;
  private playbackBlocked = false;
  private error: string | null = null;

  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private audioCtxStateListenerAttached = false;
  private masterOut: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localSourceNode: MediaStreamAudioSourceNode | null = null;
  private localSpeakingBins: Uint8Array<ArrayBuffer> | null = null;
  private peerSpeakingBins: Uint8Array<ArrayBuffer> | null = null;

  // Relay PCM fallback (solo activo cuando WebRTC falla en redes NAT estrictas)
  private relayCaptureNode: ScriptProcessorNode | null = null;
  private relayMuteSink: GainNode | null = null;
  private relayPcmBuffer: number[] = [];
  private relayTargetSr = 8000;

  private signaling: VoiceSignalingHandle | null = null;

  private peers = new Map<string, InternalPeerRuntime>();
  private simPeers = new Map<
    string,
    {
      playerId: string;
      name: string;
      role: PlayerRole;
      channel: VoiceChannelId;
      speaking: boolean;
      distanceM: number | null;
      signal: RadioSignalQuality;
    }
  >();
  private simSpeechTimers = new Map<string, number>();
  private activeSpeech: { botId: string; botName: string; line: string } | null = null;
  private hasMic = true;
  private myPos: { lat: number; lng: number } | null = null;
  private otherLocations: Record<string, PlayerLocationPayload> = {};
  private dspTimer: number | null = null;
  private healthTimer: number | null = null;
  private lastPeriodicHelloAt = 0;
  private destroyed = false;

  constructor(options: VoiceCallManagerOptions) {
    this.roomId = options.roomId;
    this.playerId = options.playerId;
    this.playerName = options.playerName;
    this.radioModeEnabled = options.radioModeEnabled;
    this.radioClearRangeM = options.radioClearRangeM;
    this.radioMaxRangeM = options.radioMaxRangeM;
    this.pttMode = options.radioModeEnabled;
    this.onSnapshot = options.onSnapshot;
    this.signalingFactory = options.signalingFactory;
  }

  public unlockAudio(): void {
    this.ensureAudioContext();
    let changed = false;

    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx
          .resume()
          .then(() => {
            if (this.playbackBlocked && this.audioCtx?.state === 'running') {
              this.playbackBlocked = false;
              this.syncAllPeersAudioRouting();
              this.emitSnapshot();
            }
          })
          .catch(() => {});
      }
      try {
        const b = this.audioCtx.createBuffer(1, 1, 22050);
        const s = this.audioCtx.createBufferSource();
        s.buffer = b;
        s.connect(this.audioCtx.destination);
        s.start(0);
      } catch {
        // ignore
      }
    }

    for (const peer of this.peers.values()) {
      if (peer.audioEl && peer.remoteStream) {
        if (peer.audioEl.paused) {
          void peer.audioEl
            .play()
            .then(() => {
              if (this.playbackBlocked) {
                this.playbackBlocked = false;
                this.emitSnapshot();
              }
            })
            .catch(() => {});
        }
      }
      this.syncPeerAudioRouting(peer);
    }

    if (this.audioCtx?.state === 'running' && this.playbackBlocked) {
      this.playbackBlocked = false;
      changed = true;
    }
    if (changed) {
      this.emitSnapshot();
    }
  }

  public updateRadioConfig(cfg: {
    radioModeEnabled: boolean;
    radioClearRangeM: number;
    radioMaxRangeM: number;
  }): void {
    const modeChanged = this.radioModeEnabled !== cfg.radioModeEnabled;
    this.radioModeEnabled = cfg.radioModeEnabled;
    this.radioClearRangeM = cfg.radioClearRangeM;
    this.radioMaxRangeM = cfg.radioMaxRangeM;
    if (modeChanged && !cfg.radioModeEnabled) {
      this.pttMode = false;
      this.pttActive = false;
    }
    this.applyMicTransmission();
    this.recomputeAllPeerSignals();
    if (modeChanged) {
      this.syncAllPeersAudioRouting();
    }
    this.emitSnapshot();
  }

  public updatePositions(
    myPos: { lat: number; lng: number } | null,
    otherLocations: Record<string, PlayerLocationPayload>
  ): void {
    this.myPos = myPos;
    this.otherLocations = otherLocations;
    this.recomputeAllPeerSignals();
  }

  public setSimulatedPeers(list: SimulatedVoicePeerInput[]): void {
    const prevSpeaking = new Map<string, boolean>();
    for (const [id, p] of this.simPeers.entries()) {
      prevSpeaking.set(id, p.speaking);
    }

    const nextIds = new Set(list.map((p) => p.playerId));
    for (const [id, timer] of this.simSpeechTimers.entries()) {
      if (!nextIds.has(id) && typeof window !== 'undefined') {
        window.clearTimeout(timer);
        this.simSpeechTimers.delete(id);
      }
    }

    this.simPeers.clear();
    for (const item of list) {
      const sig = this.computeSignalForPeer(item.playerId);
      this.simPeers.set(item.playerId, {
        playerId: item.playerId,
        name: item.name,
        role: item.role,
        channel: item.channel,
        speaking: prevSpeaking.get(item.playerId) ?? false,
        distanceM: sig.distanceM,
        signal: sig,
      });
    }
    this.emitSnapshot();
  }

  public triggerSimulatedSpeech(
    preferredBotId?: string
  ): SimulatedSpeechResult | null {
    if (!this.joined || !this.activeChannel) return null;
    const candidates = Array.from(this.simPeers.values()).filter(
      (p) => p.channel === this.activeChannel
    );
    if (candidates.length === 0) return null;

    const picked =
      (preferredBotId && candidates.find((c) => c.playerId === preferredBotId)) ||
      candidates[Math.floor(Math.random() * candidates.length)];

    const HIDER_LINES = [
      'Aquí posición cubierta, sin buscadores a la vista.',
      'Me muevo por el borde de zona, cambio.',
      '¡Atentos! Escucho pasos cerca de la Baliza.',
      'Aguantando posición, todo despejado por aquí.',
    ];
    const SEEKER_LINES = [
      'Rastreando el sector norte ahora mismo, cambio.',
      'Creo que hay un fugitivo escondido por esta calle.',
      'Cubriendo la futura Baliza, atentos al radar.',
      'Cerrando el cerco hacia el centro de la zona.',
    ];
    const pool = picked.role === 'seeker' ? SEEKER_LINES : HIDER_LINES;
    const line = pool[Math.floor(Math.random() * pool.length)];

    const liveSignal = this.computeSignalForPeer(picked.playerId);
    picked.distanceM = liveSignal.distanceM;
    picked.signal = liveSignal;
    picked.speaking = true;
    this.activeSpeech = {
      botId: picked.playerId,
      botName: picked.name,
      line,
    };

    const stopSpeaking = () => {
      const entry = this.simPeers.get(picked.playerId);
      if (entry) {
        entry.speaking = false;
      }
      if (this.activeSpeech?.botId === picked.playerId) {
        this.activeSpeech = null;
      }
      this.simSpeechTimers.delete(picked.playerId);
      this.emitSnapshot();
    };

    if (typeof window !== 'undefined') {
      const oldTimer = this.simSpeechTimers.get(picked.playerId);
      if (oldTimer !== undefined) {
        window.clearTimeout(oldTimer);
      }
      const timer = window.setTimeout(stopSpeaking, 3400);
      this.simSpeechTimers.set(picked.playerId, timer);
    }

    this.playSynthesizedBotTransmission(picked.role, liveSignal, line, stopSpeaking);
    this.emitSnapshot();

    return {
      botId: picked.playerId,
      botName: picked.name,
      role: picked.role,
      line,
      signal: liveSignal,
    };
  }

  private playSynthesizedBotTransmission(
    role: PlayerRole,
    signal: RadioSignalQuality,
    line: string,
    onDone?: () => void
  ): void {
    if (this.speakerMuted) return;

    const isRadio = this.radioModeEnabled;
    let ttsStarted = false;
    let fallbackTimer: number | null = null;

    const triggerFormantFallback = () => {
      if (this.destroyed || this.speakerMuted || ttsStarted) return;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
      this.ensureAudioContext();
      const fCtx = this.audioCtx;
      const fMaster = this.masterOut;
      if (!fCtx || !fMaster) return;

      const runSynth = () => {
        if (this.destroyed || this.speakerMuted || ttsStarted) return;
        const t0 = fCtx.currentTime + 0.02;
        const hp = fCtx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(isRadio ? signal.highpassHz : 90, t0);

        const lp = fCtx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(isRadio ? signal.lowpassHz : 12000, t0);

        const shaper = fCtx.createWaveShaper();
        shaper.curve = createRadioDistortionCurve(
          isRadio ? Math.round((1 - signal.clarity) * 28) : 0
        );

        const outGain = fCtx.createGain();
        outGain.gain.setValueAtTime(isRadio ? Math.max(0.35, signal.gain) : 0.95, t0);

        hp.connect(lp);
        lp.connect(shaper);
        shaper.connect(outGain);
        outGain.connect(fMaster);

        const basePitch = role === 'seeker' ? 132 : 176;
        const syllables = [
          { t: 0.05, d: 0.16, f: basePitch * 1.02, form: 740 },
          { t: 0.24, d: 0.14, f: basePitch * 1.14, form: 1280 },
          { t: 0.42, d: 0.22, f: basePitch * 0.96, form: 920 },
          { t: 0.72, d: 0.15, f: basePitch * 1.18, form: 1450 },
          { t: 0.9, d: 0.19, f: basePitch * 1.06, form: 860 },
          { t: 1.16, d: 0.14, f: basePitch * 1.1, form: 1180 },
          { t: 1.34, d: 0.24, f: basePitch * 0.92, form: 760 },
          { t: 1.64, d: 0.18, f: basePitch * 0.88, form: 680 },
        ];

        syllables.forEach((syl) => {
          const osc = fCtx.createOscillator();
          const subOsc = fCtx.createOscillator();
          const formant = fCtx.createBiquadFilter();
          const env = fCtx.createGain();

          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(syl.f, t0 + syl.t);
          osc.frequency.linearRampToValueAtTime(syl.f * 0.94, t0 + syl.t + syl.d);

          subOsc.type = 'triangle';
          subOsc.frequency.setValueAtTime(syl.f * 2, t0 + syl.t);

          formant.type = 'bandpass';
          formant.frequency.setValueAtTime(syl.form, t0 + syl.t);
          formant.Q.setValueAtTime(2.0, t0 + syl.t);

          env.gain.setValueAtTime(0.0001, t0 + syl.t);
          env.gain.linearRampToValueAtTime(0.45, t0 + syl.t + 0.025);
          env.gain.setValueAtTime(0.38, t0 + syl.t + syl.d * 0.65);
          env.gain.exponentialRampToValueAtTime(0.0001, t0 + syl.t + syl.d);

          osc.connect(formant);
          subOsc.connect(formant);
          formant.connect(env);
          env.connect(hp);

          osc.start(t0 + syl.t);
          subOsc.start(t0 + syl.t);
          osc.stop(t0 + syl.t + syl.d + 0.02);
          subOsc.stop(t0 + syl.t + syl.d + 0.02);
        });

        if (isRadio) {
          this.playRadioRogerBeep(t0 + 1.92);
        }
      };

      if (fCtx.state === 'suspended') {
        void fCtx.resume().then(runSynth).catch(() => {});
      } else {
        runSynth();
      }
    };

    const hasSpeechApi =
      typeof window !== 'undefined' && 'speechSynthesis' in window;
    if (hasSpeechApi) {
      try {
        const synth = window.speechSynthesis;
        synth.cancel();
        const utter = new SpeechSynthesisUtterance(line);
        utter.lang = 'es-ES';
        const voices = synth.getVoices();
        const esVoice =
          voices.find((v) => v.lang.toLowerCase().startsWith('es-es')) ||
          voices.find((v) => v.lang.toLowerCase().startsWith('es'));
        if (esVoice) {
          utter.voice = esVoice;
        }
        utter.pitch = role === 'seeker' ? 0.86 : 1.1;
        utter.rate = isRadio ? 1.08 : 1.02;
        utter.volume = isRadio
          ? Math.max(0.18, Math.min(1, signal.gain * 0.95))
          : 0.95;

        utter.onstart = () => {
          ttsStarted = true;
          if (fallbackTimer !== null && typeof window !== 'undefined') {
            window.clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
        };
        utter.onend = () => {
          if (isRadio) {
            this.playRadioRogerBeep();
          }
          onDone?.();
        };
        utter.onerror = () => {
          triggerFormantFallback();
        };
        synth.speak(utter);
        if (typeof window !== 'undefined') {
          fallbackTimer = window.setTimeout(triggerFormantFallback, 480);
        }
      } catch {
        triggerFormantFallback();
      }
    } else {
      triggerFormantFallback();
    }

    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const masterOut = this.masterOut;
    if (!ctx || !masterOut) return;

    const scheduleRadioFx = () => {
      if (this.destroyed || this.speakerMuted || !isRadio) return;
      const now = ctx.currentTime + 0.02;
      const dur = 2.4;

      const sqOsc = ctx.createOscillator();
      const sqGain = ctx.createGain();
      sqOsc.type = 'square';
      sqOsc.frequency.setValueAtTime(1240, now);
      sqGain.gain.setValueAtTime(0.11, now);
      sqGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      sqOsc.connect(sqGain);
      sqGain.connect(masterOut);
      sqOsc.start(now);
      sqOsc.stop(now + 0.08);

      if (signal.noiseLevel > 0.005 && this.noiseBuffer) {
        const nSrc = ctx.createBufferSource();
        nSrc.buffer = this.noiseBuffer;
        nSrc.loop = true;

        const nFilter = ctx.createBiquadFilter();
        nFilter.type = 'bandpass';
        nFilter.frequency.setValueAtTime(1250, now);
        nFilter.Q.setValueAtTime(0.85, now);

        const nGain = ctx.createGain();
        const amp = Math.max(0.06, Math.min(0.65, signal.noiseLevel * 0.95));
        nGain.gain.setValueAtTime(0.001, now);
        nGain.gain.linearRampToValueAtTime(amp, now + 0.08);
        nGain.gain.setValueAtTime(amp, now + dur - 0.14);
        nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

        nSrc.connect(nFilter);
        nFilter.connect(nGain);
        nGain.connect(masterOut);
        nSrc.start(now + 0.03);
        nSrc.stop(now + dur);
      }
    };

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          scheduleRadioFx();
        })
        .catch(() => {});
    } else {
      scheduleRadioFx();
    }
  }

  private playRadioRogerBeep(atTime?: number): void {
    if (!this.audioCtx || !this.masterOut || this.speakerMuted) return;
    const ctx = this.audioCtx;
    const t = atTime ?? ctx.currentTime + 0.01;
    const rb = ctx.createOscillator();
    const rbGain = ctx.createGain();
    rb.type = 'triangle';
    rb.frequency.setValueAtTime(1046.5, t);
    rb.frequency.setValueAtTime(783.99, t + 0.06);
    rbGain.gain.setValueAtTime(0.11, t);
    rbGain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    rb.connect(rbGain);
    rbGain.connect(this.masterOut);
    rb.start(t);
    rb.stop(t + 0.16);
  }

  public async join(
    channel: VoiceChannelId,
    options?: { allowNoMic?: boolean }
  ): Promise<boolean> {
    if (this.destroyed) return false;
    if (this.joined && this.activeChannel === channel) return true;

    // Desbloquear AudioContext sincrónicamente dentro del gesto del usuario antes de cualquier await
    this.unlockAudio();

    this.connecting = true;
    this.error = null;
    this.activeChannel = channel;
    this.emitSnapshot();

    const allowNoMic = Boolean(options?.allowNoMic);
    const hasCustomSignaling = Boolean(this.signalingFactory);

    try {
      if (
        !hasCustomSignaling &&
        (typeof window === 'undefined' ||
          typeof navigator === 'undefined' ||
          typeof RTCPeerConnection === 'undefined')
      ) {
        if (!allowNoMic) {
          throw new Error('Tu navegador no admite llamadas de voz WebRTC.');
        }
      }

      if (!this.localStream) {
        if (
          typeof navigator !== 'undefined' &&
          navigator.mediaDevices?.getUserMedia
        ) {
          try {
            this.localStream = await navigator.mediaDevices.getUserMedia({
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
              video: false,
            });
            this.hasMic = true;
          } catch (micErr) {
            if (!allowNoMic) {
              throw micErr;
            }
            this.hasMic = false;
          }
        } else if (allowNoMic) {
          this.hasMic = false;
        } else {
          throw new Error('Tu navegador no admite acceso al micrófono.');
        }
      }

      // En iOS/Android el prompt de permisos suele suspender el AudioContext: re-desbloquear tras getUserMedia
      this.ensureAudioContext();
      this.setupLocalAnalyser();

      if (!this.signaling && (typeof RTCPeerConnection !== 'undefined' || hasCustomSignaling)) {
        const factory = this.signalingFactory || subscribeVoiceSignaling;
        this.signaling = factory(
          this.roomId,
          (msg) => {
            void this.handleSignal(msg);
          },
          () => {
            if (this.joined && this.activeChannel) {
              this.sendHello(undefined, this.activeChannel);
            }
          }
        );
      }

      this.joined = true;
      this.connecting = false;
      this.applyMicTransmission();
      this.startDspLoop();
      this.startHealthLoop();

      this.sendHello(undefined, channel);
      this.emitSnapshot();
      return true;
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      let friendly = 'No se pudo activar el micrófono para la llamada.';
      if (
        rawMsg.toLowerCase().includes('permission') ||
        rawMsg.toLowerCase().includes('notallowed')
      ) {
        friendly = 'Permiso de micrófono denegado. Puedes activarlo o entrar solo a escuchar.';
      } else if (rawMsg.toLowerCase().includes('notfound')) {
        friendly = 'No se detectó micrófono. Puedes entrar en modo solo escucha.';
      } else if (rawMsg) {
        friendly = rawMsg;
      }
      this.connecting = false;
      this.joined = false;
      this.error = friendly;
      this.emitSnapshot();
      return false;
    }
  }

  public async reconnectAll(): Promise<void> {
    if (!this.joined || !this.activeChannel) return;
    this.unlockAudio();

    this.sendHello(undefined, this.activeChannel);

    for (const peer of Array.from(this.peers.values())) {
      if (!this.isPeerAudioConnected(peer)) {
        await this.rebuildPeerConnection(peer);
      } else if (this.playerId < peer.playerId) {
        await this.sendOffer(peer, { iceRestart: true });
      }
    }
    this.emitSnapshot();
  }

  public updateChannel(nextChannel: VoiceChannelId | null): void {
    if (nextChannel === null) {
      if (this.joined || this.connecting) {
        this.leave();
      } else {
        this.activeChannel = null;
        this.emitSnapshot();
      }
      return;
    }

    if (!this.joined) {
      this.activeChannel = nextChannel;
      this.emitSnapshot();
      return;
    }

    if (this.activeChannel === nextChannel) return;

    this.activeChannel = nextChannel;
    for (const [peerId, peer] of this.peers.entries()) {
      if (peer.channel !== nextChannel) {
        this.disposePeer(peerId);
      }
    }

    this.sendHello(undefined, nextChannel);
    this.emitSnapshot();
  }

  public setMuted(muted: boolean): void {
    this.unlockAudio();
    this.muted = muted;
    if (muted) {
      this.pttActive = false;
      this.localSpeaking = false;
    }
    this.applyMicTransmission();
    this.broadcastState();
    this.emitSnapshot();
  }

  public setSpeakerMuted(speakerMuted: boolean): void {
    this.unlockAudio();
    this.speakerMuted = speakerMuted;
    if (this.masterOut && this.audioCtx) {
      this.masterOut.gain.setTargetAtTime(
        speakerMuted ? 0 : 1,
        this.audioCtx.currentTime,
        0.02
      );
    }
    this.syncAllPeersAudioRouting();
    this.emitSnapshot();
  }

  public setPttMode(pttMode: boolean): void {
    this.unlockAudio();
    this.pttMode = pttMode;
    if (!pttMode) {
      this.pttActive = false;
    }
    this.applyMicTransmission();
    this.broadcastState();
    this.emitSnapshot();
  }

  public setPttActive(active: boolean): void {
    this.unlockAudio();
    this.pttActive = active;
    if (active && this.muted) {
      this.muted = false;
    }
    this.applyMicTransmission();
    this.broadcastState();
    this.emitSnapshot();
  }

  public leave(): void {
    if (this.joined && this.signaling) {
      this.signaling.send({
        type: 'leave',
        fromId: this.playerId,
      });
    }
    this.joined = false;
    this.connecting = false;
    this.pttActive = false;
    this.localSpeaking = false;
    this.playbackBlocked = false;

    if (this.dspTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.dspTimer);
      this.dspTimer = null;
    }
    if (this.healthTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.healthTimer);
      this.healthTimer = null;
    }

    this.stopRelayCapture();

    for (const timer of this.simSpeechTimers.values()) {
      if (typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
    this.simSpeechTimers.clear();
    for (const sim of this.simPeers.values()) {
      sim.speaking = false;
    }
    this.activeSpeech = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    for (const peerId of Array.from(this.peers.keys())) {
      this.disposePeer(peerId);
    }

    if (this.signaling) {
      this.signaling.unsubscribe();
      this.signaling = null;
    }

    if (this.localSourceNode) {
      try {
        this.localSourceNode.disconnect();
      } catch {
        // ignore
      }
      this.localSourceNode = null;
    }
    this.localAnalyser = null;

    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }

    this.emitSnapshot();
  }

  public destroy(): void {
    this.destroyed = true;
    this.leave();
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    this.audioCtxStateListenerAttached = false;
    this.masterOut = null;
    this.noiseBuffer = null;
  }

  private isEffectivelyMuted(): boolean {
    if (!this.hasMic || this.muted) return true;
    if (this.radioModeEnabled && this.pttMode) {
      return !this.pttActive;
    }
    return false;
  }

  private applyMicTransmission(): void {
    if (!this.localStream) return;
    const enabled = !this.isEffectivelyMuted();
    this.localStream.getAudioTracks().forEach((track) => {
      track.enabled = enabled;
    });
  }

  private ensureAudioContext(): void {
    if (typeof window === 'undefined') return;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return;
    if (!this.audioCtx) {
      this.audioCtx = new Ctor();
      this.masterOut = this.audioCtx.createGain();
      this.masterOut.gain.value = this.speakerMuted ? 0 : 1;
      this.masterOut.connect(this.audioCtx.destination);
      const sampleRate = this.audioCtx.sampleRate;
      const length = sampleRate * 2;
      const buffer = this.audioCtx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.08 * white) / 1.08;
        data[i] = white * 0.45 + lastOut * 1.1;
      }
      this.noiseBuffer = buffer;
    }
    if (!this.audioCtxStateListenerAttached && this.audioCtx) {
      this.audioCtxStateListenerAttached = true;
      this.audioCtx.onstatechange = () => {
        if (!this.audioCtx || this.destroyed) return;
        if (this.audioCtx.state === 'running' && this.playbackBlocked) {
          this.playbackBlocked = false;
        }
        this.syncAllPeersAudioRouting();
        this.emitSnapshot();
      };
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx
        .resume()
        .then(() => {
          if (this.playbackBlocked && this.audioCtx?.state === 'running') {
            this.playbackBlocked = false;
            this.syncAllPeersAudioRouting();
            this.emitSnapshot();
          }
        })
        .catch(() => {});
    }
  }

  private setupLocalAnalyser(): void {
    if (!this.audioCtx || !this.localStream || this.localSourceNode) return;
    try {
      this.localSourceNode = this.audioCtx.createMediaStreamSource(
        this.localStream
      );
      this.localAnalyser = this.audioCtx.createAnalyser();
      this.localAnalyser.fftSize = 256;
      this.localSourceNode.connect(this.localAnalyser);
      this.localSpeakingBins = new Uint8Array(
        new ArrayBuffer(this.localAnalyser.frequencyBinCount)
      );
    } catch {
      this.localAnalyser = null;
    }
  }

  private isPeerWebRtcConnected(peer: InternalPeerRuntime): boolean {
    const conn = peer.pc.connectionState;
    const ice = peer.pc.iceConnectionState;
    return (
      conn === 'connected' ||
      ice === 'connected' ||
      ice === 'completed'
    );
  }

  private isPeerAudioConnected(peer: InternalPeerRuntime): boolean {
    return this.isPeerWebRtcConnected(peer) || peer.relayActive;
  }

  private computePeerSpeaking(peer: InternalPeerRuntime): boolean {
    if (peer.muted || !this.isPeerAudioConnected(peer)) {
      return false;
    }
    return peer.audioSpeaking || peer.signalSpeaking;
  }

  private syncRelayCaptureState(): void {
    const anyRelayNeeded = Array.from(this.peers.values()).some(
      (p) => p.relayActive && !this.isPeerWebRtcConnected(p)
    );
    if (anyRelayNeeded && this.joined && this.localStream && this.hasMic) {
      this.startRelayCapture();
    } else {
      this.stopRelayCapture();
    }
  }

  private startRelayCapture(): void {
    if (
      this.relayCaptureNode ||
      !this.audioCtx ||
      !this.localSourceNode ||
      typeof this.audioCtx.createScriptProcessor !== 'function'
    ) {
      return;
    }
    try {
      const ctx = this.audioCtx;
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      const ratio = Math.max(1, ctx.sampleRate / this.relayTargetSr);
      const chunkSamples = Math.round(this.relayTargetSr * 0.24); // ~240ms

      proc.onaudioprocess = (ev) => {
        if (!this.joined || !this.activeChannel || this.isEffectivelyMuted()) {
          this.relayPcmBuffer.length = 0;
          return;
        }
        const relayTargets = Array.from(this.peers.values()).filter(
          (p) => p.relayActive && !this.isPeerWebRtcConnected(p)
        );
        if (relayTargets.length === 0) return;

        const input = ev.inputBuffer.getChannelData(0);
        for (let i = 0; i < input.length; i += ratio) {
          const idx = Math.min(input.length - 1, Math.floor(i));
          this.relayPcmBuffer.push(input[idx]);
        }

        if (this.relayPcmBuffer.length >= chunkSamples) {
          const slice = this.relayPcmBuffer.splice(0, chunkSamples);
          let sumSq = 0;
          for (let i = 0; i < slice.length; i++) {
            sumSq += slice[i] * slice[i];
          }
          const rms = Math.sqrt(sumSq / slice.length);
          // Solo enviar si hay voz real (ahorra ancho de banda y evita eco de fondo)
          if (rms < 0.016) return;

          const int16 = new Int16Array(slice.length);
          for (let i = 0; i < slice.length; i++) {
            const clamped = Math.max(-1, Math.min(1, slice[i]));
            int16[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
          }
          const encoded = int16ToBase64(int16);
          for (const target of relayTargets) {
            this.signaling?.send({
              type: 'pcm',
              fromId: this.playerId,
              toId: target.playerId,
              channel: this.activeChannel,
              sr: this.relayTargetSr,
              data: encoded,
            });
          }
        }
      };

      this.localSourceNode.connect(proc);
      proc.connect(silentGain);
      silentGain.connect(ctx.destination);
      this.relayCaptureNode = proc;
      this.relayMuteSink = silentGain;
    } catch {
      this.stopRelayCapture();
    }
  }

  private stopRelayCapture(): void {
    this.relayPcmBuffer.length = 0;
    if (this.relayCaptureNode) {
      try {
        this.relayCaptureNode.onaudioprocess = null;
        this.relayCaptureNode.disconnect();
      } catch {
        // ignore
      }
      this.relayCaptureNode = null;
    }
    if (this.relayMuteSink) {
      try {
        this.relayMuteSink.disconnect();
      } catch {
        // ignore
      }
      this.relayMuteSink = null;
    }
  }

  private playRelayPcmChunk(
    peer: InternalPeerRuntime,
    sampleRate: number,
    b64Data: string
  ): void {
    if (this.speakerMuted || this.destroyed) return;
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const masterOut = this.masterOut;
    if (!ctx || !masterOut) return;
    if (ctx.state === 'suspended') {
      if (!this.playbackBlocked) {
        this.playbackBlocked = true;
        this.emitSnapshot();
      }
      return;
    }

    const int16 = base64ToInt16(b64Data);
    if (!int16 || int16.length === 0) return;

    const safeSr = Math.max(4000, Math.min(48000, sampleRate || 8000));
    const audioBuf = ctx.createBuffer(1, int16.length, safeSr);
    const out = audioBuf.getChannelData(0);
    for (let i = 0; i < int16.length; i++) {
      out[i] = int16[i] / 32768;
    }

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;

    if (this.radioModeEnabled) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = peer.signal.highpassHz;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = peer.signal.lowpassHz;
      const g = ctx.createGain();
      g.gain.value = peer.signal.gain;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(g);
      g.connect(masterOut);
    } else {
      src.connect(masterOut);
    }

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, peer.nextRelayPlayAt);
    peer.nextRelayPlayAt = startAt + audioBuf.duration;
    peer.lastRelayHeardAt = Date.now();
    src.start(startAt);
  }

  private startDspLoop(): void {
    if (typeof window === 'undefined' || this.dspTimer !== null) return;
    this.dspTimer = window.setInterval(() => {
      if (!this.joined) return;
      let changed = false;
      const nowMs = Date.now();

      // 1. Nivel de habla local
      if (this.localAnalyser && this.localSpeakingBins && !this.isEffectivelyMuted()) {
        this.localAnalyser.getByteTimeDomainData(this.localSpeakingBins);
        let sum = 0;
        for (let i = 0; i < this.localSpeakingBins.length; i++) {
          const v = (this.localSpeakingBins[i] - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / this.localSpeakingBins.length);
        const speakingNow = rms > 0.028;
        if (speakingNow !== this.localSpeaking) {
          this.localSpeaking = speakingNow;
          changed = true;
          this.broadcastState();
        }
      } else if (this.localSpeaking) {
        this.localSpeaking = false;
        changed = true;
        this.broadcastState();
      }

      // 2. Nivel de habla remoto + detector de bug Chrome WebRTC-WebAudio + modulación estática
      for (const peer of this.peers.values()) {
        let rms = 0;
        if (peer.analyserNode) {
          if (
            !this.peerSpeakingBins ||
            this.peerSpeakingBins.length !== peer.analyserNode.frequencyBinCount
          ) {
            this.peerSpeakingBins = new Uint8Array(
              new ArrayBuffer(peer.analyserNode.frequencyBinCount)
            );
          }
          peer.analyserNode.getByteTimeDomainData(this.peerSpeakingBins);
          let sum = 0;
          for (let i = 0; i < this.peerSpeakingBins.length; i++) {
            const v = (this.peerSpeakingBins[i] - 128) / 128;
            sum += v * v;
          }
          rms = Math.sqrt(sum / this.peerSpeakingBins.length);
          const audioSpeakingNow = !peer.muted && rms > 0.02;
          if (audioSpeakingNow !== peer.audioSpeaking) {
            peer.audioSpeaking = audioSpeakingNow;
          }
        }

        if (peer.relayActive && nowMs - peer.lastRelayHeardAt < 450) {
          peer.audioSpeaking = true;
        }

        // Watchdog Chrome/Safari: si en Modo Radio el otro jugador habla estando conectado
        // pero el nodo WebAudio recibe 0 absoluto durante >550ms, conmutar automáticamente al <audio> DOM
        if (
          this.radioModeEnabled &&
          !peer.forceDomAudioFallback &&
          this.isPeerWebRtcConnected(peer) &&
          peer.dspConnectedToMaster &&
          peer.signalSpeaking &&
          !peer.muted &&
          rms < 0.001
        ) {
          if (peer.silentRmsWhileSpeakingSince === 0) {
            peer.silentRmsWhileSpeakingSince = nowMs;
          } else if (nowMs - peer.silentRmsWhileSpeakingSince >= 550) {
            peer.forceDomAudioFallback = true;
            this.syncPeerAudioRouting(peer);
          }
        } else {
          peer.silentRmsWhileSpeakingSince = 0;
        }

        const nextSpeaking = this.computePeerSpeaking(peer);
        if (nextSpeaking !== peer.speaking) {
          peer.speaking = nextSpeaking;
          changed = true;
        }

        if (peer.noiseGainNode && this.audioCtx) {
          const baseNoise =
            this.radioModeEnabled && this.isPeerAudioConnected(peer)
              ? peer.signal.noiseLevel
              : 0;
          const voiceActivityBoost =
            !peer.muted && (peer.speaking || rms > 0.015) ? 1 : 0.14;
          const targetNoise = this.speakerMuted
            ? 0
            : baseNoise * voiceActivityBoost * 0.42;
          peer.noiseGainNode.gain.setTargetAtTime(
            targetNoise,
            this.audioCtx.currentTime,
            0.05
          );
        }
      }

      if (changed) {
        this.emitSnapshot();
      }
    }, 95);
  }

  private startHealthLoop(): void {
    if (typeof window === 'undefined' || this.healthTimer !== null) return;
    this.lastPeriodicHelloAt = Date.now();
    this.healthTimer = window.setInterval(() => {
      if (!this.joined || !this.activeChannel || this.destroyed) return;
      const now = Date.now();

      const hasUnconnectedPeers = Array.from(this.peers.values()).some(
        (p) => !this.isPeerWebRtcConnected(p)
      );

      // Reanunciar presencia periódicamente si aún no hay pares conectados o alguno está negociando
      if (
        (this.peers.size === 0 || hasUnconnectedPeers) &&
        now - this.lastPeriodicHelloAt >= 3200
      ) {
        this.lastPeriodicHelloAt = now;
        this.sendHello(undefined, this.activeChannel);
      }

      let changed = false;
      for (const peer of Array.from(this.peers.values())) {
        if (this.isPeerWebRtcConnected(peer)) {
          if (peer.relayActive) {
            peer.relayActive = false;
            this.syncRelayCaptureState();
            changed = true;
          }
          continue;
        }

        const ageMs = now - Math.max(peer.createdAt, peer.lastOfferAt);
        const state = peer.pc.connectionState;
        const iceState = peer.pc.iceConnectionState;

        // Si el handshake se atascó en 'new'/'connecting'/'disconnected' > 4.5s, forzar ICE restart
        if (
          ageMs >= 4500 &&
          peer.iceRestartCount < 2 &&
          (state === 'new' ||
            state === 'connecting' ||
            state === 'disconnected' ||
            iceState === 'checking' ||
            iceState === 'new')
        ) {
          peer.iceRestartCount += 1;
          peer.lastOfferAt = now;
          if (this.playerId < peer.playerId) {
            void this.sendOffer(peer, { iceRestart: true });
          } else {
            this.signaling?.send({
              type: 'renegotiate',
              fromId: this.playerId,
              toId: peer.playerId,
              channel: this.activeChannel,
              iceRestart: true,
            });
          }
        }

        // Si WebRTC falla o sigue sin conectar tras 8s (típico CGNAT 4G/5G), activar relay PCM de respaldo
        if (
          !peer.relayActive &&
          (state === 'failed' ||
            iceState === 'failed' ||
            now - peer.createdAt >= 8000)
        ) {
          peer.relayActive = true;
          this.syncRelayCaptureState();
          changed = true;
        }

        // Un intento limpio de reconstruir RTCPeerConnection si quedó en 'failed' o colgado > 14s
        if (
          peer.rebuildCount < 1 &&
          (state === 'failed' || iceState === 'failed' || now - peer.createdAt >= 14000)
        ) {
          peer.rebuildCount += 1;
          void this.rebuildPeerConnection(peer);
        }
      }

      if (changed) {
        this.emitSnapshot();
      }
    }, 2200);
  }

  private sendHello(toId?: string, channelOverride?: VoiceChannelId): void {
    const channel = channelOverride ?? this.activeChannel;
    if (!channel || !this.signaling) return;
    this.signaling.send({
      type: 'hello',
      fromId: this.playerId,
      ...(toId ? { toId } : {}),
      fromName: this.playerName,
      channel,
      muted: this.isEffectivelyMuted(),
      speaking: this.localSpeaking,
    });
  }

  private broadcastState(): void {
    if (!this.joined || !this.activeChannel || !this.signaling) return;
    this.signaling.send({
      type: 'state',
      fromId: this.playerId,
      fromName: this.playerName,
      channel: this.activeChannel,
      muted: this.isEffectivelyMuted(),
      speaking: this.localSpeaking,
    });
  }

  private async sendOffer(
    peer: InternalPeerRuntime,
    options?: { iceRestart?: boolean }
  ): Promise<void> {
    if (!this.joined || !this.activeChannel) return;
    if (peer.makingOffer) return;
    if (!options?.iceRestart && peer.pc.signalingState !== 'stable') return;
    try {
      peer.makingOffer = true;
      peer.lastOfferAt = Date.now();
      const offer = await peer.pc.createOffer(
        options?.iceRestart ? { iceRestart: true } : undefined
      );
      if (
        !options?.iceRestart &&
        peer.pc.signalingState !== 'stable'
      ) {
        return;
      }
      await peer.pc.setLocalDescription(offer);
      if (peer.pc.localDescription && this.activeChannel) {
        this.signaling?.send({
          type: 'offer',
          fromId: this.playerId,
          toId: peer.playerId,
          fromName: this.playerName,
          channel: this.activeChannel,
          sdp: peer.pc.localDescription.toJSON(),
        });
      }
    } catch {
      // Ignore transient offer error
    } finally {
      peer.makingOffer = false;
    }
  }

  private async rebuildPeerConnection(
    oldPeer: InternalPeerRuntime
  ): Promise<void> {
    if (!this.joined || !this.activeChannel) return;
    const { playerId, name, channel, muted, signalSpeaking, relayActive, rebuildCount } =
      oldPeer;
    this.disposePeer(playerId);
    const fresh = this.createPeerRuntime(playerId, name, channel, muted);
    fresh.signalSpeaking = signalSpeaking;
    fresh.relayActive = relayActive;
    fresh.rebuildCount = rebuildCount;
    this.syncRelayCaptureState();

    if (this.playerId < playerId) {
      await this.sendOffer(fresh);
    } else {
      this.sendHello(playerId, channel);
    }
    this.emitSnapshot();
  }

  private async handleSignal(msg: VoiceSignalMessage): Promise<void> {
    if (!this.joined || !this.activeChannel || msg.fromId === this.playerId) {
      return;
    }

    if (msg.type === 'leave') {
      if (this.peers.has(msg.fromId)) {
        this.disposePeer(msg.fromId);
        this.syncRelayCaptureState();
        this.emitSnapshot();
      }
      return;
    }

    if (msg.type === 'pcm') {
      if (msg.toId !== this.playerId || msg.channel !== this.activeChannel) {
        return;
      }
      const peer =
        this.peers.get(msg.fromId) ||
        this.createPeerRuntime(msg.fromId, 'Jugador', msg.channel, false);
      if (!peer.relayActive) {
        peer.relayActive = true;
        this.syncRelayCaptureState();
      }
      this.playRelayPcmChunk(peer, msg.sr, msg.data);
      return;
    }

    if (msg.type === 'renegotiate') {
      if (msg.toId !== this.playerId || msg.channel !== this.activeChannel) {
        return;
      }
      const peer = this.peers.get(msg.fromId);
      if (peer && this.playerId < msg.fromId) {
        await this.sendOffer(peer, { iceRestart: msg.iceRestart });
      }
      return;
    }

    if (msg.type === 'state') {
      if (msg.channel !== this.activeChannel) {
        if (this.peers.has(msg.fromId)) {
          this.disposePeer(msg.fromId);
          this.syncRelayCaptureState();
          this.emitSnapshot();
        }
        return;
      }
      const existing = this.peers.get(msg.fromId);
      if (existing) {
        existing.name = msg.fromName || existing.name;
        existing.muted = msg.muted;
        existing.signalSpeaking = msg.speaking;
        existing.speaking = this.computePeerSpeaking(existing);
        this.emitSnapshot();
        return;
      }

      // FIX CRÍTICO: Si recibimos 'state' de un par que aún no conocíamos (p. ej. porque entró antes),
      // creamos el peer y arrancamos negociación inmediatamente en lugar de ignorar el mensaje.
      const peer = this.createPeerRuntime(
        msg.fromId,
        msg.fromName,
        msg.channel,
        msg.muted
      );
      peer.signalSpeaking = msg.speaking;
      peer.speaking = this.computePeerSpeaking(peer);

      if (this.playerId < msg.fromId) {
        await this.sendOffer(peer);
      } else {
        this.sendHello(msg.fromId, msg.channel);
      }
      this.emitSnapshot();
      return;
    }

    if (msg.type === 'hello') {
      if (msg.toId && msg.toId !== this.playerId) {
        return;
      }
      if (msg.channel !== this.activeChannel) {
        if (this.peers.has(msg.fromId)) {
          this.disposePeer(msg.fromId);
          this.syncRelayCaptureState();
          this.emitSnapshot();
        }
        return;
      }

      const existing = this.peers.get(msg.fromId);
      if (existing) {
        existing.name = msg.fromName || existing.name;
        existing.muted = msg.muted;
        existing.signalSpeaking = msg.speaking;
        existing.speaking = this.computePeerSpeaking(existing);
      }

      const peer =
        existing ||
        this.createPeerRuntime(msg.fromId, msg.fromName, msg.channel, msg.muted);
      peer.signalSpeaking = msg.speaking;
      peer.speaking = this.computePeerSpeaking(peer);

      // Si quien saluda no sabe de nosotros todavía (o no es un saludo dirigido), responder con hello/state
      const now = Date.now();
      if (!existing || now - peer.lastHelloBackAt > 1200) {
        peer.lastHelloBackAt = now;
        this.broadcastState();
      }

      // El par con ID lexicográficamente menor inicia la oferta WebRTC (Perfect Negotiation)
      if (this.playerId < msg.fromId && peer.pc.signalingState === 'stable') {
        await this.sendOffer(peer);
      }
      this.emitSnapshot();
      return;
    }

    if (msg.type === 'offer') {
      if (msg.toId !== this.playerId || msg.channel !== this.activeChannel) {
        return;
      }
      const peer =
        this.peers.get(msg.fromId) ||
        this.createPeerRuntime(msg.fromId, msg.fromName, msg.channel, false);
      peer.name = msg.fromName || peer.name;

      const isPolite = this.playerId > msg.fromId;
      const offerCollision =
        peer.makingOffer || peer.pc.signalingState !== 'stable';
      peer.ignoreOffer = !isPolite && offerCollision;
      if (peer.ignoreOffer) {
        return;
      }

      try {
        if (offerCollision && isPolite) {
          await peer.pc.setLocalDescription({ type: 'rollback' });
        }
        await peer.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        await this.flushCandidates(peer);
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        if (peer.pc.localDescription) {
          this.signaling?.send({
            type: 'answer',
            fromId: this.playerId,
            toId: msg.fromId,
            channel: this.activeChannel,
            sdp: peer.pc.localDescription.toJSON(),
          });
        }
      } catch {
        // Ignore offer negotiation error
      }
      this.emitSnapshot();
      return;
    }

    if (msg.type === 'answer') {
      if (msg.toId !== this.playerId || msg.channel !== this.activeChannel) {
        return;
      }
      const peer = this.peers.get(msg.fromId);
      if (!peer) return;
      try {
        if (peer.pc.signalingState === 'have-local-offer') {
          await peer.pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await this.flushCandidates(peer);
        }
      } catch {
        // Ignore answer error
      }
      this.emitSnapshot();
      return;
    }

    if (msg.type === 'ice') {
      if (msg.toId !== this.playerId) return;
      const peer = this.peers.get(msg.fromId);
      if (!peer) return;
      if (peer.pc.remoteDescription) {
        try {
          await peer.pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          if (!peer.ignoreOffer) {
            // Ignore stale ICE
          }
        }
      } else {
        peer.pendingCandidates.push(msg.candidate);
      }
    }
  }

  private async flushCandidates(peer: InternalPeerRuntime): Promise<void> {
    while (peer.pendingCandidates.length > 0) {
      const candidate = peer.pendingCandidates.shift();
      if (!candidate) continue;
      try {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore invalid ICE
      }
    }
  }

  private createPeerRuntime(
    peerId: string,
    peerName: string,
    channel: VoiceChannelId,
    muted: boolean
  ): InternalPeerRuntime {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const signal = this.computeSignalForPeer(peerId);
    const now = Date.now();

    const runtime: InternalPeerRuntime = {
      playerId: peerId,
      name: peerName || 'Jugador',
      channel,
      muted,
      signalSpeaking: false,
      audioSpeaking: false,
      speaking: false,
      pc,
      makingOffer: false,
      ignoreOffer: false,
      pendingCandidates: [],
      createdAt: now,
      lastOfferAt: 0,
      lastHelloBackAt: 0,
      iceRestartCount: 0,
      rebuildCount: 0,
      remoteStream: null,
      audioEl: null,
      sourceNode: null,
      highpassNode: null,
      lowpassNode: null,
      shaperNode: null,
      voiceGainNode: null,
      analyserNode: null,
      dspConnectedToMaster: false,
      forceDomAudioFallback: false,
      silentRmsWhileSpeakingSince: 0,
      noiseSrcNode: null,
      noiseFilterNode: null,
      noiseGainNode: null,
      relayActive: false,
      nextRelayPlayAt: 0,
      lastRelayHeardAt: 0,
      distanceM: signal.distanceM,
      signal,
    };

    if (this.localStream && this.localStream.getAudioTracks().length > 0) {
      this.localStream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    } else if (typeof pc.addTransceiver === 'function') {
      // Garantiza negociación SDP de recepción de audio aunque este jugador esté en modo solo escucha
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.signaling) {
        this.signaling.send({
          type: 'ice',
          fromId: this.playerId,
          toId: peerId,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    const handleConnectionUpdate = () => {
      if (this.isPeerWebRtcConnected(runtime)) {
        runtime.iceRestartCount = 0;
        if (runtime.relayActive) {
          runtime.relayActive = false;
          this.syncRelayCaptureState();
        }
      }
      runtime.speaking = this.computePeerSpeaking(runtime);
      this.emitSnapshot();
    };

    pc.onconnectionstatechange = handleConnectionUpdate;
    pc.oniceconnectionstatechange = handleConnectionUpdate;

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] || new MediaStream([ev.track]);
      this.attachRemoteAudio(runtime, stream);
      runtime.speaking = this.computePeerSpeaking(runtime);
      this.emitSnapshot();
    };

    this.peers.set(peerId, runtime);
    return runtime;
  }

  private syncAllPeersAudioRouting(): void {
    for (const peer of this.peers.values()) {
      this.syncPeerAudioRouting(peer);
    }
  }

  private syncPeerAudioRouting(peer: InternalPeerRuntime): void {
    const canRunWebAudioDsp =
      this.radioModeEnabled &&
      !peer.forceDomAudioFallback &&
      Boolean(this.audioCtx) &&
      this.audioCtx?.state === 'running' &&
      Boolean(this.masterOut) &&
      Boolean(peer.voiceGainNode);

    if (peer.voiceGainNode && this.masterOut) {
      try {
        if (canRunWebAudioDsp && !peer.dspConnectedToMaster) {
          peer.voiceGainNode.connect(this.masterOut);
          peer.dspConnectedToMaster = true;
        } else if (!canRunWebAudioDsp && peer.dspConnectedToMaster) {
          peer.voiceGainNode.disconnect(this.masterOut);
          peer.dspConnectedToMaster = false;
        }
      } catch {
        // ignore
      }
    }

    if (peer.audioEl) {
      if (canRunWebAudioDsp) {
        // El DSP Web Audio reproduce el audio filtrado; el <audio> DOM solo mantiene activo el stream
        peer.audioEl.muted = true;
      } else {
        // Modo llamada normal o respaldo automático: reproducción nativa vía <audio> DOM
        peer.audioEl.muted = this.speakerMuted;
        peer.audioEl.volume = this.radioModeEnabled
          ? Math.max(0.25, Math.min(1, peer.signal.gain))
          : 1;
      }
    }
  }

  private attachRemoteAudio(
    runtime: InternalPeerRuntime,
    stream: MediaStream
  ): void {
    runtime.remoteStream = stream;
    this.ensureAudioContext();

    if (typeof document !== 'undefined' && !runtime.audioEl) {
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.srcObject = stream;
      const host = getOrCreateAudioHost();
      if (host) {
        host.appendChild(audioEl);
      }
      runtime.audioEl = audioEl;
      this.syncPeerAudioRouting(runtime);
      void audioEl
        .play()
        .then(() => {
          if (this.playbackBlocked && (!this.radioModeEnabled || this.audioCtx?.state === 'running')) {
            this.playbackBlocked = false;
            this.emitSnapshot();
          }
        })
        .catch(() => {
          if (!this.speakerMuted) {
            this.playbackBlocked = true;
            this.emitSnapshot();
          }
        });
    } else if (runtime.audioEl) {
      runtime.audioEl.srcObject = stream;
      this.syncPeerAudioRouting(runtime);
      if (runtime.audioEl.paused) {
        void runtime.audioEl.play().catch(() => {
          if (!this.speakerMuted) {
            this.playbackBlocked = true;
            this.emitSnapshot();
          }
        });
      }
    }

    if (!this.audioCtx || !this.masterOut) {
      return;
    }

    if (this.radioModeEnabled && this.audioCtx.state === 'suspended' && !this.speakerMuted) {
      this.playbackBlocked = true;
    }

    if (runtime.sourceNode) {
      this.syncPeerAudioRouting(runtime);
      return;
    }

    try {
      const ctx = this.audioCtx;
      const source = ctx.createMediaStreamSource(stream);
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      const shaper = ctx.createWaveShaper();
      shaper.curve = createRadioDistortionCurve(12);
      shaper.oversample = '2x';
      const voiceGain = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(shaper);
      shaper.connect(voiceGain);
      voiceGain.connect(analyser);

      let noiseSrc: AudioBufferSourceNode | null = null;
      let noiseFilter: BiquadFilterNode | null = null;
      let noiseGain: GainNode | null = null;

      if (this.noiseBuffer) {
        noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = this.noiseBuffer;
        noiseSrc.loop = true;
        noiseFilter = ctx.createBiquadFilter();
        noiseFilter.type = 'bandpass';
        noiseFilter.frequency.value = 1150;
        noiseFilter.Q.value = 0.95;
        noiseGain = ctx.createGain();
        noiseGain.gain.value = 0;
        noiseSrc.connect(noiseFilter);
        noiseFilter.connect(noiseGain);
        noiseGain.connect(this.masterOut);
        noiseSrc.start();
      }

      runtime.sourceNode = source;
      runtime.highpassNode = highpass;
      runtime.lowpassNode = lowpass;
      runtime.shaperNode = shaper;
      runtime.voiceGainNode = voiceGain;
      runtime.analyserNode = analyser;
      runtime.noiseSrcNode = noiseSrc;
      runtime.noiseFilterNode = noiseFilter;
      runtime.noiseGainNode = noiseGain;

      this.applySignalToPeerNodes(runtime);
      this.syncPeerAudioRouting(runtime);
    } catch {
      runtime.forceDomAudioFallback = true;
      this.syncPeerAudioRouting(runtime);
    }
  }

  private computeSignalForPeer(peerId: string): RadioSignalQuality {
    const peerLoc = this.otherLocations[peerId];
    const dist =
      this.myPos && peerLoc
        ? distanceMeters(this.myPos.lat, this.myPos.lng, peerLoc.lat, peerLoc.lng)
        : null;
    if (!this.radioModeEnabled) {
      return {
        distanceM: dist,
        clarity: 1,
        gain: 1,
        lowpassHz: 18000,
        highpassHz: 40,
        noiseLevel: 0,
        tier: 'clear',
      };
    }
    return computeRadioSignalQuality(
      dist,
      this.radioClearRangeM,
      this.radioMaxRangeM
    );
  }

  private recomputeAllPeerSignals(): void {
    let changed = false;
    for (const peer of this.peers.values()) {
      const next = this.computeSignalForPeer(peer.playerId);
      const prev = peer.signal;
      if (
        prev.tier !== next.tier ||
        Math.abs((prev.distanceM ?? -1) - (next.distanceM ?? -1)) >= 4
      ) {
        changed = true;
      }
      peer.distanceM = next.distanceM;
      peer.signal = next;
      this.applySignalToPeerNodes(peer);
    }
    for (const sim of this.simPeers.values()) {
      const next = this.computeSignalForPeer(sim.playerId);
      const prev = sim.signal;
      if (
        prev.tier !== next.tier ||
        Math.abs((prev.distanceM ?? -1) - (next.distanceM ?? -1)) >= 4
      ) {
        changed = true;
      }
      sim.distanceM = next.distanceM;
      sim.signal = next;
    }
    if (changed) {
      this.emitSnapshot();
    }
  }

  private applySignalToPeerNodes(peer: InternalPeerRuntime): void {
    if (!this.audioCtx) return;
    const now = this.audioCtx.currentTime;
    const isRadio = this.radioModeEnabled;
    if (peer.highpassNode) {
      peer.highpassNode.frequency.setTargetAtTime(
        isRadio ? peer.signal.highpassHz : 40,
        now,
        0.06
      );
    }
    if (peer.lowpassNode) {
      peer.lowpassNode.frequency.setTargetAtTime(
        isRadio ? peer.signal.lowpassHz : 18000,
        now,
        0.06
      );
    }
    if (peer.shaperNode) {
      const distortAmt = isRadio
        ? Math.round((1 - peer.signal.clarity) * 28)
        : 0;
      peer.shaperNode.curve = createRadioDistortionCurve(distortAmt);
    }
    if (peer.voiceGainNode) {
      peer.voiceGainNode.gain.setTargetAtTime(
        isRadio ? peer.signal.gain : 1,
        now,
        0.06
      );
    }
    if (peer.audioEl && (peer.forceDomAudioFallback || !this.radioModeEnabled || this.audioCtx.state !== 'running')) {
      peer.audioEl.volume = isRadio
        ? Math.max(0.25, Math.min(1, peer.signal.gain))
        : 1;
    }
  }

  private disposePeer(peerId: string): void {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    this.peers.delete(peerId);

    try {
      peer.noiseSrcNode?.stop();
    } catch {
      // ignore
    }
    try {
      peer.sourceNode?.disconnect();
      peer.highpassNode?.disconnect();
      peer.lowpassNode?.disconnect();
      peer.shaperNode?.disconnect();
      peer.voiceGainNode?.disconnect();
      peer.noiseSrcNode?.disconnect();
      peer.noiseFilterNode?.disconnect();
      peer.noiseGainNode?.disconnect();
    } catch {
      // ignore
    }
    if (peer.audioEl) {
      peer.audioEl.srcObject = null;
      peer.audioEl.remove();
    }
    try {
      peer.pc.onconnectionstatechange = null;
      peer.pc.oniceconnectionstatechange = null;
      peer.pc.onicecandidate = null;
      peer.pc.ontrack = null;
      peer.pc.close();
    } catch {
      // ignore
    }
  }

  private emitSnapshot(): void {
    const realPeers: VoicePeerState[] = Array.from(this.peers.values()).map((p) => {
      const webrtcConnected = this.isPeerWebRtcConnected(p);
      const connected = webrtcConnected || p.relayActive;
      const transport: VoicePeerTransport = webrtcConnected
        ? 'webrtc'
        : p.relayActive
        ? 'relay'
        : 'connecting';

      return {
        playerId: p.playerId,
        name: p.name,
        channel: p.channel,
        muted: p.muted,
        speaking: this.computePeerSpeaking(p),
        signalSpeaking: p.signalSpeaking,
        connected,
        connectionState: p.relayActive && !webrtcConnected ? 'relay' : p.pc.connectionState,
        transport,
        distanceM: p.distanceM,
        signal: p.signal,
      };
    });

    const simPeersList: VoicePeerState[] = this.activeChannel
      ? Array.from(this.simPeers.values())
          .filter((p) => p.channel === this.activeChannel)
          .map((p) => ({
            playerId: p.playerId,
            name: `${p.name}`,
            channel: p.channel,
            muted: false,
            speaking: p.speaking,
            signalSpeaking: p.speaking,
            connected: true,
            connectionState: 'connected',
            transport: 'webrtc',
            distanceM: p.distanceM,
            signal: p.signal,
            isSimulated: true,
          }))
      : [];

    const allPeers = [...realPeers, ...simPeersList];
    const connectedCount = allPeers.filter((p) => p.connected).length;
    const connectingCount = allPeers.length - connectedCount;

    this.onSnapshot({
      joined: this.joined,
      connecting: this.connecting,
      channel: this.activeChannel,
      muted: this.muted,
      speakerMuted: this.speakerMuted,
      pttMode: this.pttMode,
      pttActive: this.pttActive,
      localSpeaking: this.localSpeaking,
      hasMic: this.hasMic,
      playbackBlocked: this.playbackBlocked,
      connectedCount,
      connectingCount,
      error: this.error,
      activeSpeech: this.activeSpeech,
      peers: allPeers,
    });
  }
}
