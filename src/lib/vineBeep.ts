let sharedAudioCtx: AudioContext | null = null;
let webAudioUnlocked = false;
const unlockedAudioEls = new WeakSet<HTMLAudioElement>();
let successAudioEl: HTMLAudioElement | null = null;
let alreadyAudioEl: HTMLAudioElement | null = null;
let silentAudioEl: HTMLAudioElement | null = null;

/**
 * Generates a compact 16-bit mono PCM WAV data-URI for a pure sine tone
 * (or silence when amplitude === 0). Works reliably offline on mobile Chrome & Safari.
 */
function buildWavDataUri(
  frequencyHz: number,
  durationSec: number,
  amplitude: number,
): string {
  const sampleRate = 22050;
  const numSamples = Math.max(1, Math.floor(sampleRate * durationSec));
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const envelope = amplitude === 0 ? 0 : Math.max(0.05, 1 - i / numSamples);
    const sample =
      amplitude === 0
        ? 0
        : Math.sin(2 * Math.PI * frequencyHz * t) *
        Math.min(1, amplitude) *
        envelope;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  if (typeof window === 'undefined' || typeof window.btoa !== 'function') {
    return '';
  }
  return `data:audio/wav;base64,${window.btoa(binary)}`;
}

// Pre-generated tiny WAV data URIs (created once at module load)
const SILENT_10MS_DATA_URI = buildWavDataUri(0, 0.01, 0);
const BEEP_880_DATA_URI = buildWavDataUri(880, 0.12, 0.65);
const BEEP_520_DATA_URI = buildWavDataUri(520, 0.08, 0.4);

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

function getPreloadedAudioElements(): {
  success: HTMLAudioElement | null;
  already: HTMLAudioElement | null;
  silent: HTMLAudioElement | null;
} {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return { success: null, already: null, silent: null };
  }
  if (!silentAudioEl) {
    silentAudioEl = new Audio(SILENT_10MS_DATA_URI);
    silentAudioEl.preload = 'auto';
    silentAudioEl.muted = true;
    silentAudioEl.setAttribute('playsinline', 'true');
  }
  if (!successAudioEl) {
    successAudioEl = new Audio(BEEP_880_DATA_URI);
    successAudioEl.preload = 'auto';
    successAudioEl.setAttribute('playsinline', 'true');
  }
  if (!alreadyAudioEl) {
    alreadyAudioEl = new Audio(BEEP_520_DATA_URI);
    alreadyAudioEl.preload = 'auto';
    alreadyAudioEl.setAttribute('playsinline', 'true');
  }
  return {
    success: successAudioEl,
    already: alreadyAudioEl,
    silent: silentAudioEl,
  };
}

function primeAudioElement(el: HTMLAudioElement | null): void {
  if (!el || unlockedAudioEls.has(el)) return;
  try {
    el.muted = true;
    el.currentTime = 0;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          unlockedAudioEls.add(el);
          // Only pause/reset if real playback hasn't unmuted this element
          if (el.muted) {
            try {
              el.pause();
              el.currentTime = 0;
            } catch {
              // Ignore pause/seek errors
            }
          }
        })
        .catch(() => {
          // Leave out of unlockedAudioEls so the next gesture retries
        });
    } else {
      unlockedAudioEls.add(el);
    }
  } catch {
    // Silent fallback
  }
}

/**
 * MUST be called SYNCHRONOUSLY inside a direct user gesture (e.g. "Scan Barcode"
 * button click, "OK, Received" button click, or first pointerdown tap).
 * Unlocks both WebAudio AudioContext and every HTMLAudioElement (per-element gate on iOS Safari).
 */
export function unlockVineAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => { });
      }
      if (!webAudioUnlocked) {
        const buffer = ctx.createBuffer(1, 1, 22050);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        source.start(0);
        webAudioUnlocked = true;
      }
    }
  } catch {
    // Continue to HTMLAudio unlock
  }

  try {
    const { silent, success, already } = getPreloadedAudioElements();
    primeAudioElement(silent);
    primeAudioElement(success);
    primeAudioElement(already);
  } catch {
    // Silent fallback
  }
}

/** Backward-compatible alias */
export const unlockAudio = unlockVineAudio;

export function triggerHaptic(pattern: number | number[] = 40): void {
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Silent fallback
  }
}

function playOscillatorIfRunning(
  frequencyHz: number,
  durationSec: number,
  gainPeak: number,
): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => { });
    }
    if ((ctx.state as AudioContextState) !== 'running') return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(frequencyHz, now);
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.01);
  } catch {
    // Silent fallback
  }
}

function playHtmlAudioElement(
  el: HTMLAudioElement | null,
  fallbackUri: string,
): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    const target = el ?? new Audio(fallbackUri);
    target.muted = false;
    target.volume = 1;
    try {
      target.currentTime = 0;
    } catch {
      // Ignore seek errors before metadata loads
    }
    const p = target.play();
    if (p && typeof p.catch === 'function') {
      void p.catch(() => {
        // Fallback fresh instance if reused element fails
        try {
          const fresh = new Audio(fallbackUri);
          fresh.volume = 1;
          void fresh.play().catch(() => { });
        } catch {
          // Silent fallback
        }
      });
    }
  } catch {
    // Silent fallback
  }
}

/**
 * Success confirmation beep (synchronous HTMLAudio + WebAudio 880Hz 0.12s gain 0.25 + vibrate [50]).
 */
export function playSuccessBeep(): void {
  const { success } = getPreloadedAudioElements();
  playHtmlAudioElement(success, BEEP_880_DATA_URI);
  playOscillatorIfRunning(880, 0.12, 0.25);
  triggerHaptic([50]);
}

/** Backward-compatible alias */
export const playBeep = playSuccessBeep;

/**
 * Softer "already received" beep (HTMLAudio + WebAudio 520Hz 0.08s gain 0.15 + vibrate [20]).
 */
export function playAlreadyBeep(): void {
  const { already } = getPreloadedAudioElements();
  playHtmlAudioElement(already, BEEP_520_DATA_URI);
  playOscillatorIfRunning(520, 0.08, 0.15);
  triggerHaptic([20]);
}
