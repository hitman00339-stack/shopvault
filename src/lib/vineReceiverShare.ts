import type { VineExpectedItem } from './vineHubApi';

export interface CompressedPhoto {
  file: File;
  previewUrl: string;
}

export interface ParcelShareOptions {
  receiverName?: string | null;
  claimed?: boolean;
  receivedAtIso?: string | null;
}

export interface ShareParcelResult {
  status: 'shared' | 'aborted' | 'unsupported' | 'error';
  mode?: 'files' | 'text';
  message?: string;
}

const DEFAULT_MAX_DIM = 1080;
const DEFAULT_JPEG_QUALITY = 0.8;
const IMAGE_FETCH_TIMEOUT_MS = 3500;

function formatShareTimestamp(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function readCssToken(name: string, fallbackKeyword: string): string {
  if (typeof window === 'undefined' || !document.documentElement) {
    return fallbackKeyword;
  }
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallbackKeyword;
}

function loadHtmlImage(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) {
      img.crossOrigin = crossOrigin;
    }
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

export function collectParcelOrderIds(item: VineExpectedItem): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: string | null | undefined) => {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return;
    const key = trimmed.toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };

  push(item.orderNumber);
  if (item.linkedOrderNumbers) {
    for (const part of item.linkedOrderNumbers.split(/[,|\n;]+/)) {
      push(part);
    }
  }
  for (const bi of item.bundledItems ?? []) {
    push(bi.orderNumber);
  }
  return out;
}

export function collectParcelProductTitles(item: VineExpectedItem): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw: string | null | undefined) => {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };

  push(item.productTitle);
  for (const bi of item.bundledItems ?? []) {
    push(bi.productTitle);
  }
  return out;
}

