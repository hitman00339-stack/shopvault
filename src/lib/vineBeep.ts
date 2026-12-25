let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
const wavCache = new Map<string, string>();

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
 * Generates a short 16-bit mono PCM WAV data-URI sine beep as a fallback
 * when Web Audio AudioContext is suspended or blocked on mobile Chrome/Safari.
 */
function getBeepWavDataUri(
  frequencyHz: number,
  durationSec: number,
  amplitude: number,
): string {
  const key = `${frequencyHz}:${durationSec}:${amplitude}`;
  const cached = wavCache.get(key);
  if (cached) return cached;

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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i += 1) {
    const t = i / sampleRate;
    const envelope = Math.max(0.05, 1 - i / numSamples);
    const sample =
      Math.sin(2 * Math.PI * frequencyHz * t) * Math.min(1, amplitude) * envelope;
    view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const uri = `data:audio/wav;base64,${window.btoa(binary)}`;
  wavCache.set(key, uri);
  return uri;
}

async function ensureAudioRunning(ctx: AudioContext): Promise<boolean> {
  if (ctx.state === 'running') return true;
  try {
    await Promise.race([
      ctx.resume(),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 250);
      }),
    ]);
  } catch {
    // Fall through to state check & WAV fallback
  }
  return (ctx.state as AudioContextState) === 'running';
}

function playWavFallback(
  frequencyHz: number,
  durationSec: number,
  gainPeak: number,
): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    const uri = getBeepWavDataUri(frequencyHz, durationSec, Math.min(1, gainPeak * 2.5));
    const audio = new Audio(uri);
    audio.volume = 1;
    void audio.play().catch(() => {});
  } catch {
    // Silent fallback
  }
}

/**
 * Call synchronously inside a user gesture (e.g. Scan Barcode button click)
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

async function playTone(
  frequencyHz: number,
  durationSec: number,
  gainPeak: number,
  vibratePattern: number[],
): Promise<void> {
  let played = false;
  try {
    const ctx = getOrCreateAudioContext();
    if (ctx) {
      const running = await ensureAudioRunning(ctx);
      if (running) {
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

  if (!played) {
    playWavFallback(frequencyHz, durationSec, gainPeak);
  }

  triggerHaptic(vibratePattern);
}

/**
 * Success confirmation beep: 880Hz, 0.12s, gain 0.2, vibrate [50].
 */
export async function playBeep(): Promise<void> {
  await playTone(880, 0.12, 0.2, [50]);
}

/**
 * Softer "already received" beep: 520Hz, 0.08s, gain 0.12, vibrate [20].
 */
export async function playAlreadyBeep(): Promise<void> {
  await playTone(520, 0.08, 0.12, [20]);
}
