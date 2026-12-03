import { loadPreferences } from './preferences';

let sharedCtx: AudioContext | null = null;
let sharedOutBus: GainNode | null = null;
let lastClickTs = 0;

function getAudioScale(kind: 'music' | 'sfx'): number {
  const prefs = loadPreferences();
  if (kind === 'music') {
    return prefs.musicEnabled ? Math.max(0, Math.min(1, prefs.musicVolume / 100)) : 0;
  }
  return prefs.sfxEnabled ? Math.max(0, Math.min(1, prefs.sfxVolume / 100)) : 0;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new AudioCtx();
    sharedOutBus = null;
  }
  return sharedCtx;
}

/**
 * Bus maestro compartido con compresor/limitador para subir notablemente el volumen
 * general de sonidos y música en altavoces móviles sin distorsión ni clipping.
 */
function getRetroOutput(ctx: AudioContext): AudioNode {
  if (!sharedOutBus || sharedOutBus.context !== ctx) {
    const preGain = ctx.createGain();
    preGain.gain.value = 1.95;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.14;

    const postGain = ctx.createGain();
    postGain.gain.value = 1.15;

    preGain.connect(limiter);
    limiter.connect(postGain);
    postGain.connect(ctx.destination);
    sharedOutBus = preGain;
  }
  return sharedOutBus;
}

/**
 * Desbloquea Web Audio API durante gestos de usuario (necesario en iOS / Android).
 */
export function unlockRetroAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignorar si el navegador aún bloquea antes del gesto
  }
}

export interface RetroPlaybackHandle {
  stop: () => void;
  wasBlocked: boolean;
}

export type PixelClickVariant = 'tap' | 'confirm' | 'toggle';

/**
 * Sonido corto tipo "clic" pixelado 8-bit para interacciones de UI usando Web Audio API.
 */
export function playPixelUiClick(variant: PixelClickVariant = 'tap'): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const nowPerf = performance.now();
  if (nowPerf - lastClickTs < 28) return;
  lastClickTs = nowPerf;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const t0 = ctx.currentTime + 0.004;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.16 * scale, t0);
  master.connect(getRetroOutput(ctx));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';

  if (variant === 'confirm') {
    osc.frequency.setValueAtTime(659.25, t0);
    osc.frequency.setValueAtTime(987.77, t0 + 0.022);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.42, t0 + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.065);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.075);
  } else if (variant === 'toggle') {
    osc.frequency.setValueAtTime(783.99, t0);
    osc.frequency.setValueAtTime(1046.5, t0 + 0.016);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.36, t0 + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.045);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.055);
  } else {
    osc.frequency.setValueAtTime(880, t0);
    osc.frequency.setValueAtTime(620, t0 + 0.012);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.32, t0 + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.032);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.04);
  }
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function playSoftHat(
  ctx: AudioContext,
  dest: AudioNode,
  t0: number,
  volume: number,
  duration = 0.035
): void {
  const src = ctx.createBufferSource();
  src.buffer = createNoiseBuffer(ctx, duration);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(6200, t0);
  bp.Q.setValueAtTime(1.8, t0);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(volume, t0 + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

  src.connect(bp);
  bp.connect(g);
  g.connect(dest);
  src.start(t0);
  src.stop(t0 + duration + 0.01);
}

function playPunchyKick(
  ctx: AudioContext,
  dest: AudioNode,
  t0: number,
  volume = 0.36
): void {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(125, t0);
  osc.frequency.exponentialRampToValueAtTime(42, t0 + 0.11);

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(volume, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);

  osc.connect(g);
  g.connect(dest);
  osc.start(t0);
  osc.stop(t0 + 0.15);
}

/**
 * Sintonía de suspense estilo juicio escolar de Danganronpa al iniciar la partida.
 */
export function playMatchStartSuspenseTheme(): RetroPlaybackHandle {
  const scale = getAudioScale('music');
  const ctx = getAudioContext();
  if (!ctx || scale <= 0) {
    return { stop: () => {}, wasBlocked: !ctx };
  }

  let stopped = false;
  const nodes: AudioNode[] = [];

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const wasBlocked = ctx.state === 'suspended';

  const master = ctx.createGain();
  master.gain.value = 0.32 * scale;
  master.connect(getRetroOutput(ctx));
  nodes.push(master);

  const now = ctx.currentTime + 0.03;

  const scheduleFilteredTone = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    cutoffHz = 1800
  ) => {
    if (stopped) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    const t0 = now + startOffset;
    const t1 = t0 + duration;
    osc.frequency.setValueAtTime(freq, t0);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);

    osc.start(t0);
    osc.stop(t1 + 0.02);
    nodes.push(osc, filter, gain);
  };

  // Motivo limpio en Do menor (C-Eb-G-Bb-C)
  const bassNotes: Array<[number, number]> = [
    [130.81, 0.0],
    [130.81, 0.24],
    [155.56, 0.48],
    [196.0, 0.72],
    [174.61, 0.96],
    [155.56, 1.2],
    [196.0, 1.44],
  ];
  bassNotes.forEach(([f, t]) => {
    scheduleFilteredTone(f, t, 0.22, 'triangle', 0.45, 700);
  });

  const leadNotes: Array<[number, number, number]> = [
    [523.25, 0.0, 0.16],
    [622.25, 0.16, 0.16],
    [783.99, 0.32, 0.16],
    [622.25, 0.48, 0.16],
    [932.33, 0.64, 0.18],
    [783.99, 0.84, 0.18],
    [622.25, 1.04, 0.16],
    [783.99, 1.2, 0.16],
    [932.33, 1.38, 0.16],
    [1046.5, 1.56, 0.45],
  ];
  leadNotes.forEach(([f, t, d]) => {
    scheduleFilteredTone(f, t, d, 'triangle', 0.32, 2400);
    scheduleFilteredTone(f / 2, t, d, 'sine', 0.22, 1200);
  });

  [0, 0.48, 0.96, 1.44, 1.56].forEach((t) => {
    playPunchyKick(ctx, master, now + t, 0.35);
  });

  const stop = () => {
    if (stopped) return;
    stopped = true;
    try {
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
    } catch {
      // Ignorar
    }
    nodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // Ignorar
      }
    });
  };

  return { stop, wasBlocked };
}

/**
 * Tic mecánico limpio de ruleta al cruzar cada jugador (sin zumbido agresivo).
 */
export function playRouletteTick(stepIndex = 0): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const t0 = ctx.currentTime + 0.002;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.2 * scale, t0);
  master.connect(getRetroOutput(ctx));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  const startFreq = stepIndex % 2 === 0 ? 1120 : 980;
  osc.frequency.setValueAtTime(startFreq, t0);
  osc.frequency.exponentialRampToValueAtTime(340, t0 + 0.022);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(0.42, t0 + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.026);

  osc.connect(gain);
  gain.connect(master);
  osc.start(t0);
  osc.stop(t0 + 0.032);
}

/**
 * Acorde limpio de revelación cuando la ruleta fija un buscador.
 */
export function playRouletteLock(isFinal = false): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.008;
  const master = ctx.createGain();
  master.gain.value = 0.36 * scale;
  master.connect(getRetroOutput(ctx));

  playPunchyKick(ctx, master, now, 0.45);

  const chord = isFinal
    ? [523.25, 659.25, 783.99, 1046.5]
    : [523.25, 622.25, 783.99];

  chord.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    const t0 = now + idx * 0.04;
    const t1 = t0 + 0.36;
    osc.frequency.setValueAtTime(freq, t0);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, t0);
    filter.frequency.exponentialRampToValueAtTime(900, t1);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.32, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Música de ruleta rítmica y limpia con scheduler de precisión (138 BPM).
 */
