import { useEffect, useRef, useState } from 'react';
import { Camera, QrCode, X } from 'lucide-react';
import { unlockAudio } from '../../lib/vineBeep';
import { BottomSheet, Button, Input } from '../ui';

export interface VineScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetected: (code: string) => void;
}

interface NativeBarcodeDetector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (opts?: {
  formats?: string[];
}) => NativeBarcodeDetector;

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
 * Lazy-loaded sealed-label scanner using native BarcodeDetector (with always-mounted
 * visible video) or lower-level Html5Qrcode fallback after modal layout stabilizes.
 */
export function VineScannerModal({
  open,
  onClose,
  onDetected,
}: VineScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const readerWrapRef = useRef<HTMLDivElement>(null);
  const lastCodeRef = useRef<{ code: string; ts: number }>({ code: '', ts: 0 });
  const [statusText, setStatusText] = useState('Starting camera...');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [mode, setMode] = useState<'native' | 'fallback' | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  useEffect(() => {
    if (!open) {
      setErrorText(null);
      setManualCode('');
      setMode(null);
      setCameraReady(false);
      return;
    }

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
      const now = Date.now();
      if (
        lastCodeRef.current.code === code &&
        now - lastCodeRef.current.ts < 3000
      ) {
        return;
      }
      lastCodeRef.current = { code, ts: now };
      onDetected(code);
    };

    const cleanupReaderDom = () => {
      const el = document.getElementById(QR_READER_ID);
      if (el) {
        stopAllMediaTracks(el);
        el.innerHTML = '';
      }
    };

    const startHtml5Fallback = async () => {
      if (cancelled) return;
      setMode('fallback');
      setStatusText('Opening rear camera...');

      const readerEl = document.getElementById(QR_READER_ID);
      if (!readerEl) return;

      // Wait briefly if modal transform/layout hasn't yielded non-zero width yet
      if (readerEl.clientWidth === 0) {
        retryTimer = window.setTimeout(() => {
          void startHtml5Fallback();
        }, 100);
        return;
      }

      try {
        cleanupReaderDom();
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;

        const scanner = new Html5Qrcode(QR_READER_ID, { verbose: false });
        activeHtml5Scanner = scanner;

        const boxW = Math.min(240, Math.max(160, Math.floor(readerEl.clientWidth * 0.72)));
        const boxH = Math.min(180, Math.max(130, Math.floor(boxW * 0.72)));

        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: boxW, height: boxH },
          },
          (decodedText) => {
            emitCode(decodedText);
          },
          () => {
            // Per-frame miss is expected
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

        // Harden injected <video> element for iOS Safari & Chrome Android sizing
        const injectedVideo = readerEl.querySelector('video');
        if (injectedVideo) {
          hardenVideoElement(injectedVideo);
          void injectedVideo.play().catch(() => {});
        }

        setCameraReady(true);
        setStatusText('Point camera at the QR code or barcode on the Amazon label.');
      } catch (err) {
        if (!cancelled) {
          setCameraReady(false);
          setErrorText(
            err instanceof Error
              ? err.message
              : 'Camera permission denied or unavailable. Enter the printed code below.',
          );
          setStatusText('Manual fallback ready.');
        }
      }
    };

    const startScanner = async () => {
      if (cancelled) return;
      setErrorText(null);
      setCameraReady(false);
      setStatusText('Opening rear camera...');

      const Detector = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
      ).BarcodeDetector;

      // Prefer native BarcodeDetector when available AND video ref is mounted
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
            setCameraReady(true);
            setStatusText('Point camera at the QR code or barcode on the Amazon label.');

            let detector: NativeBarcodeDetector;
            try {
              detector = new Detector({
                formats: [
                  'qr_code',
                  'data_matrix',
                  'code_128',
                  'code_39',
                  'ean_13',
                  'ean_8',
                  'itf',
                  'pdf417',
                ],
              });
            } catch {
              detector = new Detector();
            }

            const scanLoop = async () => {
              if (cancelled) return;
              const vid = videoRef.current;
              if (vid && vid.readyState >= 2) {
                try {
                  const results = await detector.detect(vid);
                  const hit = results.find((r) => r.rawValue?.trim());
                  if (hit?.rawValue) {
                    emitCode(hit.rawValue);
                    return;
                  }
                } catch {
                  // Ignore transient frame read errors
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

    // Wait for modal open animation/layout before measuring clientWidth & starting camera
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
            // Ignore stop errors on unmount
          }
          try {
            scannerToStop.clear();
          } catch {
            // Ignore clear errors on unmount
          }
          cleanupReaderDom();
        })();
      } else {
        cleanupReaderDom();
      }
    };
  }, [open, onDetected]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Scan Label QR / Barcode"
      variant="modal"
    >
      <style>{SCOPED_VIDEO_CSS}</style>
      <div className="flex flex-col gap-4">
        <p className="sv-label text-ink-secondary m-0">{statusText}</p>

        {/* Non-clipped camera stage always rendered with explicit width/minHeight while open */}
        <div
          ref={readerWrapRef}
          className="relative w-full rounded-[var(--r-lg)] border border-line bg-canvas"
          style={{ minHeight: '280px', zIndex: 20 }}
        >
          {/* Native BarcodeDetector video surface (kept mounted visibly; zero display:none) */}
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

          {/* Lower-level Html5Qrcode mount container (always rendered with non-zero box) */}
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

        <form
          onSubmit={(e) => {
            e.preventDefault();
            unlockAudio();
            if (manualCode.trim()) {
              onDetected(manualCode.trim());
            }
          }}
          className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-line"
        >
          <div className="flex-1 min-w-0">
            <Input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Or enter Order last-4 / AMWB / scan code"
              aria-label="Enter printed code manually"
              leftIcon={<QrCode className="w-4 h-4" aria-hidden="true" />}
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            disabled={!manualCode.trim()}
            className="shrink-0"
          >
            Match Code
          </Button>
        </form>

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
