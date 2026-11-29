import { PlayerRole } from '../types/game';
import { formatDurationSec } from './zones';

export interface ModifierCountdownItem {
  id:
    | 'radar'
    | 'photo'
    | 'classic_hint'
    | 'beacon'
    | 'panic'
    | 'stealth'
    | 'anticamp';
  emoji: string;
  label: string;
  remainingSec: number | null;
  status: 'pending' | 'active' | 'done';
  tone: 'slate' | 'rose' | 'amber' | 'emerald' | 'sky' | 'violet';
}

export interface ComputeModifierCountdownsInput {
  isHuntPhase: boolean;
  hideRemainingSec: number;
  huntElapsedSec: number;
  roundRemainingSec: number;
  timeVictoryEnabled: boolean;
  myRole: PlayerRole;
  isSpectator: boolean;
  matchEnded: boolean;
  radarEnabled: boolean;
  radarIntervalSec: number;
  hunterPhotoEnabled: boolean;
  hunterPhotoDelaySec: number;
  isPhotoChallengeActive: boolean;
  photoChallengeRemainingSec: number;
  isPhotoReviewPhase?: boolean;
  photoReviewRemainingSec?: number;
  hasPhotoChallengeFinished: boolean;
  classicHintsEnabled: boolean;
  classicHintIntervalSec: number;
  classicHintRevealRemainingSec: number;
  beaconEnabled: boolean;
  isBeaconUnlocked: boolean;
  beaconUnlockRemainingSec: number;
  panicEndgameEnabled: boolean;
  isPanicActive: boolean;
  panicWindowSec: number;
  panicPingIntervalSec: number;
  stealthStillEnabled: boolean;
  isMyStealthStill: boolean;
  stealthRemainingSec: number | null;
  antiCampEnabled: boolean;
  antiCampEliminate: boolean;
  isMyCampExposed: boolean;
  antiCampRemainingSec: number | null;
}