export function formatParcelShareText(
  item: VineExpectedItem,
  opts: ParcelShareOptions = {},
): string {
  const isClaimed =
    Boolean(opts.claimed) ||
    item.status === 'RECEIVED' ||
    item.status === 'SENT' ||
    item.status === 'COMPLETED' ||
    item.status === 'HANDED_OVER';
  const titles = collectParcelProductTitles(item);
  const orderIds = collectParcelOrderIds(item);
  const receiverLabel = (
    opts.receiverName ||
    item.receivedByReceiverName ||
    ''
  ).trim();
  const receivedTime = formatShareTimestamp(
    opts.receivedAtIso ?? item.receivedAt,
  );
  const qty = item.available ?? 1;

  const lines: string[] = [
    isClaimed ? '🟢 Parcel Received' : '📦 Parcel Matched — Pending Claim',
  ];

  if (titles.length === 1) {
    lines.push(`Product: ${titles[0]}`);
  } else if (titles.length > 1) {
    lines.push(`Products (${titles.length}):`);
    titles.forEach((title, idx) => {
      lines.push(`${idx + 1}. ${title}`);
    });
  }

  if (orderIds.length > 0) {
    lines.push(`Order ID: ${orderIds.join(', ')}`);
  }
  if (item.trackingId?.trim()) {
    lines.push(`Tracking ID: ${item.trackingId.trim()}`);
  }
  lines.push(`Qty: ${qty}`);
  if (item.orderDate?.trim()) {
    lines.push(`Ordered: ${item.orderDate.trim()}`);
  }
  if (item.expectedDate?.trim()) {
    lines.push(`Delivery: ${item.expectedDate.trim()}`);
  }
  if (receiverLabel) {
    lines.push(`Receiver: ${receiverLabel}`);
  }
  if (isClaimed && receivedTime) {
    lines.push(`Received At: ${receivedTime}`);
  }
  lines.push(`Status: ${isClaimed ? 'Received' : 'Pending Claim'}`);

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

export async function fetchImageFileCors(
  url: string | null | undefined,
  filename = 'amazon-product.jpg',
): Promise<File | null> {
  const cleanUrl = String(url ?? '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return null;

  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(),
    IMAGE_FETCH_TIMEOUT_MS,
  );
  try {
    const res = await fetch(cleanUrl, {
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) return null;
    const ext =
      blob.type === 'image/png'
        ? 'png'
        : blob.type === 'image/webp'
          ? 'webp'
          : 'jpg';
    const base = buildSafeFileSlug(filename.replace(/\.[^.]+$/, ''));
    return new File([blob], `${base}.${ext}`, {
      type: blob.type,
      lastModified: Date.now(),
    });
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function shareParcelViaWebShare(params: {
  title: string;
  text: string;
  capturedFile?: File | null;
  amazonImageUrl?: string | null;
}): Promise<ShareParcelResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return {
      status: 'unsupported',
      message: 'Native share is not supported here. Use Copy Details or Share Card.',
    };
  }

  const files: File[] = [];
  if (params.capturedFile) {
    files.push(params.capturedFile);
  }
  if (params.amazonImageUrl) {
    const amazonFile = await fetchImageFileCors(
      params.amazonImageUrl,
      'amazon-reference',
    );
    if (amazonFile) {
      files.push(amazonFile);
    }
  }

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

export async function renderParcelShareCardBlob(
  item: VineExpectedItem,
  opts: ParcelShareOptions & { capturedPreviewUrl?: string | null } = {},
): Promise<Blob> {
  const canvasBg = readCssToken('--canvas', 'whitesmoke');
  const surfaceBg = readCssToken('--surface', 'white');
  const ink = readCssToken('--ink', 'black');
  const inkSecondary = readCssToken('--ink-secondary', 'dimgray');
  const lineColor = readCssToken('--line', 'lightgray');
  const accent = readCssToken('--accent', 'seagreen');
  const accentSoft = readCssToken('--success-soft', 'honeydew');
  const infoSoft = readCssToken('--info-soft', 'aliceblue');
  const fontSans = readCssToken('--font-sans', 'sans-serif');

  const isClaimed =
    Boolean(opts.claimed) ||
    item.status === 'RECEIVED' ||
    item.status === 'SENT' ||
    item.status === 'COMPLETED' ||
    item.status === 'HANDED_OVER';

  const titles = collectParcelProductTitles(item);
  const orderIds = collectParcelOrderIds(item);
  const receiverLabel = (
    opts.receiverName ||
    item.receivedByReceiverName ||
    ''
  ).trim();
  const receivedTime = formatShareTimestamp(
    opts.receivedAtIso ?? item.receivedAt,
  );

  // Load images safely (direct CORS only for Amazon URL; zero proxy calls)
  let amazonImg: HTMLImageElement | null = null;
  let capturedImg: HTMLImageElement | null = null;
  const loaders: Array<Promise<void>> = [];

  if (item.productImageUrl) {
    loaders.push(
      loadHtmlImage(item.productImageUrl, 'anonymous')
        .then((img) => {
          amazonImg = img;
        })
        .catch(() => {
          amazonImg = null;
        }),
    );
  }
  if (opts.capturedPreviewUrl) {
    loaders.push(
      loadHtmlImage(opts.capturedPreviewUrl)
        .then((img) => {
          capturedImg = img;
        })
        .catch(() => {
          capturedImg = null;
        }),
    );
  }
  await Promise.all(loaders);

  const width = 1080;
  const outerPad = 48;
  const cardX = outerPad;
  const cardY = outerPad;
  const cardW = width - outerPad * 2;
  const innerPad = 40;
  const contentW = cardW - innerPad * 2;

  // Measure dynamic height with a scratch context
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) {
    throw new Error('Canvas is unavailable in this browser.');
  }

  mctx.font = `700 32px ${fontSans}`;
  const titleLines = wrapCanvasLines(
    mctx,
    titles.join(' + ') || 'Parcel',
    contentW,
    4,
  );

  const rows: Array<{ label: string; value: string }> = [];
  if (orderIds.length > 0) {
    rows.push({ label: 'Order ID', value: orderIds.join(', ') });
  }
  if (item.trackingId?.trim()) {
    rows.push({ label: 'Tracking ID', value: item.trackingId.trim() });
  }
  rows.push({ label: 'Qty', value: String(item.available ?? 1) });
  if (item.orderDate?.trim()) {
    rows.push({ label: 'Ordered', value: item.orderDate.trim() });
  }
  if (item.expectedDate?.trim()) {
    rows.push({ label: 'Delivery', value: item.expectedDate.trim() });
  }
  if (receiverLabel) {
    rows.push({ label: 'Receiver', value: receiverLabel });
  }
  if (isClaimed && receivedTime) {
    rows.push({ label: 'Received At', value: receivedTime });
  }

  mctx.font = `600 24px ${fontSans}`;
  const measuredRows = rows.map((row) => ({
    label: row.label,
    lines: wrapCanvasLines(mctx, row.value, contentW - 220, 3),
  }));

  const hasPhotos = Boolean(amazonImg || capturedImg || item.productTitle);
  const photoBoxH = hasPhotos ? 380 : 0;
  const headerH = 74;
  const titleH = titleLines.length * 42 + 16;
  const rowsH = measuredRows.reduce(
    (sum, row) => sum + Math.max(44, row.lines.length * 32 + 16),
    0,
  );
  const footerH = 44;
  const cardH =
    innerPad +
    headerH +
    (photoBoxH > 0 ? photoBoxH + 28 : 0) +
    titleH +
    24 +
    rowsH +
    28 +
    footerH +
    innerPad;
  const height = cardH + outerPad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas is unavailable in this browser.');
  }

  // Outer canvas background
  ctx.fillStyle = canvasBg;
  ctx.fillRect(0, 0, width, height);

  // Main surface card
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = surfaceBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = lineColor;
  ctx.stroke();

  let cursorY = cardY + innerPad;
  const contentX = cardX + innerPad;

  // Status pill
  const statusText = isClaimed ? 'PARCEL RECEIVED' : 'PENDING CLAIM';
  ctx.font = `700 20px ${fontSans}`;
  const pillW = Math.ceil(ctx.measureText(statusText).width) + 44;
  drawRoundedRect(ctx, contentX, cursorY, pillW, 46, 23);
  ctx.fillStyle = isClaimed ? accentSoft : infoSoft;
  ctx.fill();
  ctx.fillStyle = isClaimed ? accent : ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(statusText, contentX + 22, cursorY + 23);

  ctx.font = `600 20px ${fontSans}`;
  ctx.fillStyle = inkSecondary;
  const brandLabel = 'ShopVault Vine Receiver';
  const brandW = ctx.measureText(brandLabel).width;
  ctx.fillText(brandLabel, contentX + contentW - brandW, cursorY + 23);

  cursorY += headerH;

  // Photos row
  if (photoBoxH > 0) {
    const gap = 20;
    const showTwo = Boolean(capturedImg);
    const boxW = showTwo ? Math.floor((contentW - gap) / 2) : contentW;

    const drawAmazonOrMonogram = (x: number, y: number, w: number, h: number) => {
      if (amazonImg) {
        drawImageCover(ctx, amazonImg, x, y, w, h, 20);
      } else {
        drawRoundedRect(ctx, x, y, w, h, 20);
        ctx.fillStyle = infoSoft;
        ctx.fill();
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 2;
        ctx.stroke();
        const initial =
          (item.productTitle || 'P').trim().charAt(0).toUpperCase() || 'P';
        ctx.font = `700 96px ${fontSans}`;
        ctx.fillStyle = inkSecondary;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initial, x + w / 2, y + h / 2);
        ctx.textAlign = 'left';
      }
      ctx.font = `600 16px ${fontSans}`;
      const badge = 'AMAZON LISTING';
      const bw = ctx.measureText(badge).width + 20;
      drawRoundedRect(ctx, x + 12, y + h - 38, bw, 26, 13);
      ctx.fillStyle = surfaceBg;
      ctx.fill();
      ctx.fillStyle = ink;
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, x + 22, y + h - 25);
    };

    drawAmazonOrMonogram(contentX, cursorY, boxW, photoBoxH);

    if (capturedImg) {
      const rx = contentX + boxW + gap;
      drawImageCover(ctx, capturedImg, rx, cursorY, boxW, photoBoxH, 20);
      ctx.font = `600 16px ${fontSans}`;
      const badge = 'PARCEL PHOTO';
      const bw = ctx.measureText(badge).width + 20;
      drawRoundedRect(ctx, rx + 12, cursorY + photoBoxH - 38, bw, 26, 13);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.fillStyle = surfaceBg;
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, rx + 22, cursorY + photoBoxH - 25);
    }

    cursorY += photoBoxH + 28;
  }

  // Product title(s)
  ctx.font = `700 32px ${fontSans}`;
  ctx.fillStyle = ink;
  ctx.textBaseline = 'top';
  for (const line of titleLines) {
    ctx.fillText(line, contentX, cursorY);
    cursorY += 42;
  }
  cursorY += 16;

  // Divider
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(contentX, cursorY);
  ctx.lineTo(contentX + contentW, cursorY);
  ctx.stroke();
  cursorY += 24;

  // Detail rows
  for (const row of measuredRows) {
    ctx.font = `600 21px ${fontSans}`;
    ctx.fillStyle = inkSecondary;
    ctx.textBaseline = 'top';
    ctx.fillText(row.label, contentX, cursorY + 2);

    ctx.font = `600 24px ${fontSans}`;
    ctx.fillStyle = ink;
    row.lines.forEach((line, idx) => {
      ctx.fillText(line, contentX + 200, cursorY + idx * 32);
    });
    cursorY += Math.max(44, row.lines.length * 32 + 16);
  }

  cursorY += 12;
  ctx.font = `500 18px ${fontSans}`;
  ctx.fillStyle = inkSecondary;
  ctx.textBaseline = 'bottom';
  ctx.fillText(
    'Generated on device · Photo never uploaded',
    contentX,
    cardY + cardH - innerPad,
  );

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
