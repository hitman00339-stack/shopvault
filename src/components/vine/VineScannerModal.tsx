import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Camera,
  Flashlight,
  FlashlightOff,
  ScanBarcode,
  SwitchCamera,
  X,
} from 'lucide-react';
import { unlockVineAudio } from '../../lib/vineBeep';
import { Button, Input } from '../ui';

const BARCODE_DETECTOR_FORMATS = [
  'code_128',
  'code_39',
  'code_93',
  'itf',
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'codabar',
] as const;

export interface VineScanFeedback {
  state: 'scanning' | 'matched' | 'already';
  title?: string;
  detail?: string;
  hasMiss?: boolean;
}

export interface VineScannerModalProps {
  open: boolean;
  onClose: () => void;
  continuousMode?: boolean;
  title?: string;
  subtitle?: string;
  readCount?: number;
  isMatching?: boolean;
  scanFeedback?: VineScanFeedback;
  onCodeDetected?: (code: string) => void;
  onDetected?: (code: string) => void;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = {
  new (opts: { formats: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
};

const READER_ID = 'vine-barcode-reader';

const SCOPED_SCANNER_CSS = `
#${READER_ID},
#${READER_ID} > div,
#${READER_ID}__scan_region {
  width: 100% !important;
  height: 100% !important;
  position: relative !important;
  padding: 0 !important;
  margin: 0 !important;
  border: 0 !important;
}
#${READER_ID} video {
  width: 100% !important;
  height: 100% !important;
  object-fit: cover !important;
  display: block !important;
}
#${READER_ID}__scan_region img,
#${READER_ID}__dashboard,
#${READER_ID}__header_message {
  display: none !important;
}
#${READER_ID} #qr-shaded-region {
  display: none !important;
}
@keyframes vine-laser-sweep {
  0% {
    top: 12%;
    opacity: 0.9;
  }
  50% {
    top: 86%;
    opacity: 1;
  }
  100% {
    top: 12%;
    opacity: 0.9;
  }
}
.vine-laser-line {
  position: absolute;
  left: 6%;
  right: 6%;
  height: 2px;
  border-radius: 999px;
  background: var(--success);
  box-shadow: 0 0 12px var(--success);
  animation: vine-laser-sweep 1.8s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  .vine-laser-line {
    top: 50%;
    animation: none;
  }
}
`;

function stopAllMediaTracks(container: HTMLElement | null): void {
  if (!container) return;
  container.querySelectorAll('video').forEach((video) => {
    const src = video.srcObject as MediaStream | null;
    if (src && typeof src.getTracks === 'function') {
      src.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
    }
    video.srcObject = null;
  });
}

function getActiveVideoTrack(
  nativeVideo: HTMLVideoElement | null,
  readerEl: HTMLElement | null,
): MediaStreamTrack | null {
  const candidates: HTMLVideoElement[] = [];
  if (nativeVideo) candidates.push(nativeVideo);
  if (readerEl) {
    readerEl.querySelectorAll('video').forEach((v) => candidates.push(v));
  }
  for (const vid of candidates) {
    const stream = vid.srcObject as MediaStream | null;
    const track = stream?.getVideoTracks?.()[0];
    if (track && track.readyState === 'live') return track;
  }
  return null;
}

function trackSupportsTorch(track: MediaStreamTrack | null): boolean {
  if (!track || typeof track.getCapabilities !== 'function') return false;
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & {
      torch?: boolean;
    };
    return caps.torch === true;
  } catch {
    return false;
  }
}

function hardenVideoElement(video: HTMLVideoElement): void {
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.setAttribute('playsinline', 'true');
  video.setAttribute('webkit-playsinline', 'true');
  video.setAttribute('muted', 'true');
  video.setAttribute('autoplay', 'true');
  video.style.width = '100%';
  video.style.height = '100%';
  video.style.objectFit = 'cover';
  video.style.display = 'block';
}

/**
 * Full-screen immersive dark barcode-only scanner overlay.
 * Zero background bleed-through; strictly accepts 1D shipping-label barcodes only.
 */
export function VineScannerModal({
  open,
  onClose,
  continuousMode = true,
  title = 'Scan Barcode',
  subtitle = 'Align barcode inside the frame',
  readCount = 0,
  isMatching = false,
  scanFeedback = { state: 'scanning' },
  onCodeDetected,
  onDetected,
}: VineScannerModalProps) {
  const shouldReduceMotion = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement>(null);
  const seenCodesRef = useRef<Map<string, number>>(new Map());
  const activeTrackRef = useRef<MediaStreamTrack | null>(null);
  const feedbackStateRef = useRef<VineScanFeedback['state']>(scanFeedback.state);
  const isMatchingRef = useRef<boolean>(isMatching);
  const callbackRef = useRef<{
    onCodeDetected?: (code: string) => void;
    onDetected?: (code: string) => void;
  }>({ onCodeDetected, onDetected });

  useEffect(() => {
    feedbackStateRef.current = scanFeedback.state;
  }, [scanFeedback.state]);

  useEffect(() => {
    isMatchingRef.current = isMatching;
  }, [isMatching]);

  useEffect(() => {
    callbackRef.current = { onCodeDetected, onDetected };
  }, [onCodeDetected, onDetected]);

  const [errorText, setErrorText] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [mode, setMode] = useState<'native' | 'fallback' | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment',
  );
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false);