export function startRouletteMusicLoop(): RetroPlaybackHandle {
  const ctx = getAudioContext();
  if (!ctx) {
    return { stop: () => {}, wasBlocked: true };
  }

  let stopped = false;
  let timerId = 0;

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -12;
  compressor.knee.value = 12;
  compressor.ratio.value = 5;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.12;
  compressor.connect(getRetroOutput(ctx));

  const master = ctx.createGain();
  master.gain.value = 0.5 * getAudioScale('music');
  master.connect(compressor);

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const wasBlocked = ctx.state === 'suspended';

  const stepSec = 60 / 138 / 4; // semicorchea ~0.1087s
  let stepIndex = 0;
  let nextStepTime = ctx.currentTime + 0.04;

  // Progresión en La menor elegante con subida de tensión progresiva por compás
  const bassSeq = [
    110.0, 110.0, 220.0, 110.0, 110.0, 110.0, 196.0, 220.0,
    87.31, 87.31, 174.61, 87.31, 82.41, 82.41, 164.81, 196.0,
  ];
  const arpSeq = [
    440.0, 523.25, 659.25, 523.25, 440.0, 523.25, 659.25, 880.0,
    349.23, 440.0, 523.25, 440.0, 329.63, 440.0, 493.88, 659.25,
  ];

  const scheduleStep = (time: number, idx: number) => {
    const s = idx % 16;
    const barIdx = Math.floor(idx / 16);
    // Sube suavemente por semitonos cada 2 compases (máx +3 semitonos) para incrementar la tensión
    const tensionSteps = Math.min(3, Math.floor(barIdx / 2));
    const pitchMult = Math.pow(2, tensionSteps / 12);

    // Bombo en pulsos 0, 4, 8, 12 (y doble golpe en compases avanzados)
    if (s % 4 === 0 || (barIdx >= 2 && s % 8 === 6)) {
      playPunchyKick(ctx, master, time, 0.38);
    }
    // Charles que se acelera en tensión avanzada
    if (s % 2 === 1 || barIdx >= 2) {
      playSoftHat(ctx, master, time, s % 2 === 1 ? 0.095 : 0.055, 0.028);
    }

    // Bajo sintético cálido con filtro paso-bajo
    const bassFreq = bassSeq[s] * pitchMult;
    const bassOsc = ctx.createOscillator();
    const bassFilter = ctx.createBiquadFilter();
    const bassGain = ctx.createGain();
    bassOsc.type = 'sawtooth';
    bassOsc.frequency.setValueAtTime(bassFreq, time);
    bassFilter.type = 'lowpass';
    bassFilter.frequency.setValueAtTime(640 + tensionSteps * 100, time);
    bassFilter.frequency.exponentialRampToValueAtTime(260, time + stepSec * 0.9);
    bassGain.gain.setValueAtTime(0.0001, time);
    bassGain.gain.linearRampToValueAtTime(0.3, time + 0.008);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, time + stepSec * 0.95);
    bassOsc.connect(bassFilter);
    bassFilter.connect(bassGain);
    bassGain.connect(master);
    bassOsc.start(time);
    bassOsc.stop(time + stepSec + 0.01);

    // Arpegio cristalino
    const arpFreq = arpSeq[s] * pitchMult;
    const arpOsc = ctx.createOscillator();
    const arpGain = ctx.createGain();
    arpOsc.type = 'triangle';
    arpOsc.frequency.setValueAtTime(arpFreq, time);
    arpGain.gain.setValueAtTime(0.0001, time);
    arpGain.gain.linearRampToValueAtTime(0.24, time + 0.006);
    arpGain.gain.exponentialRampToValueAtTime(0.0001, time + stepSec * 0.9);
    arpOsc.connect(arpGain);
    arpGain.connect(master);
    arpOsc.start(time);
    arpOsc.stop(time + stepSec + 0.01);
  };

  const pump = () => {
    if (stopped) return;
    master.gain.setValueAtTime(0.5 * getAudioScale('music'), ctx.currentTime);
    while (nextStepTime < ctx.currentTime + 0.14) {
      scheduleStep(nextStepTime, stepIndex);
      nextStepTime += stepSec;
      stepIndex++;
    }
    timerId = window.setTimeout(pump, 30);
  };

  pump();

  return {
    wasBlocked,
    stop: () => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timerId);
      try {
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
        master.disconnect();
        compressor.disconnect();
      } catch {
        // Ignorar
      }
    },
  };
}

/**
 * Música de tensión cinematográfica con alto volumen y presencia en altavoces móviles (Fa# menor).
 */
export function startSeekerTensionMusic(): RetroPlaybackHandle {
  const ctx = getAudioContext();
  if (!ctx) {
    return { stop: () => {}, wasBlocked: true };
  }

  let stopped = false;
  let timerId = 0;

  // Limitador dinámico para ganar volumen y pegada sin distorsionar altavoces de móvil
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -10;
  compressor.knee.value = 10;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.12;
  compressor.connect(getRetroOutput(ctx));

  const master = ctx.createGain();
  master.gain.value = 0.78 * getAudioScale('music');
  master.connect(compressor);

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const wasBlocked = ctx.state === 'suspended';

  // Pulso cinematográfico a 116 BPM en Fa# menor (F#m - D - E - C#m)
  const stepSec = 60 / 116 / 4; // ~0.1293s
  let stepIndex = 0;
  let nextStepTime = ctx.currentTime + 0.04;

  // 32 pasos (2 compases completos) para que suene profundo y envolvente, nunca repetitivo ni estridente
  const bassRootByBar = [92.5, 92.5, 73.42, 82.41]; // F#2, F#2, D2, E2
  const padNotes: Array<number | null> = [
    369.99, null, 554.37, null, 440.0, null, 554.37, null,
    369.99, null, 554.37, null, 493.88, null, 440.0, null,
    293.66, null, 440.0, null, 369.99, null, 440.0, null,
    329.63, null, 493.88, null, 440.0, null, 369.99, null,
  ];

  const scheduleStep = (time: number, idx: number) => {
    const step32 = idx % 32;
    const barIdx = Math.floor(step32 / 8);
    const bassFreq = bassRootByBar[barIdx];

    // Doble latido grave con pegada al inicio de cada pulso de 8 semicorcheas
    if (step32 % 8 === 0) {
      playPunchyKick(ctx, master, time, 0.58);
    } else if (step32 % 8 === 3) {
      playPunchyKick(ctx, master, time, 0.36);
    }

    // Reloj de tensión marcado cada negra
    if (step32 % 4 === 2) {
      playSoftHat(ctx, master, time, 0.15, 0.03);
    }

    // Sub-bajo + armónico medio en octava para proyectar claramente en móvil
    if (step32 % 2 === 0) {
      const sub = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(bassFreq, time);

      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(480, time);

      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(0.38, time + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, time + stepSec * 1.9);

      sub.connect(lp);
      lp.connect(g);
      g.connect(master);
      sub.start(time);
      sub.stop(time + stepSec * 2 + 0.01);

      // Capa armónica cálida audible incluso en altavoces pequeños de teléfono
      const midBass = ctx.createOscillator();
      const midLp = ctx.createBiquadFilter();
      const midG = ctx.createGain();
      midBass.type = 'sawtooth';
      midBass.frequency.setValueAtTime(bassFreq * 2, time);

      midLp.type = 'lowpass';
      midLp.frequency.setValueAtTime(860, time);

      midG.gain.setValueAtTime(0.0001, time);
      midG.gain.linearRampToValueAtTime(0.24, time + 0.01);
      midG.gain.exponentialRampToValueAtTime(0.0001, time + stepSec * 1.65);

      midBass.connect(midLp);
      midLp.connect(midG);
      midG.connect(master);
      midBass.start(time);
      midBass.stop(time + stepSec * 1.75);
    }

    // Pluck atmosférico de misterio con cuerpo medio-agudo
    const pluckFreq = padNotes[step32];
    if (pluckFreq !== null) {
      const pOsc = ctx.createOscillator();
      const pFilter = ctx.createBiquadFilter();
      const pGain = ctx.createGain();
      pOsc.type = 'triangle';
      pOsc.frequency.setValueAtTime(pluckFreq, time);

      pFilter.type = 'lowpass';
      pFilter.frequency.setValueAtTime(2200, time);

      pGain.gain.setValueAtTime(0.0001, time);
      pGain.gain.linearRampToValueAtTime(0.34, time + 0.01);
      pGain.gain.exponentialRampToValueAtTime(0.0001, time + stepSec * 2.4);

      pOsc.connect(pFilter);
      pFilter.connect(pGain);
      pGain.connect(master);
      pOsc.start(time);
      pOsc.stop(time + stepSec * 2.5);

      // Octava superior suave para presencia en el pulso
      const hiOsc = ctx.createOscillator();
      const hiGain = ctx.createGain();
      hiOsc.type = 'sine';
      hiOsc.frequency.setValueAtTime(pluckFreq * 2, time);
      hiGain.gain.setValueAtTime(0.0001, time);
      hiGain.gain.linearRampToValueAtTime(0.14, time + 0.008);
      hiGain.gain.exponentialRampToValueAtTime(0.0001, time + stepSec * 1.4);
      hiOsc.connect(hiGain);
      hiGain.connect(master);
      hiOsc.start(time);
      hiOsc.stop(time + stepSec * 1.5);
    }
  };

  const pump = () => {
    if (stopped) return;
    master.gain.setValueAtTime(0.78 * getAudioScale('music'), ctx.currentTime);
    while (nextStepTime < ctx.currentTime + 0.14) {
      scheduleStep(nextStepTime, stepIndex);
      nextStepTime += stepSec;
      stepIndex++;
    }
    timerId = window.setTimeout(pump, 30);
  };

  pump();

  return {
    wasBlocked,
    stop: () => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timerId);
      try {
        master.gain.setValueAtTime(0.0001, ctx.currentTime);
        master.disconnect();
        compressor.disconnect();
      } catch {
        // Ignorar
      }
    },
  };
}

