export type SoundEffectType =
  | 'click'
  | 'toggle'
  | 'nav'
  | 'modal'
  | 'success'
  | 'cash'
  | 'advance_day'
  | 'delete'
  | 'error';

const SOUND_ENABLED_STORAGE_KEY = 'pcbs2_sound_enabled';
const SOUND_VOLUME_STORAGE_KEY = 'pcbs2_sound_volume';
const SOUND_CHANGE_EVENT = 'pcbs2:sound-settings-change';

let sharedAudioCtx: AudioContext | null = null;
let lastSemanticSoundAt = 0;

function safeLocalStorageGet(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function isSoundEnabled(): boolean {
  const stored = safeLocalStorageGet(SOUND_ENABLED_STORAGE_KEY);
  if (stored === null) return true;
  return stored === 'true';
}

export function setSoundEnabled(enabled: boolean): void {
  safeLocalStorageSet(SOUND_ENABLED_STORAGE_KEY, enabled ? 'true' : 'false');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SOUND_CHANGE_EVENT));
  }
}

export function getSoundVolume(): number {
  const stored = safeLocalStorageGet(SOUND_VOLUME_STORAGE_KEY);
  if (stored === null) return 0.65;
  const parsed = Number(stored);
  if (!Number.isFinite(parsed)) return 0.65;
  return Math.max(0.1, Math.min(1, Math.round(parsed * 100) / 100));
}

export function setSoundVolume(volume: number): void {
  const clamped = Math.max(0.1, Math.min(1, Math.round(volume * 100) / 100));
  safeLocalStorageSet(SOUND_VOLUME_STORAGE_KEY, String(clamped));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SOUND_CHANGE_EVENT));
  }
}

export function subscribeSoundSettings(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener();
  window.addEventListener(SOUND_CHANGE_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SOUND_CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function unlockAudio(): void {
  const ctx = getOrCreateAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function scheduleTone(
  ctx: AudioContext,
  opts: {
    startOffsetSec: number;
    durationSec: number;
    freqStart: number;
    freqEnd?: number;
    type?: OscillatorType;
    peakGain: number;
  }
): void {
  const now = ctx.currentTime + opts.startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(Math.max(40, opts.freqStart), now);
  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), now + opts.durationSec);
  }

  const peak = Math.max(0.001, opts.peakGain);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peak, now + Math.min(0.012, opts.durationSec * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + opts.durationSec + 0.02);
}

export function wasSemanticSoundPlayedRecently(windowMs = 110): boolean {
  return Date.now() - lastSemanticSoundAt <= windowMs;
}

/**
 * Plays a synthesized UI sound effect using Web Audio API.
 * Marks semantic sounds (`success`, `cash`, `delete`, `error`, `advance_day`, `modal`, `nav`)
 * so the global button click listener does not double-fire a generic `click` right after.
 */
export function playSound(
  type: SoundEffectType,
  options: { force?: boolean } = {}
): boolean {
  if (!options.force && !isSoundEnabled()) return false;
  const ctx = getOrCreateAudioContext();
  if (!ctx) return false;

  const vol = getSoundVolume();

  if (type !== 'click' && type !== 'toggle') {
    lastSemanticSoundAt = Date.now();
  }

  try {
    switch (type) {
      case 'click':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.04,
          freqStart: 640,
          freqEnd: 380,
          type: 'triangle',
          peakGain: 0.085 * vol,
        });
        break;

      case 'toggle':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.045,
          freqStart: 500,
          freqEnd: 740,
          type: 'sine',
          peakGain: 0.1 * vol,
        });
        break;

      case 'nav':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.055,
          freqStart: 440,
          freqEnd: 620,
          type: 'sine',
          peakGain: 0.095 * vol,
        });
        break;

      case 'modal':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.07,
          freqStart: 390,
          freqEnd: 580,
          type: 'sine',
          peakGain: 0.1 * vol,
        });
        break;

      case 'success':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.1,
          freqStart: 523.25, // C5
          type: 'sine',
          peakGain: 0.13 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.065,
          durationSec: 0.11,
          freqStart: 659.25, // E5
          type: 'sine',
          peakGain: 0.14 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.13,
          durationSec: 0.18,
          freqStart: 783.99, // G5
          type: 'triangle',
          peakGain: 0.14 * vol,
        });
        break;

      case 'cash':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.09,
          freqStart: 880, // A5
          type: 'triangle',
          peakGain: 0.14 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.075,
          durationSec: 0.16,
          freqStart: 1318.5, // E6
          type: 'sine',
          peakGain: 0.15 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.14,
          durationSec: 0.22,
          freqStart: 1760, // A6 shimmer
          type: 'sine',
          peakGain: 0.08 * vol,
        });
        break;

      case 'advance_day':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.1,
          freqStart: 587.33, // D5
          type: 'sine',
          peakGain: 0.11 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.08,
          durationSec: 0.1,
          freqStart: 739.99, // F#5
          type: 'sine',
          peakGain: 0.12 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.16,
          durationSec: 0.12,
          freqStart: 880, // A5
          type: 'sine',
          peakGain: 0.13 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.24,
          durationSec: 0.22,
          freqStart: 1174.66, // D6
          type: 'triangle',
          peakGain: 0.12 * vol,
        });
        break;

      case 'delete':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.08,
          freqStart: 360,
          freqEnd: 190,
          type: 'triangle',
          peakGain: 0.13 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.06,
          durationSec: 0.09,
          freqStart: 240,
          freqEnd: 130,
          type: 'sine',
          peakGain: 0.1 * vol,
        });
        break;

      case 'error':
        scheduleTone(ctx, {
          startOffsetSec: 0,
          durationSec: 0.09,
          freqStart: 240,
          freqEnd: 195,
          type: 'sawtooth',
          peakGain: 0.09 * vol,
        });
        scheduleTone(ctx, {
          startOffsetSec: 0.11,
          durationSec: 0.13,
          freqStart: 205,
          freqEnd: 155,
          type: 'sawtooth',
          peakGain: 0.09 * vol,
        });
        break;
    }
    return true;
  } catch {
    return false;
  }
}
