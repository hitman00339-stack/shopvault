import type { VineExpectedItem } from './vineHubApi';

export interface CompressedPhoto {
  file: File;
  previewUrl: string;
}

export interface ShareParcelResult {
  status: 'shared' | 'aborted' | 'unsupported' | 'error';
  mode?: 'files' | 'text';
  message?: string;
}

const DEFAULT_MAX_DIM = 1080;
const DEFAULT_JPEG_QUALITY = 0.8;

function readCssToken(name: string, fallbackKeyword: string): string {
  if (typeof window === 'undefined' || !document.documentElement) {
    return fallbackKeyword;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallbackKeyword;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image could not be loaded.'));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Canvas export failed.'));
        }
      },
      mimeType,
      quality,
    );
  });
}

export function buildSafeFileSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'parcel';
}

export async function compressCapturedPhoto(
  inputFile: File,
  maxDim = DEFAULT_MAX_DIM,
  quality = DEFAULT_JPEG_QUALITY,
): Promise<CompressedPhoto> {
  let source: CanvasImageSource;
  let width = 0;
  let height = 0;
  let cleanup: () => void = () => {};

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(inputFile);
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
      cleanup = () => bitmap.close();
    } catch {
      const tempUrl = URL.createObjectURL(inputFile);
      const img = await loadHtmlImage(tempUrl);
      source = img;
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      cleanup = () => URL.revokeObjectURL(tempUrl);
    }
  } else {
    const tempUrl = URL.createObjectURL(inputFile);
    const img = await loadHtmlImage(tempUrl);
    source = img;
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
    cleanup = () => URL.revokeObjectURL(tempUrl);
  }

  try {
    if (width <= 0 || height <= 0) {
      throw new Error('Could not read photo dimensions.');
    }
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas is unavailable in this browser.');
    }
    ctx.drawImage(source, 0, 0, targetW, targetH);

    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    const baseName = buildSafeFileSlug(
      inputFile.name.replace(/\.[^.]+$/, '') || 'product-photo',
    );
    const file = new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
    const previewUrl = URL.createObjectURL(file);
    return { file, previewUrl };
  } finally {
    cleanup();
  }
}

/**
 * Minimal share text: Product Name + Order Number only.
 */
export function formatParcelShareText(item: VineExpectedItem): string {
  const lines: string[] = [];
  const productName = (item.productTitle ?? '').trim();
  const orderNumber = (item.orderNumber ?? '').trim();
  if (productName) lines.push(`Product: ${productName}`);
  if (orderNumber) lines.push(`Order Number: ${orderNumber}`);
  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }

  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.left = '0';
  textarea.style.top = '0';
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export async function shareParcelViaWebShare(params: {
  title: string;
  text: string;
  capturedFile?: File | null;
}): Promise<ShareParcelResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return {
      status: 'unsupported',
      message: 'Native share is not supported here. Use Copy Details or Share Card.',
    };
  }

  // Camera-clicked photo ONLY — never fetch or attach Amazon listing thumbnails
  const files: File[] = params.capturedFile ? [params.capturedFile] : [];

  const canShareFiles =
    files.length > 0 &&
    typeof navigator.canShare === 'function' &&
    (() => {
      try {
        return navigator.canShare({ files });
      } catch {
        return false;
      }
    })();

  try {
    if (canShareFiles) {
      await navigator.share({
        title: params.title,
        text: params.text,
        files,
      });
      return { status: 'shared', mode: 'files' };
    }

    await navigator.share({
      title: params.title,
      text: params.text,
    });
    return { status: 'shared', mode: 'text' };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'aborted' };
    }
    if (err instanceof Error && err.name === 'AbortError') {
      return { status: 'aborted' };
    }
    return {
      status: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'Could not open share sheet. Use Copy Details or Download Share Card.',
    };
  }
}