/**
 * Pulso claro de reloj por cada segundo de espera inicial (para buscadores y fugitivos).
 */
export function playSeekerCountdownBeep(remainingSec: number): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const t0 = ctx.currentTime + 0.003;
  const master = ctx.createGain();
  master.gain.setValueAtTime((remainingSec <= 5 ? 0.48 : 0.3) * scale, t0);
  master.connect(getRetroOutput(ctx));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(remainingSec <= 5 ? 987.77 : 659.25, t0);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(0.38, t0 + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.095);

  osc.connect(gain);
  gain.connect(master);
  osc.start(t0);
  osc.stop(t0 + 0.11);
}

/**
 * Tics de cuenta atrás para los últimos 30 segundos antes de acabar la partida.
 */
export function playEndgameCountdownTick(remainingSec: number): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const t0 = ctx.currentTime + 0.003;
  const isFinalFive = remainingSec <= 5;
  const isFinalTen = remainingSec <= 10;

  const master = ctx.createGain();
  master.gain.setValueAtTime(
    (isFinalFive ? 0.52 : isFinalTen ? 0.38 : 0.28) * scale,
    t0
  );
  master.connect(getRetroOutput(ctx));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = isFinalFive ? 'square' : 'triangle';

  const baseFreq = isFinalFive
    ? 1174.66
    : isFinalTen
    ? 932.33
    : remainingSec % 2 === 0
    ? 783.99
    : 659.25;

  osc.frequency.setValueAtTime(baseFreq, t0);
  if (isFinalFive) {
    osc.frequency.setValueAtTime(1318.51, t0 + 0.045);
  }

  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(isFinalFive ? 2600 : 1900, t0);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(0.38, t0 + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (isFinalFive ? 0.12 : 0.08));

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(master);
  osc.start(t0);
  osc.stop(t0 + (isFinalFive ? 0.135 : 0.09));
}

/**
 * Alerta limpia de inicio de cacería cuando los buscadores salen.
 */
export function playHuntStartSting(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.52 * scale;
  master.connect(getRetroOutput(ctx));

  playPunchyKick(ctx, master, now, 0.55);

  [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const t0 = now + idx * 0.05;
    const t1 = t0 + 0.34;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.38, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Señal sonora para todos los jugadores justo al comenzar la partida.
 */
export function playMatchStartSignal(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.38 * scale;
  master.connect(getRetroOutput(ctx));

  playPunchyKick(ctx, master, now, 0.5);

  const notes: Array<[number, number, number]> = [
    [392.0, 0.0, 0.14],   // G4
    [523.25, 0.11, 0.14], // C5
    [659.25, 0.22, 0.14], // E5
    [783.99, 0.33, 0.36], // G5
  ];

  notes.forEach(([freq, offset, dur]) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const t0 = now + offset;
    const t1 = t0 + dur;

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.34, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Aviso sonoro global para toda la sala cuando un jugador es eliminado.
 */
export function playGlobalEliminationAlert(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.38 * scale;
  master.connect(getRetroOutput(ctx));

  playPunchyKick(ctx, master, now, 0.42);

  // Campana de anuncio dramática (Do6 -> Sol5 -> Lab5 -> Do5)
  const chime: Array<[number, number, number]> = [
    [1046.5, 0.0, 0.16],  // C6
    [783.99, 0.13, 0.16], // G5
    [830.61, 0.26, 0.18], // Ab5
    [523.25, 0.42, 0.42], // C5
  ];

  chime.forEach(([freq, offset, dur]) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + offset;
    const t1 = t0 + dur;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.36, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Sintonía 8-bit estilo Danganronpa de ELIMINACIÓN (alerta -> escaneo de objetivo -> transformación a calavera -> cadencia arcade).
 */
export function playElimination8BitTheme(): RetroPlaybackHandle {
  const scale = getAudioScale('music');
  const ctx = getAudioContext();
  if (!ctx || scale <= 0) {
    return { stop: () => {}, wasBlocked: !ctx };
  }

  let stopped = false;
  const nodes: AudioNode[] = [];
  const timers: number[] = [];

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const wasBlocked = ctx.state === 'suspended';

  const master = ctx.createGain();
  master.gain.value = 0.38 * scale;
  master.connect(getRetroOutput(ctx));
  nodes.push(master);

  const now = ctx.currentTime + 0.04;

  const scheduleTone = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq?: number
  ) => {
    if (stopped) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    const t0 = now + startOffset;
    const t1 = t0 + duration;

    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), t1);
    }

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.setValueAtTime(volume * 0.88, Math.max(t0 + 0.015, t1 - 0.03));
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(gain);
    gain.connect(master);

    osc.start(t0);
    osc.stop(t1 + 0.02);

    nodes.push(osc, gain);
  };

  const scheduleNoise = (
    startOffset: number,
    duration: number,
    volume: number,
    highpassHz = 900
  ) => {
    if (stopped) return;
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpassHz;

    const gain = ctx.createGain();
    const t0 = now + startOffset;
    const t1 = t0 + duration;

    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);

    src.start(t0);
    src.stop(t1 + 0.01);

    nodes.push(src, filter, gain);
  };

  // FASE 1 (0.00s - 0.48s): Alarma inicial
  const introNotes = [880, 622.25, 830.61, 587.33, 783.99, 523.25];
  introNotes.forEach((f, idx) => {
    scheduleTone(f, idx * 0.075, 0.068, 'square', 0.3);
  });
  scheduleNoise(0.0, 0.12, 0.18, 1600);

  // FASE 2 (0.50s - 1.72s): Arpegio de escaneo y bloqueo de objetivo
  const tensionLead: Array<[number, number, number]> = [
    [523.25, 0.52, 0.14],
    [622.25, 0.67, 0.14],
    [587.33, 0.82, 0.14],
    [554.37, 0.97, 0.14],
    [523.25, 1.12, 0.14],
    [493.88, 1.27, 0.14],
    [466.16, 1.42, 0.14],
    [622.25, 1.57, 0.15],
  ];

  tensionLead.forEach(([freq, t, d]) => {
    scheduleTone(freq, t, d, 'square', 0.28);
    scheduleTone(freq / 2, t, d * 0.85, 'triangle', 0.36);
  });

  [0.52, 0.82, 1.12, 1.42].forEach((t) => {
    scheduleNoise(t + 0.14, 0.055, 0.14, 2000);
  });

  // FASE 3 (1.76s - 2.30s): Sello digital de ELIMINADO + transformación a calavera negra
  scheduleTone(987.77, 1.76, 0.12, 'square', 0.32, 1318.5);
  scheduleTone(523.25, 1.88, 0.38, 'triangle', 0.34, 130.81);
  scheduleNoise(1.76, 0.24, 0.28, 900);

  // FASE 4 (2.36s - 3.65s): Cadencia clásica 8-bit de "ELIMINADO" en Do menor
  const defeatCadence: Array<[number, number, number]> = [
    [392.0, 2.36, 0.2],
    [369.99, 2.58, 0.2],
    [349.23, 2.8, 0.2],
    [311.13, 3.02, 0.24],
    [261.63, 3.28, 0.65],
  ];

  defeatCadence.forEach(([freq, t, d], idx) => {
    scheduleTone(
      freq,
      t,
      d,
      'square',
      idx === defeatCadence.length - 1 ? 0.28 : 0.24,
      idx === defeatCadence.length - 1 ? freq * 0.96 : undefined
    );
    scheduleTone(freq / 2, t, d, 'triangle', 0.38);
  });

  const stop = () => {
    if (stopped) return;
    stopped = true;
    timers.forEach((id) => window.clearTimeout(id));
    try {
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
    } catch {
      // Ignorar si ya cerró
    }
    nodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // Ignorar
      }
    });
  };

  return { stop, wasBlocked };
}

/**
 * Sintonía 8-bit estilo Danganronpa de INFECCIÓN (misma familia arcade que eliminación,
 * en Fa# menor / Frigio con barrido mutante y cadencia ascendente de cambio de bando a Cazador).
 */
