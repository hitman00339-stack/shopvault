import {
  useId,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';

export interface OtpInputProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  error?: string;
  disabled?: boolean;
  length?: number;
}

export function OtpInput({
  value,
  onChange,
  label = 'Verification code',
  error,
  disabled = false,
  length = 6,
}: OtpInputProps) {
  const groupId = useId();
  const errorId = `${groupId}-error`;
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const digits = Array.from({ length }, (_, idx) => value[idx] ?? '');

  const focusBox = (index: number) => {
    const clamped = Math.max(0, Math.min(length - 1, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  };

  const commitDigits = (next: string[]) => {
    onChange(next.join('').slice(0, length));
  };

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      commitDigits(next);
      return;
    }

    const next = [...digits];
    const chars = cleaned.split('');
    let cursor = index;
    for (const ch of chars) {
      if (cursor >= length) break;
      next[cursor] = ch;
      cursor += 1;
    }
    commitDigits(next);

    if (cursor < length) {
      focusBox(cursor);
    } else {
      focusBox(length - 1);
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const next = [...digits];
      if (next[index]) {
        next[index] = '';
        commitDigits(next);
      } else if (index > 0) {
        next[index - 1] = '';
        commitDigits(next);
        focusBox(index - 1);
      }
      return;
    }

    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      focusBox(index - 1);
      return;
    }

    if (e.key === 'ArrowRight' && index < length - 1) {
      e.preventDefault();
      focusBox(index + 1);
    }
  };

  const handlePaste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '');
    if (!pasted) return;
    e.preventDefault();

    const startIndex = pasted.length >= length ? 0 : index;
    const next = [...digits];
    let cursor = startIndex;
    for (const ch of pasted.split('')) {
      if (cursor >= length) break;
      next[cursor] = ch;
      cursor += 1;
    }
    commitDigits(next);
    focusBox(Math.min(cursor, length - 1));
  };

  return (
    <div className="sv-field">
      {label && (
        <span id={groupId} className="sv-field-label">
          {label}
        </span>
      )}
      <div
        role="group"
        aria-labelledby={label ? groupId : undefined}
        aria-describedby={error ? errorId : undefined}
        className="sv-otp-grid"
      >
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => {
              inputRefs.current[index] = el;
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={length}
            autoComplete={index === 0 ? 'one-time-code' : 'off'}
            aria-label={`Digit ${index + 1} of ${length}`}
            aria-invalid={error ? true : undefined}
            value={digit}
            disabled={disabled}
            onChange={(e) => handleDigitChange(index, e.target.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
            onPaste={(e) => handlePaste(index, e)}
            onFocus={(e) => e.currentTarget.select()}
            className={`sv-otp-box ${digit ? 'sv-otp-box--filled' : ''} ${
              error ? 'sv-otp-box--error' : ''
            }`.trim()}
          />
        ))}
      </div>
      {error && (
        <span id={errorId} className="sv-field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