export function computeModifierCountdowns(
  input: ComputeModifierCountdownsInput
): ModifierCountdownItem[] {
  if (input.matchEnded) return [];
  const items: ModifierCountdownItem[] = [];
  const hideOffset = input.isHuntPhase ? 0 : Math.max(0, input.hideRemainingSec);

  if (input.radarEnabled) {
    const interval = Math.max(1, input.radarIntervalSec);
    const rem = input.isHuntPhase
      ? Math.max(1, Math.ceil(interval - (input.huntElapsedSec % interval)))
      : Math.ceil(hideOffset);
    items.push({
      id: 'radar',
      emoji: '📡',
      label: 'Radar',
      remainingSec: rem,
      status: 'pending',
      tone: 'rose',
    });
  }

  if (input.hunterPhotoEnabled) {
    if (input.isPhotoChallengeActive) {
      items.push({
        id: 'photo',
        emoji: '📸',
        label: 'Foto',
        remainingSec: Math.max(1, Math.ceil(input.photoChallengeRemainingSec)),
        status: 'active',
        tone: 'amber',
      });
    } else if (input.isPhotoReviewPhase) {
      items.push({
        id: 'photo',
        emoji: '🔍',
        label: 'Revisar',
        remainingSec: Math.max(1, Math.ceil(input.photoReviewRemainingSec ?? 0)),
        status: 'active',
        tone: 'violet',
      });
    } else if (input.hasPhotoChallengeFinished) {
      items.push({
        id: 'photo',
        emoji: '📸',
        label: 'Foto',
        remainingSec: null,
        status: 'done',
        tone: 'slate',
      });
    } else if (!input.isHuntPhase) {
      items.push({
        id: 'photo',
        emoji: '📸',
        label: 'Foto',
        remainingSec: Math.ceil(hideOffset + input.hunterPhotoDelaySec),
        status: 'pending',
        tone: 'amber',
      });
    } else if (input.huntElapsedSec < input.hunterPhotoDelaySec) {
      items.push({
        id: 'photo',
        emoji: '📸',
        label: 'Foto',
        remainingSec: Math.max(
          1,
          Math.ceil(input.hunterPhotoDelaySec - input.huntElapsedSec)
        ),
        status: 'pending',
        tone: 'amber',
      });
    }
  }

  if (input.classicHintsEnabled) {
    if (input.classicHintRevealRemainingSec > 0) {
      items.push({
        id: 'classic_hint',
        emoji: '🧭',
        label: 'Pista',
        remainingSec: Math.max(1, Math.ceil(input.classicHintRevealRemainingSec)),
        status: 'active',
        tone: 'sky',
      });
    } else {
      const interval = Math.max(1, input.classicHintIntervalSec);
      const rem = input.isHuntPhase
        ? Math.max(1, Math.ceil(interval - (input.huntElapsedSec % interval)))
        : Math.ceil(hideOffset + interval);
      items.push({
        id: 'classic_hint',
        emoji: '🧭',
        label: 'Pista',
        remainingSec: rem,
        status: 'pending',
        tone: 'sky',
      });
    }
  }

  if (input.beaconEnabled) {
    if (input.isBeaconUnlocked) {
      items.push({
        id: 'beacon',
        emoji: '🚩',
        label: 'Baliza',
        remainingSec: null,
        status: 'active',
        tone: 'emerald',
      });
    } else {
      items.push({
        id: 'beacon',
        emoji: '🚩',
        label: 'Baliza',
        remainingSec: Math.max(
          0,
          Math.ceil(hideOffset + input.beaconUnlockRemainingSec)
        ),
        status: 'pending',
        tone: 'emerald',
      });
    }
  }

  if (input.panicEndgameEnabled) {
    if (input.isPanicActive) {
      const pingInt = Math.max(1, input.panicPingIntervalSec);
      const rem = Math.max(
        1,
        Math.ceil(pingInt - (input.huntElapsedSec % pingInt))
      );
      items.push({
        id: 'panic',
        emoji: '⚡',
        label: 'Recta final',
        remainingSec: rem,
        status: 'active',
        tone: 'rose',
      });
    } else if (input.timeVictoryEnabled) {
      const untilPanic = Math.max(0, input.roundRemainingSec - input.panicWindowSec);
      items.push({
        id: 'panic',
        emoji: '⚡',
        label: 'Recta final',
        remainingSec: Math.ceil(hideOffset + untilPanic),
        status: 'pending',
        tone: 'rose',
      });
    }
  }

  if (input.stealthStillEnabled && !input.isSpectator && input.myRole === 'hider') {
    if (input.isMyStealthStill) {
      items.push({
        id: 'stealth',
        emoji: '🥷',
        label: 'Sigilo',
        remainingSec: null,
        status: 'active',
        tone: 'sky',
      });
    } else if (input.stealthRemainingSec !== null) {
      items.push({
        id: 'stealth',
        emoji: '🥷',
        label: 'Sigilo',
        remainingSec: Math.max(0, Math.ceil(input.stealthRemainingSec)),
        status: 'pending',
        tone: 'sky',
      });
    }
  }

  if (
    input.antiCampEnabled &&
    input.isHuntPhase &&
    !input.isSpectator &&
    (input.antiCampEliminate || input.myRole === 'hider')
  ) {
    if (input.isMyCampExposed) {
      items.push({
        id: 'anticamp',
        emoji: '🚨',
        label: 'Quietud',
        remainingSec: null,
        status: 'active',
        tone: 'rose',
      });
    } else if (input.antiCampRemainingSec !== null) {
      items.push({
        id: 'anticamp',
        emoji: '🚨',
        label: 'Quietud',
        remainingSec: Math.max(0, Math.ceil(input.antiCampRemainingSec)),
        status: 'pending',
        tone: 'amber',
      });
    }
  }

  return items;
}

export function formatModifierCountdownChip(item: ModifierCountdownItem): string {
  if (item.status === 'done') {
    return `${item.emoji} ✓`;
  }
  if (item.status === 'active') {
    return item.remainingSec !== null
      ? `${item.emoji} ${formatDurationSec(item.remainingSec).replace(' ', '')}`
      : `${item.emoji} ON`;
  }
  return item.remainingSec !== null
    ? `${item.emoji} ${formatDurationSec(item.remainingSec).replace(' ', '')}`
    : item.emoji;
}