export function playInfection8BitTheme(): RetroPlaybackHandle {
  const scale = getAudioScale('music');
  const ctx = getAudioContext();
  if (!ctx || scale <= 0) {
    return { stop: () => {}, wasBlocked: !ctx };
  }

  let stopped = false;
  const nodes: AudioNode[] = [];

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const wasBlocked = ctx.state === 'suspended';

  const master = ctx.createGain();
  master.gain.value = 0.38 * scale;
  master.connect(getRetroOutput(ctx));
  nodes.push(master);

  const now = ctx.currentTime + 0.04;

  const scheduleTone = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq?: number
  ) => {
    if (stopped) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    const t0 = now + startOffset;
    const t1 = t0 + duration;

    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), t1);
    }

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.setValueAtTime(volume * 0.85, Math.max(t0 + 0.014, t1 - 0.025));
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(gain);
    gain.connect(master);

    osc.start(t0);
    osc.stop(t1 + 0.02);

    nodes.push(osc, gain);
  };

  const scheduleNoise = (
    startOffset: number,
    duration: number,
    volume: number,
    highpassHz = 1100
  ) => {
    if (stopped) return;
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, duration);

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpassHz;

    const gain = ctx.createGain();
    const t0 = now + startOffset;
    const t1 = t0 + duration;

    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);

    src.start(t0);
    src.stop(t1 + 0.01);

    nodes.push(src, filter, gain);
  };

  // FASE 1 (0.00s - 0.50s): Alarma biohazard ascendente con intervalos tensos en Fa# menor
  const bioAlarm: Array<[number, number, number | undefined]> = [
    [554.37, 0.0, undefined],
    [739.99, 0.075, undefined],
    [587.33, 0.15, undefined],
    [830.61, 0.225, undefined],
    [622.25, 0.3, undefined],
    [932.33, 0.375, 987.77],
  ];
  bioAlarm.forEach(([f, t, ef]) => {
    scheduleTone(f, t, 0.068, 'sawtooth', 0.24, ef);
    scheduleTone(f / 2, t, 0.068, 'triangle', 0.28);
  });
  scheduleNoise(0.0, 0.11, 0.16, 1800);

  // FASE 2 (0.50s - 1.74s): Arpegio cromático de contagio y mutación
  const mutationScan: Array<[number, number, number, number?]> = [
    [369.99, 0.5, 0.14],
    [440.0, 0.65, 0.14],
    [415.3, 0.8, 0.14],
    [493.88, 0.95, 0.14],
    [554.37, 1.1, 0.14],
    [587.33, 1.25, 0.14],
    [659.25, 1.4, 0.14, 698.46],
    [739.99, 1.56, 0.16, 880.0],
  ];

  mutationScan.forEach(([freq, t, d, endF]) => {
    scheduleTone(freq, t, d, 'square', 0.25, endF);
    scheduleTone(freq / 2, t, d * 0.9, 'triangle', 0.34);
  });

  [0.5, 0.8, 1.1, 1.4].forEach((t) => {
    scheduleNoise(t + 0.13, 0.05, 0.14, 2200);
  });

  // FASE 3 (1.78s - 2.28s): Impacto de mutación y cambio de bando
  scheduleTone(440.0, 1.78, 0.16, 'sawtooth', 0.3, 1479.98);
  scheduleTone(369.99, 1.88, 0.36, 'triangle', 0.38, 92.5);
  scheduleNoise(1.78, 0.25, 0.28, 850);

  // FASE 4 (2.34s - 3.85s): Cadencia 8-bit de "NUEVO CAZADOR" (ascendente en Fa# menor / quinta justa)
  const hunterAwakening: Array<[number, number, number, number?]> = [
    [293.66, 2.34, 0.18],
    [329.63, 2.54, 0.18],
    [369.99, 2.74, 0.2],
    [440.0, 2.96, 0.22],
    [554.37, 3.2, 0.2],
    [739.99, 3.42, 0.52, 739.99 * 1.02],
  ];

  hunterAwakening.forEach(([freq, t, d, ef], idx) => {
    const isFinal = idx === hunterAwakening.length - 1;
    scheduleTone(freq, t, d, 'square', isFinal ? 0.28 : 0.24, ef);
    scheduleTone(freq / 2, t, d, 'triangle', 0.38);
    if (isFinal) {
      scheduleTone(freq * 1.498, t + 0.02, d * 0.9, 'sawtooth', 0.15);
    }
  });
  scheduleNoise(3.42, 0.1, 0.15, 1900);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    try {
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
    } catch {
      // Ignorar si ya cerró
    }
    nodes.forEach((n) => {
      try {
        n.disconnect();
      } catch {
        // Ignorar
      }
    });
  };

  return { stop, wasBlocked };
}

/**
 * Señal luminosa sonora cuando la Baliza de Extracción se desbloquea para los fugitivos.
 */
export function playBeaconUnlockAlert(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.46 * scale;
  master.connect(getRetroOutput(ctx));

  [587.33, 783.99, 987.77, 1174.66].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + idx * 0.065;
    const t1 = t0 + 0.28;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.36, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Alerta corta de infracción si alguien desactiva la ubicación GPS en partida.
 */
export function playLocationTamperAlarm(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.48 * scale;
  master.connect(getRetroOutput(ctx));

  [880, 622.25, 880].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + idx * 0.11;
    const t1 = t0 + 0.09;
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.28, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Fanfarria final automática al declararse equipo ganador.
 */
export function playVictoryFanfare(didIWin: boolean): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.02;
  const master = ctx.createGain();
  master.gain.value = 0.48 * scale;
  master.connect(getRetroOutput(ctx));

  playPunchyKick(ctx, master, now, 0.5);
  playPunchyKick(ctx, master, now + 0.28, 0.44);

  const notes: Array<[number, number, number]> = didIWin
    ? [
        [523.25, 0.0, 0.14],
        [659.25, 0.12, 0.14],
        [783.99, 0.24, 0.14],
        [1046.5, 0.36, 0.52],
      ]
    : [
        [392.0, 0.0, 0.18],
        [349.23, 0.18, 0.18],
        [311.13, 0.36, 0.2],
        [261.63, 0.56, 0.52],
      ];

  notes.forEach(([freq, offset, dur]) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + offset;
    const t1 = t0 + dur;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.38, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Sonido estilizado estilo Danganronpa al expulsar a un jugador de la sala.
 */
export function playPlayerKickedSting(isVictim = false): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = (isVictim ? 0.54 : 0.4) * scale;
  master.connect(getRetroOutput(ctx));

  const tone = (
    freq: number,
    offset: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    endFreq?: number
  ) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const t0 = now + offset;
    const t1 = t0 + dur;

    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t1);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2800, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  };

  if (isVictim) {
    // Golpe dramático de expulsión estilo juicio (alarma + bajada + doble mazo)
    playPunchyKick(ctx, master, now, 0.65);
    playSoftHat(ctx, master, now, 0.24, 0.09);
    tone(1046.5, 0.0, 0.11, 'square', 0.32, 622.25);
    tone(880.0, 0.11, 0.11, 'square', 0.32, 523.25);
    tone(783.99, 0.22, 0.22, 'sawtooth', 0.28, 261.63);

    playPunchyKick(ctx, master, now + 0.46, 0.72);
    playPunchyKick(ctx, master, now + 0.64, 0.76);
    tone(311.13, 0.46, 0.16, 'square', 0.34);
    tone(261.63, 0.64, 0.48, 'sawtooth', 0.36, 130.81);
    tone(130.81, 0.64, 0.5, 'triangle', 0.45);
  } else {
    // Confirmación rápida para el anfitrión al expulsar
    playPunchyKick(ctx, master, now, 0.5);
    playSoftHat(ctx, master, now + 0.06, 0.14, 0.05);
    tone(659.25, 0.0, 0.08, 'triangle', 0.34);
    tone(440.0, 0.08, 0.16, 'triangle', 0.36, 220.0);
  }
}

/**
 * Música animada y pegadiza estilo Danganronpa para la pantalla de VICTORIA o DERROTA.
 * Usa un secuenciador de pasos real con compresor dinámico, batería, bajo de octavas,
 * acordes staccato y melodía sintetizada protagonista en bucle.
 */