export async function copyBlobAsPngToClipboard(blob: Blob): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    return false;
  }

  let pngBlob: Blob;
  if (blob.type === 'image/png') {
    pngBlob = blob;
  } else {
    const tempUrl = URL.createObjectURL(blob);
    try {
      const img = await loadHtmlImage(tempUrl);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.drawImage(img, 0, 0);
      pngBlob = await canvasToBlob(canvas, 'image/png');
    } catch {
      return false;
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  try {
    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': pngBlob }),
    ]);
    return true;
  } catch {
    return false;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      if (lines.length === maxLines - 1) {
        let tail = words.slice(i).join(' ');
        while (tail.length > 1 && ctx.measureText(`${tail}…`).width > maxWidth) {
          tail = tail.slice(0, -1).trimEnd();
        }
        lines.push(`${tail}…`);
        return lines;
      }
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (iw <= 0 || ih <= 0) return;

  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;

  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.clip();
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  ctx.restore();
}

/**
 * Minimal PNG share card: camera-clicked photo (optional) + Product Name + Order Number only.
 */
export async function renderParcelShareCardBlob(
  item: VineExpectedItem,
  opts: { capturedPreviewUrl?: string | null } = {},
): Promise<Blob> {
  const canvasBg = readCssToken('--canvas', 'whitesmoke');
  const surfaceBg = readCssToken('--surface', 'white');
  const ink = readCssToken('--ink', 'black');
  const inkSecondary = readCssToken('--ink-secondary', 'dimgray');
  const lineColor = readCssToken('--line', 'lightgray');
  const fontSans = readCssToken('--font-sans', 'sans-serif');

  let capturedImg: HTMLImageElement | null = null;
  if (opts.capturedPreviewUrl) {
    try {
      capturedImg = await loadHtmlImage(opts.capturedPreviewUrl);
    } catch {
      capturedImg = null;
    }
  }

  const width = 1080;
  const outerPad = 48;
  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = width - outerPad * 2;
  const innerPad = 40;
  const contentW = cardW - innerPad * 2;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) {
    throw new Error('Canvas is unavailable in this browser.');
  }

  mctx.font = `700 34px ${fontSans}`;
  const titleLines = wrapCanvasLines(
    mctx,
    (item.productTitle ?? '').trim() || 'Product',
    contentW,
    4,
  );

  const orderNumber = (item.orderNumber ?? '').trim();
  const photoBoxH = capturedImg ? 520 : 0;
  const titleH = titleLines.length * 44;
  const orderH = orderNumber ? 64 : 0;
  const cardH =
    innerPad +
    (photoBoxH > 0 ? photoBoxH + 32 : 0) +
    titleH +
    (orderH > 0 ? 24 + orderH : 0) +
    innerPad;
  const height = cardH + outerPad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas is unavailable in this browser.');
  }

  ctx.fillStyle = canvasBg;
  ctx.fillRect(0, 0, width, height);

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = surfaceBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = lineColor;
  ctx.stroke();

  let cursorY = cardY + innerPad;
  const contentX = cardX + innerPad;

  if (capturedImg && photoBoxH > 0) {
    drawImageCover(ctx, capturedImg, contentX, cursorY, contentW, photoBoxH, 20);
    cursorY += photoBoxH + 32;
  }

  ctx.font = `700 34px ${fontSans}`;
  ctx.fillStyle = ink;
  ctx.textBaseline = 'top';
  for (const line of titleLines) {
    ctx.fillText(line, contentX, cursorY);
    cursorY += 44;
  }

  if (orderNumber) {
    cursorY += 24;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(contentX, cursorY);
    ctx.lineTo(contentX + contentW, cursorY);
    ctx.stroke();
    cursorY += 22;

    ctx.font = `600 22px ${fontSans}`;
    ctx.fillStyle = inkSecondary;
    ctx.fillText('Order Number', contentX, cursorY + 4);

    ctx.font = `700 28px ${fontSans}`;
    ctx.fillStyle = ink;
    ctx.fillText(orderNumber, contentX + 180, cursorY);
  }

  return canvasToBlob(canvas, 'image/png');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
