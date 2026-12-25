let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;

function getOrCreateAudioContext(): AudioContext | null {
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

/**
 * Call synchronously inside a user gesture (e.g. Scan or Received button click)
 * to create/resume the shared AudioContext and play a silent 1-sample buffer
 * so subsequent async beeps succeed on iOS Safari and Android Chrome.
 */
export function unlockAudio(): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    if (!audioUnlocked) {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
      audioUnlocked = true;
    }
  } catch {
    // Silent fallback
  }
}

export function triggerHaptic(durationMs = 40): void {
  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Silent fallback
  }
}

async function playTone(
  frequencyHz: number,
  durationSec: number,
  gainPeak: number,
  vibrateMs: number,
): Promise<void> {
  let played = false;
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (ctx.state === 'running') {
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
        played = true;
      }
    }
  } catch {
    played = false;
  }

  triggerHaptic(played ? vibrateMs : Math.max(vibrateMs, 50));
}

/**
 * Success confirmation beep: 880Hz, 0.12s, vibrate 50ms.
 */
export async function playBeep(): Promise<void> {
  await playTone(880, 0.12, 0.15, 50);
}

/**
 * Softer "already received" beep: 520Hz, 0.08s, vibrate 20ms.
 */
export async function playAlreadyBeep(): Promise<void> {
  await playTone(520, 0.08, 0.1, 20);
}