export function playMatchResultTheme(didIWin: boolean): RetroPlaybackHandle {
  const ctx = getAudioContext();
  if (!ctx) {
    return { stop: () => {}, wasBlocked: true };
  }

  let stopped = false;
  let timerId = 0;

  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const wasBlocked = ctx.state === 'suspended';

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -11;
  compressor.knee.value = 10;
  compressor.ratio.value = 5.5;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.12;
  compressor.connect(getRetroOutput(ctx));

  const master = ctx.createGain();
  master.gain.value = (didIWin ? 0.58 : 0.55) * getAudioScale('music');
  master.connect(compressor);

  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timerId);
    try {
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.disconnect();
      compressor.disconnect();
    } catch {
      // Ignorar
    }
  };

  const playSnareClap = (time: number, vol = 0.24) => {
    // Cuerpo tonal
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(195, time);
    osc.frequency.exponentialRampToValueAtTime(95, time + 0.085);
    og.gain.setValueAtTime(0.0001, time);
    og.gain.linearRampToValueAtTime(vol * 0.85, time + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0001, time + 0.1);
    osc.connect(og);
    og.connect(master);
    osc.start(time);
    osc.stop(time + 0.11);

    // Ruido crujiente
    const src = ctx.createBufferSource();
    src.buffer = createNoiseBuffer(ctx, 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400, time);
    bp.Q.setValueAtTime(0.9, time);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, time);
    ng.gain.linearRampToValueAtTime(vol, time + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(master);
    src.start(time);
    src.stop(time + 0.12);
  };

  const playSynthTone = (
    freq: number,
    time: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    cutoff = 3600,
    detuneCents = 0
  ) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    if (detuneCents !== 0) osc.detune.setValueAtTime(detuneCents, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, time);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, cutoff * 0.45), time + dur);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.008);
    gain.gain.setValueAtTime(vol * 0.82, Math.max(time + 0.01, time + dur * 0.72));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(time);
    osc.stop(time + dur + 0.015);
  };

  if (didIWin) {
    // Sintonía GPS-Tracker Synthwave de VICTORIA (168 BPM): radar lock, arpegios cibernéticos y bajo pulsante
    const stepSec = 60 / 168 / 4; // ~0.0893s

    const bassFreqs: number[] = [
      130.81, 130.81, 196.0, 130.81, 110.0, 110.0, 164.81, 110.0,
      123.47, 123.47, 185.0, 123.47, 146.83, 146.83, 220.0, 146.83,
      130.81, 130.81, 196.0, 130.81, 98.0, 98.0, 146.83, 98.0,
      110.0, 110.0, 164.81, 110.0, 130.81, 164.81, 196.0, 220.0,
    ];

    const leadPattern: Array<[number, number] | null> = new Array(32).fill(null);
    leadPattern[0] = [523.25, 1.8];  // C5
    leadPattern[2] = [659.25, 1.6];  // E5
    leadPattern[4] = [783.99, 2.2];  // G5
    leadPattern[7] = [880.0, 1.6];   // A5
    leadPattern[9] = [987.77, 1.8];  // B5
    leadPattern[11] = [1046.5, 2.2]; // C6
    leadPattern[14] = [1174.66, 1.8];// D6

    leadPattern[16] = [1046.5, 2.0]; // C6
    leadPattern[19] = [880.0, 1.8];   // A5
    leadPattern[21] = [783.99, 1.8];  // G5
    leadPattern[23] = [659.25, 1.8];  // E5
    leadPattern[25] = [783.99, 2.0];  // G5
    leadPattern[28] = [880.0, 1.8];   // A5
    leadPattern[30] = [1046.5, 3.0]; // C6

    const chords: Record<number, number[]> = {
      0: [261.63, 329.63, 392.0],  // C
      8: [220.0, 261.63, 329.63],  // Am
      16: [246.94, 293.66, 369.99],// Bm
      24: [220.0, 261.63, 392.0],  // Am/G
    };

    let stepIndex = 0;
    let nextTime = ctx.currentTime + 0.03;
    let finishScheduled = false;
    const maxLoops = 2;
    const maxSteps = 32 * maxLoops;

    const scheduleStep = (time: number, idx: number) => {
      const s = idx % 32;
      if (s % 4 === 0) {
        playPunchyKick(ctx, master, time, 0.55);
      }
      if (s % 8 === 4) {
        playSnareClap(time, 0.3);
      }
      playSoftHat(ctx, master, time, s % 2 === 0 ? 0.1 : 0.05, 0.03);

      playSynthTone(bassFreqs[s], time, stepSec * 0.9, 'sawtooth', 0.28, 1100);

      const ch = chords[s];
      if (ch) {
        ch.forEach((f) => {
          playSynthTone(f, time, stepSec * 2.2, 'triangle', 0.13, 2600);
        });
      }

      const hit = leadPattern[s];
      if (hit) {
        const [f, len] = hit;
        const dur = stepSec * len;
        playSynthTone(f, time, dur, 'square', 0.18, 4200, -4);
        playSynthTone(f, time, dur, 'triangle', 0.26, 3600, 4);
      }
    };

    const pump = () => {
      if (stopped || finishScheduled) return;
      const targetVol = 0.6 * getAudioScale('music');
      master.gain.setValueAtTime(Math.max(0.0001, targetVol), ctx.currentTime);
      while (stepIndex < maxSteps && nextTime < ctx.currentTime + 0.14) {
        scheduleStep(nextTime, stepIndex);
        nextTime += stepSec;
        stepIndex++;
      }
      if (stepIndex >= maxSteps) {
        finishScheduled = true;
        const fadeStart = Math.max(ctx.currentTime + 0.04, nextTime + 0.08);
        const fadeEnd = fadeStart + 0.55;
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(Math.max(0.0001, targetVol), fadeStart);
        master.gain.exponentialRampToValueAtTime(0.0001, fadeEnd);
        timerId = window.setTimeout(
          stop,
          Math.max(80, Math.ceil((fadeEnd - ctx.currentTime) * 1000) + 80)
        );
        return;
      }
      timerId = window.setTimeout(pump, 28);
    };
    pump();
  } else {
    // Sintonía cinemática Darksynth Thriller de DERROTA en Re menor a 126 BPM
    const stepSec = 60 / 126 / 4; // ~0.1190s

    // Sub-bass sweep inicial de emboscada / fallo crítico
    try {
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(145, ctx.currentTime);
      subOsc.frequency.exponentialRampToValueAtTime(32, ctx.currentTime + 0.85);
      subGain.gain.setValueAtTime(0.42 * getAudioScale('music'), ctx.currentTime);
      subGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
      subOsc.connect(subGain);
      subGain.connect(master);
      subOsc.start(ctx.currentTime);
      subOsc.stop(ctx.currentTime + 0.95);
    } catch {
      // Ignorar si el contexto aún no arrancó
    }

    // Línea de bajo rodante oscura (D1 -> D2 -> F1 -> Bb1 -> G1 -> A1)
    const bassPattern: Array<number | null> = [
      73.42, 146.83, 73.42, 146.83, 87.31, 146.83, 73.42, 110.0,
      58.27, 116.54, 58.27, 116.54, 65.41, 116.54, 58.27, 87.31,
      49.0, 98.0, 49.0, 98.0, 55.0, 98.0, 49.0, 73.42,
      55.0, 110.0, 69.3, 110.0, 82.41, 110.0, 116.54, 110.0,
    ];

    // Melodía principal cinematográfica, sombría y épica estilo Blade Runner / Darksynth
    const leadPattern: Array<[number, number] | null> = new Array(32).fill(null);
    leadPattern[0] = [587.33, 2.4];  // D5 (llamada lejana)
    leadPattern[3] = [698.46, 1.8];  // F5
    leadPattern[5] = [659.25, 1.8];  // E5
    leadPattern[7] = [587.33, 2.2];  // D5
    leadPattern[10] = [554.37, 3.2]; // C#5 (tensión amarga)

    leadPattern[16] = [466.16, 2.0]; // Bb4
    leadPattern[19] = [440.0, 1.8];  // A4
    leadPattern[21] = [392.0, 1.8];  // G4
    leadPattern[23] = [440.0, 2.0];  // A4
    leadPattern[26] = [587.33, 3.8]; // D5 (cierre trágico)

    // Acordes densos analógicos
    const stabs: Record<number, number[]> = {
      0: [146.83, 220.0, 293.66, 349.23], // Dm
      8: [116.54, 174.61, 233.08, 293.66], // Bb
      16: [98.0, 146.83, 196.0, 233.08],   // Gm
      24: [110.0, 164.81, 220.0, 277.18],  // A7
    };

    // Arpegio de tensión cibernética en semicorcheas
    const arpNotes = [293.66, 349.23, 440.0, 587.33, 698.46, 587.33, 440.0, 349.23];

    let stepIndex = 0;
    let nextTime = ctx.currentTime + 0.04;
    let finishScheduled = false;
    const maxLoops = 2;
    const maxSteps = 32 * maxLoops;

    const scheduleStep = (time: number, idx: number) => {
      const s = idx % 32;

      // Ritmo de batería contundente
      if (s % 8 === 0 || s % 8 === 3) {
        playPunchyKick(ctx, master, time, 0.58);
      }
      if (s % 8 === 4) {
        playSnareClap(time, 0.34);
      }
      playSoftHat(
        ctx,
        master,
        time,
        s % 4 === 2 ? 0.11 : s % 2 === 0 ? 0.08 : 0.04,
        s % 4 === 2 ? 0.06 : 0.025
      );

      // Bajo saturado
      const b = bassPattern[s];
      if (b !== null) {
        playSynthTone(b, time, stepSec * 1.4, 'sawtooth', 0.32, 950);
        playSynthTone(b / 2, time, stepSec * 1.2, 'sine', 0.22, 400);
      }

      // Acordes pads
      const stab = stabs[s];
      if (stab) {
        stab.forEach((f) => {
          playSynthTone(f, time, stepSec * 3.2, 'sawtooth', 0.1, 1600);
          playSynthTone(f, time, stepSec * 3.4, 'triangle', 0.13, 2400);
        });
      }

      // Arpegio de pulso en los pasos impares
      if (s % 2 === 1) {
        const arpF = arpNotes[(s >> 1) % arpNotes.length];
        playSynthTone(arpF, time, stepSec * 0.8, 'sine', 0.09, 3200);
      }

      // Melodía protagonista
      const hit = leadPattern[s];
      if (hit) {
        const [f, len] = hit;
        const dur = stepSec * len;
        playSynthTone(f, time, dur, 'sawtooth', 0.24, 2800, -7);
        playSynthTone(f, time, dur, 'square', 0.19, 2200, 7);
        playSynthTone(f * 2, time, dur * 0.7, 'triangle', 0.1, 3800);
      }
    };

    const pump = () => {
      if (stopped || finishScheduled) return;
      const targetVol = 0.58 * getAudioScale('music');
      master.gain.setValueAtTime(Math.max(0.0001, targetVol), ctx.currentTime);
      while (stepIndex < maxSteps && nextTime < ctx.currentTime + 0.14) {
        scheduleStep(nextTime, stepIndex);
        nextTime += stepSec;
        stepIndex++;
      }
      if (stepIndex >= maxSteps) {
        finishScheduled = true;
        const fadeStart = Math.max(ctx.currentTime + 0.04, nextTime + 0.08);
        const fadeEnd = fadeStart + 0.6;
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setValueAtTime(Math.max(0.0001, targetVol), fadeStart);
        master.gain.exponentialRampToValueAtTime(0.0001, fadeEnd);
        timerId = window.setTimeout(
          stop,
          Math.max(80, Math.ceil((fadeEnd - ctx.currentTime) * 1000) + 80)
        );
        return;
      }
      timerId = window.setTimeout(pump, 28);
    };
    pump();
  }

  return { stop, wasBlocked };
}