  // Body scroll lock + Escape key close while overlay is mounted
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const handleToggleTorch = async () => {
    const track =
      activeTrackRef.current ??
      getActiveVideoTrack(videoRef.current, document.getElementById(READER_ID));
    if (!track) return;
    const next = !torchOn;
    try {
      await (
        track as MediaStreamTrack & {
          applyConstraints: (constraints: {
            advanced?: Array<{ torch?: boolean }>;
          }) => Promise<void>;
        }
      ).applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
      setTorchOn(false);
    }
  };

  useEffect(() => {
    if (!open) {
      setErrorText(null);
      setManualOpen(false);
      setManualCode('');
      setMode(null);
      setCameraReady(false);
      setTorchSupported(false);
      setTorchOn(false);
      setFacingMode('environment');
      activeTrackRef.current = null;
      seenCodesRef.current.clear();
      return;
    }

    seenCodesRef.current.clear();
    let cancelled = false;
    let stream: MediaStream | null = null;
    let detectTimer: number | undefined;
    let initTimer: number | undefined;
    let retryTimer: number | undefined;
    let activeHtml5Scanner: {
      isScanning?: boolean;
      stop: () => Promise<void>;
      clear: () => void;
    } | null = null;

    const emitCode = (raw: string) => {
      const code = raw.trim();
      if (!code || cancelled) return;
      if (feedbackStateRef.current !== 'scanning' || isMatchingRef.current) {
        return;
      }
      const key = code.toLowerCase();
      const now = Date.now();
      const prevTs = seenCodesRef.current.get(key);
      if (prevTs !== undefined && now - prevTs < 3000) return;
      seenCodesRef.current.set(key, now);

      if (continuousMode && callbackRef.current.onCodeDetected) {
        callbackRef.current.onCodeDetected(code);
      } else {
        callbackRef.current.onDetected?.(code);
      }
    };

    const cleanupReaderDom = () => {
      const el = document.getElementById(READER_ID);
      if (el) {
        stopAllMediaTracks(el);
        el.innerHTML = '';
      }
    };

    const refreshCameraCount = () => {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      void navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          if (cancelled) return;
          const videoInputs = devices.filter((d) => d.kind === 'videoinput');
          setHasMultipleCameras(videoInputs.length > 1);
        })
        .catch(() => {});
    };

    const probeTorch = (track: MediaStreamTrack | null) => {
      activeTrackRef.current = track;
      setTorchSupported(trackSupportsTorch(track));
      setTorchOn(false);
    };

