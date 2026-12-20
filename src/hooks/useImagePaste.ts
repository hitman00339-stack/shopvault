import { useEffect, useRef, type RefObject } from 'react';

export const ALLOWED_IMAGE_MIME_TYPES = new Set<string>([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

export function isAllowedImageMime(mimeType: string): boolean {
  return ALLOWED_IMAGE_MIME_TYPES.has(mimeType.toLowerCase().trim());
}

export interface UseImagePasteOptions {
  /** Attach listener only when true (defaults to true). */
  enabled?: boolean;
  /** Optional container ref to scope paste events; defaults to document. */
  containerRef?: RefObject<HTMLElement | null>;
}

const MIME_EXTENSION_MAP: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/tiff': 'tiff',
  'image/svg+xml': 'svg',
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea') return true;
  if (tag === 'input') {
    const inputType = (target as HTMLInputElement).type.toLowerCase();
    return inputType !== 'file';
  }
  return false;
}

function getExtensionFromMime(mimeType: string): string {
  const clean = mimeType.toLowerCase().trim();
  if (MIME_EXTENSION_MAP[clean]) return MIME_EXTENSION_MAP[clean];
  const sub = clean.split('/')[1] ?? 'png';
  return sub.replace(/[^a-z0-9]/g, '') || 'png';
}

function normalizePastedImageFile(file: File, mimeHint?: string): File {
  const resolvedType = (file.type || mimeHint || 'image/png').toLowerCase();
  if (file.name && file.name !== 'image.png' && file.name.includes('.')) {
    return file.type
      ? file
      : new File([file], file.name, { type: resolvedType });
  }
  const ext = getExtensionFromMime(resolvedType);
  return new File([file], `pasted-screenshot-${Date.now()}.${ext}`, {
    type: resolvedType,
  });
}

function extractFirstImageFile(clipboardData: DataTransfer | null): File | null {
  if (!clipboardData) return null;

  const items = clipboardData.items;
  if (items && items.length > 0) {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || !item.type || !item.type.toLowerCase().startsWith('image/')) {
        continue;
      }
      const rawFile = item.getAsFile();
      if (rawFile) {
        return normalizePastedImageFile(rawFile, item.type);
      }
    }
  }

  const files = clipboardData.files;
  if (files && files.length > 0) {
    for (let i = 0; i < files.length; i += 1) {
      const file = files[i];
      if (!file || !file.type || !file.type.toLowerCase().startsWith('image/')) {
        continue;
      }
      return normalizePastedImageFile(file, file.type);
    }
  }

  return null;
}

/**
 * Listens for clipboard paste events (Ctrl+V / Cmd+V / mobile paste) and passes
 * the first pasted image File to `onPasteFile`.
 * Ignores text-only pastes and pastes while typing inside editable fields.
 */
export function useImagePaste(
  onPasteFile: (file: File) => void,
  options?: UseImagePasteOptions,
): void {
  const enabled = options?.enabled ?? true;
  const containerRef = options?.containerRef;
  const callbackRef = useRef(onPasteFile);
  callbackRef.current = onPasteFile;

  useEffect(() => {
    if (!enabled) return;

    const target: Document | HTMLElement = containerRef?.current ?? document;

    const handlePaste = (event: Event) => {
      const pasteEvent = event as ClipboardEvent;
      if (isEditableTarget(pasteEvent.target)) return;

      const imageFile = extractFirstImageFile(pasteEvent.clipboardData);
      if (!imageFile) return;

      pasteEvent.preventDefault();
      callbackRef.current(imageFile);
    };

    target.addEventListener('paste', handlePaste);
    return () => {
      target.removeEventListener('paste', handlePaste);
    };
  }, [enabled, containerRef]);
}