/**
 * Pulso limpio de sonar para el Modo Radar.
 */
export function playRadarSweepPing(detectedCount = 0): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.005;
  const master = ctx.createGain();
  master.gain.value = (detectedCount > 0 ? 0.38 : 0.2) * scale;
  master.connect(getRetroOutput(ctx));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(detectedCount > 0 ? 1318.5 : 880, now);
  osc.frequency.exponentialRampToValueAtTime(
    detectedCount > 0 ? 987.77 : 660,
    now + 0.28
  );

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.35, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.36);

  if (detectedCount > 0) {
    const blip = ctx.createOscillator();
    const bGain = ctx.createGain();
    blip.type = 'triangle';
    blip.frequency.setValueAtTime(1760, now + 0.12);
    bGain.gain.setValueAtTime(0.0001, now + 0.12);
    bGain.gain.linearRampToValueAtTime(0.28, now + 0.13);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    blip.connect(bGain);
    bGain.connect(master);
    blip.start(now + 0.12);
    blip.stop(now + 0.34);
  }
}

/**
 * Aviso sonoro claro cuando comienza el reto de hacerse una foto con el cazador.
 * Para los buscadores incluye un doble timbre de alerta para que revisen su radar/fotos.
 */
export function playPhotoChallengeAlert(isSeeker = false): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.008;
  const master = ctx.createGain();
  master.gain.value = (isSeeker ? 0.52 : 0.44) * scale;
  master.connect(getRetroOutput(ctx));

  const seq = isSeeker
    ? [783.99, 1046.5, 1318.5, 1567.98, 1318.5, 1567.98]
    : [783.99, 1046.5, 1318.5];

  seq.forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + idx * (isSeeker ? 0.07 : 0.08);
    const t1 = t0 + 0.16;
    osc.type = isSeeker ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(isSeeker ? 0.34 : 0.4, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Aviso corto cuando un fugitivo envía una nueva foto al buscador.
 */
export function playPhotoSubmittedAlert(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const now = ctx.currentTime + 0.006;
  const master = ctx.createGain();
  master.gain.value = 0.44 * scale;
  master.connect(getRetroOutput(ctx));
  [987.77, 1318.51].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + idx * 0.075;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.42, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.16);
  });
}

/**
 * Aviso de batería crítica o jugador desconectado en partida.
 */
export function playLowBatteryWarning(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const now = ctx.currentTime + 0.008;
  const master = ctx.createGain();
  master.gain.value = 0.42 * scale;
  master.connect(getRetroOutput(ctx));
  [659.25, 493.88].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + idx * 0.14;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.4, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + 0.14);
  });
}

/**
 * Pulso Geiger / térmico para el modo Frío / Caliente (frecuencia sube con el calor).
 */
export function playThermalTick(heatRatio: number): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const clamped = Math.max(0, Math.min(1, heatRatio));
  const now = ctx.currentTime + 0.004;
  const master = ctx.createGain();
  master.gain.value = (0.14 + clamped * 0.24) * scale;
  master.connect(getRetroOutput(ctx));

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = clamped >= 0.72 ? 'triangle' : 'sine';
  osc.frequency.setValueAtTime(420 + clamped * 680, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.36, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
  osc.connect(gain);
  gain.connect(master);
  osc.start(now);
  osc.stop(now + 0.075);
}

/**
 * Muestra rápida de música para probar el volumen en Configuración.
 */
export function playMusicPreviewSample(): void {
  unlockRetroAudio();
  const handle = playMatchStartSuspenseTheme();
  window.setTimeout(() => {
    handle.stop();
  }, 1900);
}

/**
 * Aviso sonoro cuando un fugitivo es infectado y pasa al bando de los buscadores.
 */
export function playInfectionAlert(isSelfInfected = false): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.008;
  const master = ctx.createGain();
  master.gain.value = (isSelfInfected ? 0.54 : 0.38) * scale;
  master.connect(getRetroOutput(ctx));

  playPunchyKick(ctx, master, now, isSelfInfected ? 0.65 : 0.45);

  const notes: Array<[number, number, number]> = isSelfInfected
    ? [
        [329.63, 0.0, 0.1],
        [440.0, 0.09, 0.1],
        [622.25, 0.18, 0.12],
        [880.0, 0.29, 0.34],
      ]
    : [
        [622.25, 0.0, 0.12],
        [493.88, 0.11, 0.12],
        [739.99, 0.22, 0.28],
      ];

  notes.forEach(([freq, offset, dur]) => {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const t0 = now + offset;
    const t1 = t0 + dur;

    osc.type = isSelfInfected ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, t0);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.38, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Alerta corta global para la sala cuando un jugador es infectado y cambia de bando.
 */
export function playGlobalInfectionAlert(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.42 * scale;
  master.connect(getRetroOutput(ctx));

  playPunchyKick(ctx, master, now, 0.54);

  const notes: Array<[number, number, number]> = [
    [369.99, 0.0, 0.09],
    [554.37, 0.09, 0.09],
    [739.99, 0.18, 0.22],
  ];
  notes.forEach(([freq, offset, dur]) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + offset;
    const t1 = t0 + dur;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.36, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

/**
 * Sintonía secreta 8-bit al desbloquear el modo Sandbox Solo.
 */
export function playSecretUnlockChime(): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const now = ctx.currentTime + 0.01;
  const master = ctx.createGain();
  master.gain.value = 0.42 * scale;
  master.connect(getRetroOutput(ctx));

  [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((freq, idx) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = now + idx * 0.055;
    const t1 = t0 + (idx === 4 ? 0.34 : 0.1);
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.32, t0 + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t1 + 0.02);
  });
}

function withSfxContext(
  masterVolume: number,
  fn: (ctx: AudioContext, master: GainNode, now: number) => void
): void {
  const scale = getAudioScale('sfx');
  if (scale <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const now = ctx.currentTime + 0.006;
  const master = ctx.createGain();
  master.gain.value = masterVolume * scale;
  master.connect(getRetroOutput(ctx));
  fn(ctx, master, now);
}

function emitSimpleTone(
  ctx: AudioContext,
  dest: AudioNode,
  t0: number,
  freq: number,
  duration: number,
  type: OscillatorType,
  volume: number,
  endFreq?: number
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t0 + duration);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(volume, t0 + 0.007);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(dest);
  osc.start(t0);
  osc.stop(t0 + duration + 0.018);
}

/**
 * Efectos de sonido diferenciados para habilidades (Señuelo, Silencio, Sonar, Rastreo).
 */
export function playAbilitySound(
  kind: 'decoy' | 'cloak' | 'sonar' | 'scan',
  extraCount = 0
): void {
  if (kind === 'decoy') {
    withSfxContext(0.44, (ctx, master, now) => {
      [659.25, 987.77, 1318.51, 1567.98].forEach((f, i) => {
        emitSimpleTone(ctx, master, now + i * 0.045, f, 0.13, 'triangle', 0.36);
      });
      emitSimpleTone(ctx, master, now + 0.12, 880, 0.22, 'sine', 0.24, 1760);
    });
    return;
  }
  if (kind === 'cloak') {
    withSfxContext(0.42, (ctx, master, now) => {
      emitSimpleTone(ctx, master, now, 880, 0.28, 'sine', 0.36, 220);
      emitSimpleTone(ctx, master, now + 0.04, 587.33, 0.26, 'triangle', 0.28, 146.83);
      playSoftHat(ctx, master, now, 0.18, 0.16);
    });
    return;
  }
  if (kind === 'sonar') {
    playRadarSweepPing(extraCount);
    return;
  }
  // 'scan' -> Rastreo rápido
  withSfxContext(0.44, (ctx, master, now) => {
    playPunchyKick(ctx, master, now, 0.36);
    [523.25, 783.99, 1046.5, 1567.98].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.038, f, 0.14, 'square', 0.22);
      emitSimpleTone(ctx, master, now + i * 0.038, f, 0.16, 'triangle', 0.26);
    });
  });
}