    const startHtml5Fallback = async () => {
      if (cancelled) return;
      setMode('fallback');

      const readerEl = document.getElementById(READER_ID);
      if (!readerEl) return;

      if (readerEl.clientWidth === 0 || readerEl.clientHeight === 0) {
        retryTimer = window.setTimeout(() => {
          void startHtml5Fallback();
        }, 80);
        return;
      }

      try {
        cleanupReaderDom();
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          'html5-qrcode'
        );
        if (cancelled) return;

        // Strictly 1D shipping-label barcodes only
        const formatsToSupport = [
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.CODE_93,
          Html5QrcodeSupportedFormats.ITF,
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODABAR,
        ];

        const scanner = new Html5Qrcode(READER_ID, {
          verbose: false,
          formatsToSupport,
          experimentalFeatures: { useBarCodeDetectorIfSupported: true },
        });
        activeHtml5Scanner = scanner;

        await scanner.start(
          { facingMode },
          {
            fps: 20,
            aspectRatio: 1.777,
            disableFlip: true,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
              width: Math.max(160, Math.floor(viewfinderWidth * 0.8)),
              height: Math.max(84, Math.floor(viewfinderHeight * 0.28)),
            }),
          },
          (decodedText) => {
            emitCode(decodedText);
          },
          () => {
            // Silent per-frame miss during continuous barcode scan
          },
        );

        if (cancelled) {
          try {
            if (scanner.isScanning) await scanner.stop();
          } catch {
            // Ignore cleanup stop errors
          }
          cleanupReaderDom();
          return;
        }

        const injectedVideo = readerEl.querySelector('video');
        if (injectedVideo) {
          hardenVideoElement(injectedVideo);
          void injectedVideo.play().catch(() => {});
          probeTorch(getActiveVideoTrack(null, readerEl));
        }

        refreshCameraCount();
        setCameraReady(true);
      } catch (err) {
        if (!cancelled) {
          setCameraReady(false);
          setManualOpen(true);
          setErrorText(
            err instanceof Error
              ? err.message
              : 'Camera permission denied or unavailable. Type the barcode below.',
          );
        }
      }
    };

    const startScanner = async () => {
      if (cancelled) return;
      setErrorText(null);
      setCameraReady(false);

      const Detector = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
      ).BarcodeDetector;

      if (Detector && navigator.mediaDevices?.getUserMedia && videoRef.current) {
        try {
          let activeFormats: string[] = [...BARCODE_DETECTOR_FORMATS];
          if (typeof Detector.getSupportedFormats === 'function') {
            try {
              const supported = new Set(
                (await Detector.getSupportedFormats()).map((f) =>
                  f.toLowerCase(),
                ),
              );
              activeFormats = BARCODE_DETECTOR_FORMATS.filter((f) =>
                supported.has(f),
              );
            } catch {
              // Keep explicit 1D barcode allowlist
            }
          }

          if (activeFormats.length === 0) {
            throw new Error('No supported 1D barcode formats in BarcodeDetector');
          }

          setMode('native');
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }

          const video = videoRef.current;
          if (!video) {
            stream.getTracks().forEach((t) => t.stop());
            stream = null;
          } else {
            hardenVideoElement(video);
            video.srcObject = stream;
            await video.play();
            probeTorch(stream.getVideoTracks()[0] ?? null);
            refreshCameraCount();
            setCameraReady(true);

            const detector = new Detector({ formats: activeFormats });

            const scheduleNext = () => {
              if (cancelled) return;
              detectTimer = window.setTimeout(() => {
                void runDetectTick();
              }, 120);
            };

            const runDetectTick = async () => {
              if (cancelled) return;
              if (
                feedbackStateRef.current !== 'scanning' ||
                isMatchingRef.current
              ) {
                scheduleNext();
                return;
              }
              const vid = videoRef.current;
              if (vid && vid.readyState >= 2) {
                try {
                  const results = await detector.detect(vid);
                  for (const hit of results) {
                    if (hit?.rawValue?.trim()) {
                      emitCode(hit.rawValue);
                      if (!continuousMode) return;
                    }
                  }
                } catch {
                  // Silent read failure
                }
              }
              scheduleNext();
            };

            scheduleNext();
            return;
          }
        } catch {
          if (stream) {
            stream.getTracks().forEach((t) => t.stop());
            stream = null;
          }
          // Fall through cleanly to html5-qrcode fallback
        }
      }

      await startHtml5Fallback();
    };

    initTimer = window.setTimeout(() => {
      void startScanner();
    }, 60);

    return () => {
      cancelled = true;
      if (initTimer !== undefined) window.clearTimeout(initTimer);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      if (detectTimer !== undefined) window.clearTimeout(detectTimer);

      if (stream) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore stop errors
          }
        });
      }
      if (videoRef.current) {
        stopAllMediaTracks(videoRef.current.parentElement);
      }

      const scannerToStop = activeHtml5Scanner;
      activeHtml5Scanner = null;
      if (scannerToStop) {
        void (async () => {
          try {
            if (scannerToStop.isScanning) {
              await scannerToStop.stop();
            }
          } catch {
            // Ignore stop errors
          }
          try {
            scannerToStop.clear();
          } catch {
            // Ignore clear errors
          }
          cleanupReaderDom();
        })();
      } else {
        cleanupReaderDom();
      }
    };
  }, [open, continuousMode, facingMode]);

  const countLabel =
    readCount === 1 ? '1 code read' : `${readCount} codes read`;

  const statusBg =
    scanFeedback.state === 'matched'
      ? 'var(--success)'
      : scanFeedback.state === 'already'
        ? 'var(--info)'
        : 'var(--danger)';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="vine-scanner-overlay"
          data-theme="dark"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20 }}
          transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
          className="fixed inset-0 flex flex-col overflow-hidden bg-canvas text-ink"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'var(--canvas)',
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <style>{SCOPED_SCANNER_CSS}</style>

          {/* Immersive Top Bar */}
          <header className="px-4 py-3 flex items-center justify-between gap-2 shrink-0 border-b border-line">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scanner"
              className="inline-flex items-center justify-center min-w-11 min-h-11 rounded-full border border-line text-ink cursor-pointer shrink-0"
              style={{
                backgroundColor: 'var(--surface-elevated)',
                backdropFilter: 'var(--surface-elevated-filter)',
              }}
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>

            <div className="flex-1 min-w-0 flex flex-col items-center text-center">
              <span className="sv-body font-semibold text-ink leading-tight truncate">
                {title}
              </span>
              <span className="sv-micro text-ink-secondary leading-tight truncate">
                {subtitle}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 min-w-11 justify-end">
              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void handleToggleTorch()}
                  aria-label={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
                  aria-pressed={torchOn}
                  className="inline-flex items-center justify-center min-w-11 min-h-11 rounded-full border border-line cursor-pointer"
                  style={{
                    backgroundColor: torchOn
                      ? 'var(--success)'
                      : 'var(--surface-elevated)',
                    color: torchOn ? 'var(--on-accent)' : 'var(--ink)',
                    backdropFilter: 'var(--surface-elevated-filter)',
                  }}
                >
                  {torchOn ? (
                    <FlashlightOff className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <Flashlight className="w-5 h-5" aria-hidden="true" />
                  )}
                </button>
              )}
              {hasMultipleCameras && (
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((m) =>
                      m === 'environment' ? 'user' : 'environment',
                    )
                  }
                  aria-label="Switch camera"
                  className="inline-flex items-center justify-center min-w-11 min-h-11 rounded-full border border-line text-ink cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-elevated)',
                    backdropFilter: 'var(--surface-elevated-filter)',
                  }}
                >
                  <SwitchCamera className="w-5 h-5" aria-hidden="true" />
                </button>
              )}
            </div>
          </header>

          {/* Main Centered Camera Stage */}
          <main className="flex-1 min-h-0 px-4 py-4 flex flex-col items-center justify-center gap-4 overflow-hidden">
            {/* Status Pill */}
            <div
              role="status"
              aria-live="polite"
              className="px-4 py-2 rounded-full inline-flex items-center gap-2.5 max-w-full transition-colors duration-200"
              style={{
                backgroundColor: statusBg,
                color: 'var(--on-accent)',
                boxShadow: 'var(--elev-2)',
              }}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  scanFeedback.state === 'scanning' ? 'animate-pulse' : ''
                }`}
                style={{ backgroundColor: 'var(--on-accent)' }}
                aria-hidden="true"
              />
              <span className="sv-label font-semibold truncate">
                {scanFeedback.state === 'matched'
                  ? 'Match found!'
                  : scanFeedback.state === 'already'
                    ? scanFeedback.detail
                      ? `Already received · ${scanFeedback.detail}`
                      : 'Already received'
                    : isMatching
                      ? 'Checking barcode…'
                      : 'Scanning barcode…'}
              </span>
            </div>

            {/* Rounded Camera Preview with Horizontal Barcode Guide */}
            <div
              className="relative w-full max-w-xl rounded-[var(--r-lg)] overflow-hidden border border-line bg-surface"
              style={{
                height: 'min(62dvh, 460px)',
                minHeight: '260px',
                backgroundColor: 'var(--canvas)',
              }}
            >
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className="w-full h-full object-cover"
                style={{
                  display: mode === 'fallback' ? 'none' : 'block',
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  position: 'relative',
                  zIndex: mode === 'native' ? 2 : 0,
                }}
              />

              <div
                id={READER_ID}
                style={{
                  width: '100%',
                  height: '100%',
                  position: mode === 'fallback' ? 'relative' : 'absolute',
                  inset: mode === 'fallback' ? undefined : 0,
                  zIndex: mode === 'fallback' ? 3 : 0,
                  pointerEvents: mode === 'fallback' ? 'auto' : 'none',
                }}
              />

              {/* Horizontal Barcode Frame Guide + Dimmed Outside Mask */}
              {cameraReady && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
                  style={{ zIndex: 10 }}
                >
                  <div
                    className="relative rounded-[var(--r-md)]"
                    style={{
                      width: '80%',
                      height: '28%',
                      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.52)',
                      border: '1px solid rgba(255, 255, 255, 0.25)',
                    }}
                  >
                    {/* Crisp Corner Brackets */}
                    <span
                      className="absolute -top-0.5 -left-0.5 w-6 h-6 rounded-tl-[var(--r-sm)]"
                      style={{
                        borderTop: '3px solid var(--success)',
                        borderLeft: '3px solid var(--success)',
                      }}
                    />
                    <span
                      className="absolute -top-0.5 -right-0.5 w-6 h-6 rounded-tr-[var(--r-sm)]"
                      style={{
                        borderTop: '3px solid var(--success)',
                        borderRight: '3px solid var(--success)',
                      }}
                    />
                    <span
                      className="absolute -bottom-0.5 -left-0.5 w-6 h-6 rounded-bl-[var(--r-sm)]"
                      style={{
                        borderBottom: '3px solid var(--success)',
                        borderLeft: '3px solid var(--success)',
                      }}
                    />
                    <span
                      className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-br-[var(--r-sm)]"
                      style={{
                        borderBottom: '3px solid var(--success)',
                        borderRight: '3px solid var(--success)',
                      }}
                    />
                    {/* Animated Green Laser Line */}
                    {scanFeedback.state === 'scanning' && (
                      <span className="vine-laser-line" />
                    )}
                  </div>
                </div>
              )}

              {/* Bottom-left Progress Chip */}
              <div
                className="pointer-events-none absolute bottom-3 left-3 px-3 py-1 rounded-full border border-line"
                style={{
                  zIndex: 12,
                  backgroundColor: 'var(--surface-elevated)',
                  backdropFilter: 'var(--surface-elevated-filter)',
                }}
              >
                <span className="sv-micro font-semibold text-ink tabular-nums">
                  {continuousMode ? countLabel : 'Ready'}
                </span>
              </div>

              {!cameraReady && !errorText && (
                <div
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-ink-secondary pointer-events-none"
                  style={{ zIndex: 14, backgroundColor: 'var(--surface)' }}
                >
                  <Camera className="w-8 h-8" aria-hidden="true" />
                  <span className="sv-label">Starting camera…</span>
                </div>
              )}
            </div>

            {errorText && (
              <p role="alert" className="sv-label text-danger m-0 text-center max-w-md">
                {errorText}
              </p>
            )}
          </main>

          {/* Self-Contained Bottom Controls */}
          <footer
            className="px-4 py-3 border-t border-line shrink-0 flex flex-col gap-3"
            style={{ backgroundColor: 'var(--surface)' }}
          >
            {manualOpen && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  unlockVineAudio();
                  const val = manualCode.trim();
                  if (!val) return;
                  setManualCode('');
                  if (continuousMode && onCodeDetected) {
                    onCodeDetected(val);
                  } else {
                    onDetected?.(val);
                  }
                }}
                className="flex flex-col sm:flex-row gap-2 max-w-xl w-full mx-auto"
              >
                <div className="flex-1 min-w-0">
                  <Input
                    type="text"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    placeholder="Type tracking barcode"
                    aria-label="Enter tracking barcode manually"
                    leftIcon={
                      <ScanBarcode className="w-4 h-4" aria-hidden="true" />
                    }
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!manualCode.trim()}
                  className="min-h-11 shrink-0"
                >
                  Match
                </Button>
              </form>
            )}

            <div className="flex items-center justify-between gap-3 max-w-xl w-full mx-auto">
              <button
                type="button"
                onClick={() => setManualOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-line text-ink sv-label font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--canvas)' }}
              >
                <ScanBarcode className="w-4 h-4 text-accent" aria-hidden="true" />
                <span>
                  {manualOpen ? 'Hide input' : 'Type barcode'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 min-h-11 px-5 rounded-full border border-line text-ink sv-label font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--canvas)' }}
              >
                <X className="w-4 h-4" aria-hidden="true" />
                <span>Close</span>
              </button>
            </div>
          </footer>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
