import { useEffect, useRef, useState } from 'react';
import { Camera, Flashlight, FlashlightOff, ScanBarcode, X } from 'lucide-react';
import { unlockAudio } from '../../lib/vineBeep';
import { BottomSheet, Button, Chip, Input } from '../ui';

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
  readCount?: number;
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

const QR_READER_ID = 'vine-qr-reader';

const SCOPED_VIDEO_CSS = `
#${QR_READER_ID} {
  width: 100% !important;
  min-height: 280px;
  position: relative;
}
#${QR_READER_ID} > div,
#${QR_READER_ID}__scan_region {
  width: 100% !important;
  min-height: 280px !important;
  position: relative;
}
#${QR_READER_ID} video {
  width: 100% !important;
  height: 100% !important;
  min-height: 280px !important;
  object-fit: cover !important;
  border-radius: 12px !important;
  display: block !important;
}
#${QR_READER_ID} img[alt="Info icon"],
#${QR_READER_ID}__dashboard {
  display: none !important;
}
`;

function stopAllMediaTracks(container: HTMLElement | null): void {
  if (!container) return;
  const videos = container.querySelectorAll('video');
  videos.forEach((video) => {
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
    // Ignore capability probe failures
  }
  return false;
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
  video.style.minHeight = '280px';
  video.style.objectFit = 'cover';
  video.style.borderRadius = '12px';
  video.style.display = 'block';
}

/**
 * Lazy-loaded continuous barcode-only shipping label scanner.
 * Keeps camera running across failed reads in continuousMode with zero fail UI.
 */
export function VineScannerModal({
  open,
  onClose,
  continuousMode = true,
  readCount = 0,
  scanFeedback = { state: 'scanning' },
  onCodeDetected,
  onDetected,
}: VineScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const readerWrapRef = useRef<HTMLDivElement>(null);
  const seenCodesRef = useRef<Map<string, number>>(new Map());
  const activeTrackRef = useRef<MediaStreamTrack | null>(null);
  const feedbackStateRef = useRef<VineScanFeedback['state']>(scanFeedback.state);
  const callbackRef = useRef<{
    onCodeDetected?: (code: string) => void;
    onDetected?: (code: string) => void;
  }>({ onCodeDetected, onDetected });

  useEffect(() => {
    feedbackStateRef.current = scanFeedback.state;
  }, [scanFeedback.state]);

  const [errorText, setErrorText] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [mode, setMode] = useState<'native' | 'fallback' | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  useEffect(() => {
    callbackRef.current = { onCodeDetected, onDetected };
  }, [onCodeDetected, onDetected]);

  const handleToggleTorch = async () => {
    const track =
      activeTrackRef.current ??
      getActiveVideoTrack(videoRef.current, document.getElementById(QR_READER_ID));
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
      activeTrackRef.current = null;
      seenCodesRef.current.clear();
      return;
    }

    seenCodesRef.current.clear();
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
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
      // Pause emitting once a match / already-received hold state is active
      if (feedbackStateRef.current !== 'scanning') return;
      const key = code.toLowerCase();
      const now = Date.now();
      const prevTs = seenCodesRef.current.get(key);
      // Client 3s dedupe per code so silent misses can retry later if needed
      if (prevTs !== undefined && now - prevTs < 3000) {
        return;
      }
      seenCodesRef.current.set(key, now);

      if (continuousMode && callbackRef.current.onCodeDetected) {
        callbackRef.current.onCodeDetected(code);
      } else {
        callbackRef.current.onDetected?.(code);
      }
    };

    const cleanupReaderDom = () => {
      const el = document.getElementById(QR_READER_ID);
      if (el) {
        stopAllMediaTracks(el);
        el.innerHTML = '';
      }
    };

    const probeTorch = (track: MediaStreamTrack | null) => {
      activeTrackRef.current = track;
      setTorchSupported(trackSupportsTorch(track));
    };

    const startHtml5Fallback = async () => {
      if (cancelled) return;
      setMode('fallback');

      const readerEl = document.getElementById(QR_READER_ID);
      if (!readerEl) return;

      if (readerEl.clientWidth === 0) {
        retryTimer = window.setTimeout(() => {
          void startHtml5Fallback();
        }, 100);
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

        const scanner = new Html5Qrcode(QR_READER_ID, {
          verbose: false,
          formatsToSupport,
        });
        activeHtml5Scanner = scanner;

        const boxW = Math.min(300, Math.max(200, Math.floor(readerEl.clientWidth * 0.85)));
        const boxH = Math.min(140, Math.max(96, Math.floor(boxW * 0.45)));

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 12,
            qrbox: { width: boxW, height: boxH },
          },
          (decodedText) => {
            emitCode(decodedText);
          },
          () => {
            // Silent per-frame miss during continuous scan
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

        setCameraReady(true);
      } catch (err) {
        if (!cancelled) {
          setCameraReady(false);
          setManualOpen(true);
          setErrorText(
            err instanceof Error
              ? err.message
              : 'Camera permission denied or unavailable. Enter a code below.',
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
          setMode('native');
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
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
            setCameraReady(true);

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
                // Keep explicit barcode allowlist
              }
            }

            if (activeFormats.length === 0) {
              throw new Error('No supported 1D barcode formats in BarcodeDetector');
            }

            const detector = new Detector({ formats: activeFormats });

            const scanLoop = async () => {
              if (cancelled) return;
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
                  // Silent frame read failure
                }
              }
              rafId = window.requestAnimationFrame(() => {
                void scanLoop();
              });
            };
            rafId = window.requestAnimationFrame(() => {
              void scanLoop();
            });
            return;
          }
        } catch {
          if (stream) {
            stream.getTracks().forEach((t) => t.stop());
            stream = null;
          }
          // Fall through cleanly to Html5Qrcode fallback
        }
      }

      await startHtml5Fallback();
    };

    rafId = window.requestAnimationFrame(() => {
      initTimer = window.setTimeout(() => {
        void startScanner();
      }, 120);
    });

    return () => {
      cancelled = true;
      if (initTimer !== undefined) window.clearTimeout(initTimer);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      if (rafId) window.cancelAnimationFrame(rafId);

      if (stream) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore stop error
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
            // Ignore stop error on unmount
          }
          try {
            scannerToStop.clear();
          } catch {
            // Ignore clear error on unmount
          }
          cleanupReaderDom();
        })();
      } else {
        cleanupReaderDom();
      }
    };
  }, [open, continuousMode]);

  const countLabel =
    readCount === 1 ? '1 code read' : `${readCount} codes read`;

  const statusBg =
    scanFeedback.state === 'matched'
      ? 'var(--success)'
      : scanFeedback.state === 'already'
        ? 'var(--info)'
        : 'var(--danger)';

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Scan Barcode"
      variant="modal"
    >
      <style>{SCOPED_VIDEO_CSS}</style>
      <div className="flex flex-col gap-3">
        {/* BIG RED -> GREEN / BLUE Status Bar */}
        <div
          role="status"
          aria-live="polite"
          className="w-full rounded-[var(--r-md)] px-4 py-3 flex items-center gap-3 transition-colors duration-200"
          style={{ backgroundColor: statusBg, color: 'var(--on-accent)' }}
        >
          <span
            className={`w-3 h-3 rounded-full shrink-0 ${
              scanFeedback.state === 'scanning' ? 'animate-pulse' : ''
            }`}
            style={{ backgroundColor: 'var(--on-accent)' }}
            aria-hidden="true"
          />
          <div className="flex-1 min-w-0 flex flex-col">
            <span className="sv-body font-semibold leading-snug line-clamp-2">
              {scanFeedback.state === 'matched'
                ? `Matched ✓ ${scanFeedback.title || ''}`.trim()
                : scanFeedback.state === 'already'
                  ? scanFeedback.detail
                    ? `Already received on ${scanFeedback.detail}`
                    : 'Already received'
                  : 'Scanning barcode…'}
            </span>
            {scanFeedback.state === 'scanning' && scanFeedback.hasMiss && (
              <span className="sv-micro opacity-90">
                No match yet — keep scanning
              </span>
            )}
            {scanFeedback.state === 'already' && scanFeedback.title && (
              <span className="sv-micro opacity-90 truncate">
                {scanFeedback.title}
              </span>
            )}
          </div>
        </div>

        {/* Progress chip + Torch toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Chip tone={readCount > 0 ? 'info' : 'neutral'}>
            {continuousMode ? countLabel : 'Ready to scan'}
          </Chip>

          {torchSupported && (
            <Button
              type="button"
              variant={torchOn ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => void handleToggleTorch()}
              aria-label={torchOn ? 'Turn flashlight off' : 'Turn flashlight on'}
              leftIcon={
                torchOn ? (
                  <FlashlightOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Flashlight className="w-4 h-4" aria-hidden="true" />
                )
              }
            >
              {torchOn ? 'Light On' : 'Light'}
            </Button>
          )}
        </div>

        {/* Non-clipped camera stage always rendered with explicit width/minHeight while open */}
        <div
          ref={readerWrapRef}
          className="relative w-full rounded-[var(--r-lg)] border border-line bg-canvas"
          style={{ minHeight: '280px', zIndex: 20 }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full rounded-[var(--r-md)] object-cover"
            style={{
              display: mode === 'fallback' ? 'none' : 'block',
              width: '100%',
              height: '280px',
              minHeight: '280px',
              objectFit: 'cover',
              borderRadius: '12px',
              position: 'relative',
              zIndex: mode === 'native' ? 2 : 0,
            }}
          />

          <div
            id={QR_READER_ID}
            style={{
              width: '100%',
              minHeight: '280px',
              position: mode === 'fallback' ? 'relative' : 'absolute',
              inset: mode === 'fallback' ? undefined : 0,
              zIndex: mode === 'fallback' ? 3 : 0,
              pointerEvents: mode === 'fallback' ? 'auto' : 'none',
            }}
          />

          {!cameraReady && !errorText && (
            <div
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-ink-secondary pointer-events-none"
              style={{ zIndex: 4 }}
            >
              <Camera className="w-8 h-8" aria-hidden="true" />
              <span className="sv-label">Initializing camera...</span>
            </div>
          )}
        </div>

        {errorText && (
          <p role="alert" className="sv-label text-danger m-0">
            {errorText}
          </p>
        )}

        {/* Optional manual barcode entry fallback (still verified by server match) */}
        <div className="flex items-center justify-start pt-1">
          <button
            type="button"
            onClick={() => setManualOpen((v) => !v)}
            className="sv-label font-medium text-accent border-0 bg-transparent px-1 min-h-11 inline-flex items-center cursor-pointer"
          >
            {manualOpen ? 'Hide manual input' : 'Type barcode manually'}
          </button>
        </div>

        {manualOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              unlockAudio();
              const val = manualCode.trim();
              if (!val) return;
              setManualCode('');
              if (continuousMode && onCodeDetected) {
                onCodeDetected(val);
              } else {
                onDetected?.(val);
              }
            }}
            className="flex flex-col sm:flex-row gap-2 pt-1 border-t border-line"
          >
            <div className="flex-1 min-w-0">
              <Input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Tracking ID / Barcode"
                aria-label="Enter tracking barcode manually"
                leftIcon={<ScanBarcode className="w-4 h-4" aria-hidden="true" />}
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              disabled={!manualCode.trim()}
              className="shrink-0"
            >
              Match
            </Button>
          </form>
        )}

        <Button
          type="button"
          variant="ghost"
          leftIcon={<X className="w-4 h-4" aria-hidden="true" />}
          onClick={onClose}
        >
          Close Scanner
        </Button>
      </div>
    </BottomSheet>
  );
}