/**
 * Aviso sonoro cuando avanza a una nueva fase de zona segura.
 */
export function playZonePhaseChangeSound(isFinalZone = false): void {
  withSfxContext(isFinalZone ? 0.48 : 0.42, (ctx, master, now) => {
    playPunchyKick(ctx, master, now, 0.44);
    const notes = isFinalZone
      ? [392.0, 523.25, 659.25, 987.77]
      : [349.23, 440.0, 587.33];
    notes.forEach((f, idx) => {
      emitSimpleTone(ctx, master, now + idx * 0.075, f, 0.24, 'triangle', 0.34);
    });
  });
}

/**
 * Alerta cuando la tormenta comienza a encogerse hacia la siguiente zona.
 */
export function playStormShrinkingAlert(): void {
  withSfxContext(0.45, (ctx, master, now) => {
    playPunchyKick(ctx, master, now, 0.48);
    [440.0, 587.33, 440.0, 587.33].forEach((f, idx) => {
      emitSimpleTone(
        ctx,
        master,
        now + idx * 0.11,
        f,
        0.11,
        idx % 2 === 0 ? 'triangle' : 'sawtooth',
        0.28
      );
    });
  });
}

/**
 * Chispazo de aviso al pisar la tormenta fuera del círculo seguro.
 */
export function playStormEnterAlert(): void {
  withSfxContext(0.46, (ctx, master, now) => {
    emitSimpleTone(ctx, master, now, 622.25, 0.16, 'sawtooth', 0.28, 311.13);
    emitSimpleTone(ctx, master, now + 0.12, 523.25, 0.2, 'square', 0.22, 261.63);
    playSoftHat(ctx, master, now, 0.2, 0.12);
  });
}

/**
 * Campana de alivio al volver a entrar en zona segura desde la tormenta.
 */
export function playStormSafeExitChime(): void {
  withSfxContext(0.36, (ctx, master, now) => {
    emitSimpleTone(ctx, master, now, 523.25, 0.14, 'triangle', 0.34);
    emitSimpleTone(ctx, master, now + 0.08, 783.99, 0.22, 'triangle', 0.36);
  });
}

/**
 * Tic urgente para los últimos 5 segundos dentro de la tormenta.
 */
export function playStormCriticalTick(remainingSec: number): void {
  withSfxContext(0.42, (ctx, master, now) => {
    const pitch = remainingSec <= 2 ? 1244.51 : 987.77;
    emitSimpleTone(ctx, master, now, pitch, 0.09, 'square', 0.24);
    emitSimpleTone(ctx, master, now, pitch / 2, 0.09, 'triangle', 0.3);
  });
}

/**
 * Clic táctil de activar o desactivar modo sigilo manual.
 */
export function playStealthToggleSound(activating: boolean): void {
  withSfxContext(0.32, (ctx, master, now) => {
    if (activating) {
      emitSimpleTone(ctx, master, now, 440.0, 0.09, 'sine', 0.34);
      emitSimpleTone(ctx, master, now + 0.05, 659.25, 0.12, 'sine', 0.34);
    } else {
      emitSimpleTone(ctx, master, now, 659.25, 0.09, 'sine', 0.32);
      emitSimpleTone(ctx, master, now + 0.05, 440.0, 0.12, 'sine', 0.28);
    }
  });
}

/**
 * Sonido sutil cuando entras en modo Sigilo activo.
 */
export function playStealthEngageSound(): void {
  withSfxContext(0.34, (ctx, master, now) => {
    [587.33, 880.0, 1174.66].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.055, f, 0.16, 'sine', 0.28);
    });
  });
}

/**
 * Alerta corta cuando rompes el sigilo por esprintar.
 */
export function playStealthBreakSound(): void {
  withSfxContext(0.4, (ctx, master, now) => {
    emitSimpleTone(ctx, master, now, 932.33, 0.1, 'triangle', 0.36, 466.16);
    emitSimpleTone(ctx, master, now + 0.07, 622.25, 0.14, 'square', 0.2, 311.13);
  });
}

/**
 * Aviso de quietud (anti-camper) antes de quedar expuesto.
 */
export function playAntiCampWarningSound(): void {
  withSfxContext(0.44, (ctx, master, now) => {
    [783.99, 783.99].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.13, f, 0.1, 'triangle', 0.38);
      emitSimpleTone(ctx, master, now + i * 0.13, f * 1.5, 0.09, 'sine', 0.2);
    });
  });
}

/**
 * Alarma cuando el jugador queda expuesto por quietud prolongada.
 */
export function playAntiCampExposedAlarm(): void {
  withSfxContext(0.48, (ctx, master, now) => {
    [987.77, 659.25, 987.77].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.1, f, 0.1, 'square', 0.26);
    });
  });
}

/**
 * Señal al recibir un nuevo contrato de caza.
 */
export function playContractAssignedChime(): void {
  withSfxContext(0.38, (ctx, master, now) => {
    [440.0, 659.25, 880.0].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.06, f, 0.15, 'triangle', 0.34);
    });
  });
}

/**
 * Fanfarria corta al completar un contrato de caza.
 */
export function playContractCompletedFanfare(): void {
  withSfxContext(0.46, (ctx, master, now) => {
    playPunchyKick(ctx, master, now, 0.45);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.055, f, 0.2, 'triangle', 0.38);
    });
  });
}

/**
 * Señal al comenzar a capturar la Baliza de Extracción.
 */
export function playBeaconCaptureStartSound(): void {
  withSfxContext(0.38, (ctx, master, now) => {
    emitSimpleTone(ctx, master, now, 659.25, 0.14, 'triangle', 0.34);
    emitSimpleTone(ctx, master, now + 0.08, 987.77, 0.2, 'triangle', 0.38);
  });
}

/**
 * Pulso ascendente cada segundo mientras mantienes la Baliza para extraer.
 */
export function playBeaconProgressTick(progressRatio: number): void {
  const clamped = Math.max(0, Math.min(1, progressRatio));
  withSfxContext(0.34, (ctx, master, now) => {
    const f = 540 + clamped * 620;
    emitSimpleTone(ctx, master, now, f, 0.09, 'triangle', 0.36);
    emitSimpleTone(ctx, master, now + 0.03, f * 1.25, 0.08, 'sine', 0.24);
  });
}

/**
 * Clic mecánico de obturador de cámara al enviar selfie en Modo Foto.
 */
export function playCameraShutterSound(): void {
  withSfxContext(0.44, (ctx, master, now) => {
    playSoftHat(ctx, master, now, 0.36, 0.045);
    playSoftHat(ctx, master, now + 0.06, 0.28, 0.05);
    emitSimpleTone(ctx, master, now + 0.09, 1046.5, 0.16, 'triangle', 0.32);
  });
}

/**
 * Sonido de foto aceptada o rechazada por el buscador.
 */
