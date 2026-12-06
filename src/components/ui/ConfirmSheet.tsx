import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import { Button } from './Button';

export interface ConfirmSheetProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  targetLabel: string;
  consequence: string;
  confirmLabel: string;
}

export function ConfirmSheet({
  open,
  onClose,
  onConfirm,
  title,
  targetLabel,
  consequence,
  confirmLabel,
}: ConfirmSheetProps) {
  const [step, setStep] = useState<1 | 2>(1);

  useEffect(() => {
    if (!open) {
      setStep(1);
    }
  }, [open]);

  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <AlertTriangle
            className="w-5 h-5 text-danger shrink-0 mt-1"
            aria-hidden="true"
          />
          <div className="flex flex-col gap-1">
            <span className="sv-body font-medium text-ink">{targetLabel}</span>
            <p className="sv-body text-ink-secondary m-0">{consequence}</p>
          </div>
        </div>

        {step === 1 ? (
          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <Button variant="secondary" fullWidth onClick={onClose}>
              Cancel
            </Button>
            <Button variant="danger" fullWidth onClick={() => setStep(2)}>
              Continue
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-3 pt-2">
            <p className="sv-label text-danger m-0">
              Step 2 of 2: Confirm this irreversible administrative action.
            </p>
            <div className="flex flex-col sm:flex-row items-center gap-3">
              <Button variant="secondary" fullWidth onClick={() => setStep(1)}>
                Go back
              </Button>
              <Button
                variant="danger"
                fullWidth
                onClick={() => {
                  onConfirm();
                  onClose();
                }}
              >
                {confirmLabel}
              </Button>
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
