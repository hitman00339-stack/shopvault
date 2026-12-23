import { useEffect, useId, useRef, useState } from 'react';
import { Camera, QrCode, X } from 'lucide-react';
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

/**
 * Lazy-loaded sealed-label scanner. Prefers native BarcodeDetector when available
 * and dynamically imports html5-qrcode only as a fallback when this modal opens.
 */
export function VineScannerModal({
  open,
  onClose,
  onDetected,
}: VineScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastCodeRef = useRef<{ code: string; ts: number }>({ code: '', ts: 0 });
  const containerId = useId().replace(/:/g, '-');
  const [statusText, setStatusText] = useState('Starting camera...');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [mode, setMode] = useState<'native' | 'fallback' | null>(null);

  useEffect(() => {
    if (!open) {
      setErrorText(null);
      setManualCode('');
      setMode(null);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let stopFallback: (() => Promise<void>) | null = null;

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

    const startScanner = async () => {
      setErrorText(null);
      setStatusText('Opening rear camera...');

      const Detector = (
        window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }
      ).BarcodeDetector;

      if (Detector && navigator.mediaDevices?.getUserMedia) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          setMode('native');
          setStatusText('Point camera at the QR code or barcode on the Amazon label.');
          const video = videoRef.current;
          if (video) {
            video.srcObject = stream;
            await video.play();
          }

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
                // Frame read failed silently; keep scanning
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
        } catch {
          // Fall through to html5-qrcode fallback below
          if (stream) {
            stream.getTracks().forEach((t) => t.stop());
            stream = null;
          }
        }
      }

      if (cancelled) return;
      setMode('fallback');
      setStatusText('Loading fallback scanner...');

      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;
        const scanner = new Html5Qrcode(`vine-qr-${containerId}`);
        stopFallback = async () => {
          try {
            if (scanner.isScanning) {
              await scanner.stop();
            }
          } catch {
            // Ignore stop error on unmount
          }
          try {
            scanner.clear();
          } catch {
            // Ignore clear error
          }
        };
        setStatusText('Point camera at the QR code or barcode on the Amazon label.');
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 180 } },
          (decodedText) => {
            emitCode(decodedText);
          },
          () => {
            // Per-frame miss is expected
          },
        );
      } catch (err) {
        if (!cancelled) {
          setErrorText(
            err instanceof Error
              ? err.message
              : 'Camera permission denied or unavailable. Enter the printed code below.',
          );
          setStatusText('Manual fallback ready.');
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (stopFallback) {
        void stopFallback();
      }
    };
  }, [open, containerId, onDetected]);

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Scan Label QR / Barcode"
      variant="modal"
    >
      <div className="flex flex-col gap-4">
        <p className="sv-label text-ink-secondary m-0">{statusText}</p>

        <div className="rounded-[var(--r-lg)] overflow-hidden border border-line bg-canvas relative min-h-60 flex items-center justify-center">
          {mode === 'native' && (
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full max-h-80 object-cover"
            />
          )}
          <div
            id={`vine-qr-${containerId}`}
            className={mode === 'fallback' ? 'w-full' : 'hidden'}
          />
          {!mode && !errorText && (
            <div className="flex flex-col items-center gap-2 p-6 text-ink-secondary">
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