export function playPhotoVerdictSound(accepted: boolean): void {
  withSfxContext(0.44, (ctx, master, now) => {
    if (accepted) {
      [587.33, 880.0, 1174.66].forEach((f, i) => {
        emitSimpleTone(ctx, master, now + i * 0.06, f, 0.2, 'triangle', 0.36);
      });
    } else {
      emitSimpleTone(ctx, master, now, 349.23, 0.16, 'sawtooth', 0.28, 220);
      emitSimpleTone(ctx, master, now + 0.14, 246.94, 0.24, 'square', 0.24, 164.81);
    }
  });
}

/**
 * Doble timbre al entrar en la prórroga de revisión fotográfica (+15s).
 */
export function playPhotoReviewPhaseBeep(): void {
  withSfxContext(0.4, (ctx, master, now) => {
    emitSimpleTone(ctx, master, now, 880.0, 0.12, 'triangle', 0.36);
    emitSimpleTone(ctx, master, now + 0.11, 1046.5, 0.18, 'triangle', 0.36);
  });
}

/**
 * Campana distintiva de pista clásica en el mapa.
 */
export function playClassicHintChime(): void {
  withSfxContext(0.4, (ctx, master, now) => {
    [783.99, 1174.66, 1567.98].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.065, f, 0.2, 'sine', 0.34);
    });
  });
}

/**
 * Sirena dramática cuando comienza la Recta Final frenética.
 */
export function playPanicEndgameSiren(): void {
  withSfxContext(0.5, (ctx, master, now) => {
    playPunchyKick(ctx, master, now, 0.58);
    [523.25, 622.25, 783.99, 1046.5].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.075, f, 0.2, 'square', 0.24);
      emitSimpleTone(ctx, master, now + i * 0.075, f / 2, 0.22, 'triangle', 0.32);
    });
  });
}

/**
 * Golpe arcade de confirmación cuando atrapas o eliminas a un jugador.
 */
export function playCaptureSuccessSting(): void {
  withSfxContext(0.5, (ctx, master, now) => {
    playPunchyKick(ctx, master, now, 0.56);
    [523.25, 659.25, 783.99, 1318.51].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.05, f, 0.2, 'triangle', 0.38);
    });
  });
}

/**
 * Aviso corto al recibir un mensaje nuevo en el chat de partida.
 */
export function playChatMessageSound(
  channel: 'all' | 'team' | 'spectators' = 'all'
): void {
  withSfxContext(0.32, (ctx, master, now) => {
    if (channel === 'team') {
      emitSimpleTone(ctx, master, now, 659.25, 0.08, 'triangle', 0.32);
      emitSimpleTone(ctx, master, now + 0.065, 987.77, 0.11, 'triangle', 0.32);
    } else if (channel === 'spectators') {
      emitSimpleTone(ctx, master, now, 739.99, 0.11, 'sine', 0.28);
      emitSimpleTone(ctx, master, now + 0.075, 554.37, 0.14, 'sine', 0.24);
    } else {
      emitSimpleTone(ctx, master, now, 587.33, 0.08, 'triangle', 0.32);
      emitSimpleTone(ctx, master, now + 0.06, 880.0, 0.12, 'sine', 0.3);
    }
  });
}

/**
 * Timbre suave cuando un jugador entra o sale de la sala de espera.
 */
export function playLobbyPresenceSound(joined: boolean): void {
  withSfxContext(0.3, (ctx, master, now) => {
    if (joined) {
      emitSimpleTone(ctx, master, now, 523.25, 0.09, 'triangle', 0.3);
      emitSimpleTone(ctx, master, now + 0.065, 783.99, 0.14, 'triangle', 0.32);
    } else {
      emitSimpleTone(ctx, master, now, 587.33, 0.09, 'triangle', 0.28);
      emitSimpleTone(ctx, master, now + 0.065, 440.0, 0.14, 'triangle', 0.24);
    }
  });
}

/**
 * Señal positiva al anular una eliminación / revivir a un jugador.
 */
export function playUndoEliminationChime(): void {
  withSfxContext(0.38, (ctx, master, now) => {
    [392.0, 523.25, 659.25, 783.99].forEach((f, i) => {
      emitSimpleTone(ctx, master, now + i * 0.055, f, 0.16, 'triangle', 0.34);
    });
  });
}

/**
 * Pitido de conexión al entrar en la llamada de voz o canal de radio.
 */
export function playVoiceCallJoinSound(isRadio = false): void {
  withSfxContext(0.36, (ctx, master, now) => {
    if (isRadio) {
      playSoftHat(ctx, master, now, 0.28, 0.05);
      emitSimpleTone(ctx, master, now + 0.04, 987.77, 0.09, 'square', 0.24);
      emitSimpleTone(ctx, master, now + 0.12, 1318.51, 0.14, 'triangle', 0.32);
    } else {
      emitSimpleTone(ctx, master, now, 587.33, 0.09, 'triangle', 0.32);
      emitSimpleTone(ctx, master, now + 0.07, 880.0, 0.15, 'triangle', 0.34);
    }
  });
}

/**
 * Pitido descendente al colgar o cerrar una llamada de voz.
 */
export function playVoiceCallLeaveSound(isRadio = false): void {
  withSfxContext(0.34, (ctx, master, now) => {
    if (isRadio) {
      emitSimpleTone(ctx, master, now, 880.0, 0.07, 'square', 0.2);
      playSoftHat(ctx, master, now + 0.06, 0.25, 0.06);
    } else {
      emitSimpleTone(ctx, master, now, 659.25, 0.09, 'triangle', 0.28);
      emitSimpleTone(ctx, master, now + 0.075, 440.0, 0.15, 'triangle', 0.26);
    }
  });
}

/**
 * Aviso sonoro de llamada cuando pillan a un compañero o cambias al canal de cazadores.
 */
export function playVoiceAllyCaughtSound(switchedToSeekers = false): void {
  withSfxContext(0.44, (ctx, master, now) => {
    // Tono de corte / caída de línea
    emitSimpleTone(ctx, master, now, 698.46, 0.11, 'square', 0.26, 440);
    emitSimpleTone(ctx, master, now + 0.12, 349.23, 0.15, 'sawtooth', 0.24, 220);
    playSoftHat(ctx, master, now + 0.24, 0.22, 0.07);
    if (switchedToSeekers) {
      // Reconexión rápida al canal de Buscadores
      emitSimpleTone(ctx, master, now + 0.34, 523.25, 0.1, 'triangle', 0.34);
      emitSimpleTone(ctx, master, now + 0.44, 783.99, 0.18, 'triangle', 0.38);
    }
  });
}

/**
 * Roger beep / squelch de walkie-talkie al pulsar o soltar el micro en Modo Radio.
 */
export function playRadioSquelchSound(kind: 'tx_start' | 'tx_end'): void {
  withSfxContext(0.28, (ctx, master, now) => {
    if (kind === 'tx_start') {
      playSoftHat(ctx, master, now, 0.24, 0.035);
      emitSimpleTone(ctx, master, now + 0.025, 1174.66, 0.065, 'square', 0.22);
    } else {
      emitSimpleTone(ctx, master, now, 1046.5, 0.055, 'triangle', 0.24);
      emitSimpleTone(ctx, master, now + 0.055, 783.99, 0.075, 'triangle', 0.22);
      playSoftHat(ctx, master, now + 0.11, 0.2, 0.045);
    }
  });
}

/**
 * Señales sonoras claras para Luz Verde / Ámbar / Luz Roja.
 */
export function playRedLightSignal(phase: 'green' | 'warning' | 'red'): void {
  withSfxContext(0.48, (ctx, master, now) => {
    if (phase === 'green') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        emitSimpleTone(ctx, master, now + idx * 0.06, f, 0.12, 'triangle', 0.35);
      });
    } else if (phase === 'warning') {
      emitSimpleTone(ctx, master, now, 740.0, 0.08, 'square', 0.28);
      emitSimpleTone(ctx, master, now + 0.12, 740.0, 0.08, 'square', 0.28);
    } else {
      emitSimpleTone(ctx, master, now, 185.0, 0.28, 'sawtooth', 0.45, 92);
      emitSimpleTone(ctx, master, now + 0.14, 130.81, 0.35, 'sawtooth', 0.48, 65);
    }
  });
}

/**
 * Sonido de caída o recogida de Drop táctico en el mapa.
 */
export function playSupplyDropSound(kind: 'spawn' | 'collect'): void {
  withSfxContext(0.4, (ctx, master, now) => {
    if (kind === 'spawn') {
      emitSimpleTone(ctx, master, now, 987.77, 0.12, 'triangle', 0.3, 659.25);
      emitSimpleTone(ctx, master, now + 0.11, 783.99, 0.18, 'triangle', 0.32);
    } else {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        emitSimpleTone(ctx, master, now + idx * 0.05, f, 0.14, 'triangle', 0.34);
      });
    }
  });
}
