import zlib from 'zlib';
import { getPublicAppUrl } from './appUrl';

export interface EmbeddedPdfImage {
  format: 'jpeg' | 'png';
  width: number;
  height: number;
  bitsPerComponent: 8;
  colorSpace: 'DeviceRGB' | 'DeviceGray';
  data: Buffer;
  decodeFilter: 'DCTDecode' | 'FlateDecode';
}

export interface InvoicePdfInput {
  invoiceNumber: string;
  invoiceDate: Date;
  orderNumber: string;
  orderKind: 'ORDER' | 'DIRECT_ORDER';
  buyerName?: string | null;
  buyerNameMasked?: string | null;
  buyerPhone: string;
  mediatorName?: string | null;
  productName: string;
  productCode?: string | null;
  amazonAsin?: string | null;
  productImageUrl?: string | null;
  productImage?: EmbeddedPdfImage | null;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  fees?: number;
  feesIncluded?: boolean;
  status: string;
  supportContact?: string | null;
  invoiceUrl?: string | null;
}

const MAX_IMAGE_DOWNLOAD_BYTES = 2_500_000;
const MAX_PNG_PIXELS = 2_500_000;
const MAX_PNG_OUTPUT_SIDE = 256;
const MAX_JPEG_DIMENSION = 4096;

// Approximate Helvetica character advance widths (1000-unit em) for exact wrapping & alignment.
const HELVETICA_NARROW = new Set("ijlI.,:;'!|()[]{} ");
const HELVETICA_MEDIUM_NARROW = new Set('ftJr-"/\\1');
const HELVETICA_WIDE = new Set('mwMWGOQ@%#');

function estimateTextWidthPt(text: string, fontSize: number, bold = false): number {
  const safe = escapeRawAscii(text);
  let units = 0;
  for (let i = 0; i < safe.length; i++) {
    const ch = safe[i];
    if (HELVETICA_NARROW.has(ch)) units += bold ? 310 : 275;
    else if (HELVETICA_MEDIUM_NARROW.has(ch)) units += bold ? 390 : 350;
    else if (HELVETICA_WIDE.has(ch)) units += bold ? 860 : 810;
    else if (ch >= 'A' && ch <= 'Z') units += bold ? 700 : 660;
    else if (ch >= '0' && ch <= '9') units += 556;
    else units += bold ? 560 : 520;
  }
  return (units / 1000) * fontSize;
}

function escapeRawAscii(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfText(raw: string | null | undefined): string {
  return escapeRawAscii(raw)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncateToWidth(text: string, maxWidthPt: number, fontSize: number, bold = false): string {
  const clean = escapeRawAscii(text);
  if (!clean) return '';
  if (estimateTextWidthPt(clean, fontSize, bold) <= maxWidthPt) return clean;
  const ellipsis = '...';
  let out = clean;
  while (out.length > 1 && estimateTextWidthPt(out + ellipsis, fontSize, bold) > maxWidthPt) {
    out = out.slice(0, -1).trimEnd();
  }
  return `${out}${ellipsis}`;
}

function wrapToMaxLines(
  text: string,
  maxWidthPt: number,
  fontSize: number,
  maxLines: number,
  bold = false,
): string[] {
  const clean = escapeRawAscii(text);
  if (!clean) return ['ShopVault Product'];
  if (maxLines <= 1) return [truncateToWidth(clean, maxWidthPt, fontSize, bold)];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (estimateTextWidthPt(candidate, fontSize, bold) <= maxWidthPt) {
      current = candidate;
    } else if (lines.length === maxLines - 1) {
      const remainder = [current, ...words.slice(i)].filter(Boolean).join(' ');
      lines.push(truncateToWidth(remainder, maxWidthPt, fontSize, bold));
      return lines;
    } else if (!current) {
      lines.push(truncateToWidth(word, maxWidthPt, fontSize, bold));
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) {
    lines.push(
      lines.length === maxLines - 1
        ? truncateToWidth(current, maxWidthPt, fontSize, bold)
        : current,
    );
  }
  return lines.slice(0, maxLines);
}

function formatInrPlain(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `Rs. ${safe.toFixed(2)}`;
}

function formatSignedInr(amount: number): string {
  if (!Number.isFinite(amount) || Math.abs(amount) < 0.005) return 'Rs. 0.00';
  return amount < 0 ? `-Rs. ${Math.abs(amount).toFixed(2)}` : `+Rs. ${amount.toFixed(2)}`;
}

function buildRoundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  const k = 0.55228475 * radius;
  return [
    `${(x + radius).toFixed(2)} ${y.toFixed(2)} m`,
    `${(x + w - radius).toFixed(2)} ${y.toFixed(2)} l`,
    `${(x + w - radius + k).toFixed(2)} ${y.toFixed(2)} ${(x + w).toFixed(2)} ${(y + radius - k).toFixed(2)} ${(x + w).toFixed(2)} ${(y + radius).toFixed(2)} c`,
    `${(x + w).toFixed(2)} ${(y + h - radius).toFixed(2)} l`,
    `${(x + w).toFixed(2)} ${(y + h - radius + k).toFixed(2)} ${(x + w - radius + k).toFixed(2)} ${(y + h).toFixed(2)} ${(x + w - radius).toFixed(2)} ${(y + h).toFixed(2)} c`,
    `${(x + radius).toFixed(2)} ${(y + h).toFixed(2)} l`,
    `${(x + radius - k).toFixed(2)} ${(y + h).toFixed(2)} ${x.toFixed(2)} ${(y + h - radius + k).toFixed(2)} ${x.toFixed(2)} ${(y + h - radius).toFixed(2)} c`,
    `${x.toFixed(2)} ${(y + radius).toFixed(2)} l`,
    `${x.toFixed(2)} ${(y + radius - k).toFixed(2)} ${(x + radius - k).toFixed(2)} ${y.toFixed(2)} ${(x + radius).toFixed(2)} ${y.toFixed(2)} c`,
    'h',
  ].join(' ');
}

function resolveStatusBadgeColors(status: string): {
  bg: string;
  fg: string;
  border: string;
} {
  const s = String(status ?? '').toUpperCase();
  if (/CONFIRMED|APPROVED|COMPLETED|VERIFIED|PAID|DELIVERED/.test(s)) {
    return {
      bg: '0.902 0.957 0.925',
      fg: '0.075 0.424 0.247',
      border: '0.675 0.855 0.749',
    };
  }
  if (/REJECT|CANCEL|FAIL|DISPUTE/.test(s)) {
    return {
      bg: '0.992 0.902 0.902',
      fg: '0.678 0.145 0.145',
      border: '0.945 0.725 0.725',
    };
  }
  if (/PENDING|WAIT|PROCESS|REVIEW|PLACED/.test(s)) {
    return {
      bg: '0.996 0.953 0.851',
      fg: '0.608 0.341 0.012',
      border: '0.949 0.816 0.514',
    };
  }
  return {
    bg: '0.945 0.949 0.961',
    fg: '0.278 0.302 0.349',
    border: '0.847 0.859 0.882',
  };
}

/**
 * Draws the ShopVault shopping-bag emblem using pure PDF vector paths (matching favicon.svg).
 * Origin (x, y) is bottom-left; `size` is square bounding box in points.
 * Uses PDF bottom-up coords (mapped from the 64x64 top-down SVG viewBox).
 */
function buildShopVaultBagMarkOps(
  x: number,
  y: number,
  size: number,
  monochromeColor?: string,
): string[] {
  const s = size / 64;
  const px = (sx: number) => (x + sx * s).toFixed(2);
  const py = (sy: number) => (y + (64 - sy) * s).toFixed(2);
  const w = (sw: number) => (sw * s).toFixed(2);

  const handleStroke = monochromeColor ?? '1.000 0.584 0.000';
  const sideFill = monochromeColor ?? '0.961 0.510 0.000';
  const bodyFill = monochromeColor ?? '1.000 0.761 0.102';
  const inkColor = monochromeColor ?? '0.039 0.086 0.157';

  return [
    'q',
    '1 J 1 j',
    // Handle arc
    `${handleStroke} RG ${w(4.5)} w`,
    `${px(22)} ${py(20)} m ${px(22)} ${py(15)} l`,
    `${px(22)} ${py(9.5)} ${px(26.5)} ${py(5)} ${px(32)} ${py(5)} c`,
    `${px(37.5)} ${py(5)} ${px(42)} ${py(9.5)} ${px(42)} ${py(15)} c`,
    `${px(42)} ${py(20)} l S`,
    // Side depth flap
    `${sideFill} rg`,
    `${px(15)} ${py(20)} m ${px(10)} ${py(50)} l ${px(9.5)} ${py(53)} ${px(11.8)} ${py(56)} ${px(14.8)} ${py(56)} c ${px(20)} ${py(56)} l ${px(20)} ${py(20)} l h f`,
    // Main bag body
    `${bodyFill} rg`,
    `${px(16)} ${py(19)} m ${px(16)} ${py(17.3)} ${px(17.3)} ${py(16)} ${px(19)} ${py(16)} c`,
    `${px(45)} ${py(16)} l ${px(46.7)} ${py(16)} ${px(48)} ${py(17.3)} ${px(48)} ${py(19)} c`,
    `${px(52.5)} ${py(51.5)} l ${px(52.9)} ${py(54.4)} ${px(50.7)} ${py(57)} ${px(47.7)} ${py(57)} c`,
    `${px(16.3)} ${py(57)} l ${px(13.4)} ${py(57)} ${px(11.1)} ${py(54.4)} ${px(11.5)} ${py(51.5)} c h f`,
    // Bold "S" monogram (only visible in full-color mark; monochrome watermark stays cleaner)
    ...(monochromeColor
      ? []
      : [
          `${inkColor} rg`,
          `BT /F2 ${(27 * s).toFixed(2)} Tf ${px(22.2)} ${py(44.2)} Td (S) Tj ET`,
          // Upward arrow swoosh
          `${inkColor} RG ${w(4.2)} w`,
          `${px(9)} ${py(39)} m ${px(7)} ${py(48)} ${px(18)} ${py(54)} ${px(34)} ${py(49)} c`,
          `${px(43)} ${py(46)} ${px(49)} ${py(41)} ${px(53)} ${py(36)} c S`,
          `${w(3.8)} w`,
          `${px(46)} ${py(35)} m ${px(54.5)} ${py(34.5)} l ${px(53)} ${py(43)} l S`,
        ]),
    'Q',
  ];
}

/**
 * Draws a graceful handwritten-style script signature ("S. Vault") using cubic Bezier paths
 * plus a tapered underline flourish. Origin (x, y) is bottom-left of signature box (~156x44pt).
 */
function buildHandwrittenSignatureOps(x: number, y: number): string[] {
  const px = (dx: number) => (x + dx).toFixed(2);
  const py = (dy: number) => (y + dy).toFixed(2);
  return [
    'q',
    '1 J 1 j',
    '0.059 0.161 0.259 RG',
    // Expressive cursive capital "S"
    '1.65 w',
    `${px(28)} ${py(33)} m`,
    `${px(22)} ${py(41)} ${px(10)} ${py(41)} ${px(11)} ${py(31)} c`,
    `${px(12)} ${py(23)} ${px(29)} ${py(22)} ${px(27)} ${py(13)} c`,
    `${px(25)} ${py(6)} ${px(12)} ${py(5)} ${px(6)} ${py(12)} c`,
    'S',
    // Crisp period after S
    '2.0 w',
    `${px(32.5)} ${py(10.5)} m ${px(33.2)} ${py(11.1)} l S`,
    // Flowing capital "V"
    '1.55 w',
    `${px(41)} ${py(31)} m`,
    `${px(45)} ${py(20)} ${px(49)} ${py(11)} ${px(53)} ${py(10)} c`,
    `${px(57)} ${py(9)} ${px(63)} ${py(27)} ${px(71)} ${py(37)} c`,
    'S',
    // Distinct cursive "a" oval + stem connecting into "u" + "l" + "t"
    '1.4 w',
    `${px(80)} ${py(21)} m`,
    `${px(75)} ${py(25)} ${px(68)} ${py(22)} ${px(68)} ${py(15.5)} c`,
    `${px(68)} ${py(10)} ${px(76)} ${py(9.5)} ${px(80)} ${py(16)} c`,
    `${px(80.5)} ${py(19)} ${px(80.5)} ${py(21)} ${px(80.5)} ${py(22.5)} c`,
    `${px(80.5)} ${py(17)} ${px(81)} ${py(11)} ${px(85.5)} ${py(12)} c`,
    // "u" cup
    `${px(89)} ${py(13)} ${px(91.5)} ${py(19.5)} ${px(92)} ${py(22)} c`,
    `${px(91.5)} ${py(15)} ${px(93.5)} ${py(11)} ${px(98)} ${py(12)} c`,
    `${px(101.5)} ${py(13)} ${px(103.5)} ${py(19)} ${px(104)} ${py(22)} c`,
    `${px(103.5)} ${py(15)} ${px(105.5)} ${py(11.5)} ${px(110)} ${py(13.5)} c`,
    // Tall "l" loop
    `${px(115)} ${py(16)} ${px(120)} ${py(32)} ${px(119.5)} ${py(36)} c`,
    `${px(119)} ${py(38.5)} ${px(114)} ${py(32)} ${px(114.5)} ${py(19)} c`,
    `${px(115)} ${py(11.5)} ${px(121)} ${py(11.5)} ${px(126)} ${py(16.5)} c`,
    // "t" stem + graceful exit tail
    `${px(131)} ${py(22)} ${px(133.5)} ${py(31)} ${px(134)} ${py(34)} c`,
    `${px(133.5)} ${py(27)} ${px(132)} ${py(13)} ${px(137.5)} ${py(12)} c`,
    `${px(143)} ${py(11)} ${px(149)} ${py(15)} ${px(153)} ${py(19)} c`,
    'S',
    // Crossbar for "t"
    '1.15 w',
    `${px(126.5)} ${py(25.5)} m ${px(134.5)} ${py(27.2)} ${px(141)} ${py(26.5)} ${px(146.5)} ${py(27)} c S`,
    // Subtle flourish underline swoosh in brand emerald tint
    '0.102 0.498 0.294 RG 0.95 w',
    `${px(14)} ${py(4.5)} m ${px(56)} ${py(7.5)} ${px(112)} ${py(2.5)} ${px(149)} ${py(6)} c S`,
    'Q',
  ];
}

function parseJpegToEmbeddedImage(buf: Buffer): EmbeddedPdfImage | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  let offset = 2;
  while (offset + 3 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;

    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 1 >= buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;

    if (marker >= 0xc0 && marker <= 0xc3) {
      if (segLen < 8) return null;
      const precision = buf[offset + 2];
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      const components = buf[offset + 7];
      if (
        precision !== 8 ||
        width <= 0 ||
        height <= 0 ||
        width > MAX_JPEG_DIMENSION ||
        height > MAX_JPEG_DIMENSION
      ) {
        return null;
      }
      if (components !== 1 && components !== 3) {
        return null; // Skip 4-channel CMYK / unusual JPEGs gracefully
      }
      return {
        format: 'jpeg',
        width,
        height,
        bitsPerComponent: 8,
        colorSpace: components === 1 ? 'DeviceGray' : 'DeviceRGB',
        data: buf,
        decodeFilter: 'DCTDecode',
      };
    }

    offset += segLen;
  }
  return null;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function downsampleRgb(
  src: Buffer,
  width: number,
  height: number,
  channels: 1 | 3,
  maxSide: number,
): { data: Buffer; width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) {
    return { data: src, width, height };
  }
  const scale = maxSide / longest;
  const dstW = Math.max(1, Math.round(width * scale));
  const dstH = Math.max(1, Math.round(height * scale));
  const dst = Buffer.alloc(dstW * dstH * channels);

  for (let y = 0; y < dstH; y++) {
    const sy0 = Math.floor((y * height) / dstH);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * height) / dstH));
    for (let x = 0; x < dstW; x++) {
      const sx0 = Math.floor((x * width) / dstW);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * width) / dstW));
      const count = (sy1 - sy0) * (sx1 - sx0);
      for (let c = 0; c < channels; c++) {
        let sum = 0;
        for (let sy = sy0; sy < sy1; sy++) {
          for (let sx = sx0; sx < sx1; sx++) {
            sum += src[(sy * width + sx) * channels + c];
          }
        }
        dst[(y * dstW + x) * channels + c] = Math.round(sum / count);
      }
    }
  }
  return { data: dst, width: dstW, height: dstH };
}

function parsePngToEmbeddedImage(buf: Buffer): EmbeddedPdfImage | null {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 33 || !buf.subarray(0, 8).equals(sig)) {
    return null;
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let plte: Buffer | null = null;
  let trns: Buffer | null = null;
  const idatChunks: Buffer[] = [];

  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) return null;
    const chunk = buf.subarray(dataStart, dataEnd);

    if (type === 'IHDR') {
      if (len < 13) return null;
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8];
      colorType = chunk[9];
      const compression = chunk[10];
      const filter = chunk[11];
      interlace = chunk[12];
      if (
        compression !== 0 ||
        filter !== 0 ||
        interlace !== 0 ||
        bitDepth !== 8 ||
        width <= 0 ||
        height <= 0 ||
        width * height > MAX_PNG_PIXELS
      ) {
        return null;
      }
    } else if (type === 'PLTE') {
      plte = chunk;
    } else if (type === 'tRNS') {
      trns = chunk;
    } else if (type === 'IDAT') {
      idatChunks.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  if (width <= 0 || height <= 0 || idatChunks.length === 0) return null;

  const bppMap: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bpp = bppMap[colorType];
  if (!bpp) return null;

  const stride = width * bpp;
  const expectedLen = (stride + 1) * height;
  let inflated: Buffer;
  try {
    inflated = zlib.inflateSync(Buffer.concat(idatChunks), {
      maxOutputLength: Math.min(16 * 1024 * 1024, Math.max(expectedLen + 1024, 65536)),
    });
  } catch {
    return null;
  }
  if (inflated.length < expectedLen) return null;

  // Unfilter scanlines
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filterType = inflated[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const f = inflated[srcRow + x];
      const a = x >= bpp ? raw[dstRow + x - bpp] : 0;
      const b = y > 0 ? raw[prevRow + x] : 0;
      const c = y > 0 && x >= bpp ? raw[prevRow + x - bpp] : 0;

      if (filterType === 0) raw[dstRow + x] = f;
      else if (filterType === 1) raw[dstRow + x] = (f + a) & 0xff;
      else if (filterType === 2) raw[dstRow + x] = (f + b) & 0xff;
      else if (filterType === 3) raw[dstRow + x] = (f + ((a + b) >> 1)) & 0xff;
      else if (filterType === 4) raw[dstRow + x] = (f + paethPredictor(a, b, c)) & 0xff;
      else return null;
    }
  }

  // Convert to DeviceRGB or DeviceGray, compositing any transparency onto crisp white (#FFFFFF)
  // for universal PDF viewer compatibility and minimal file size.
  const outChannels: 1 | 3 = colorType === 0 || colorType === 4 ? 1 : 3;
  const outPixels = Buffer.alloc(width * height * outChannels);
  const blendWhite = (val: number, alpha: number) =>
    Math.round((val * alpha + 255 * (255 - alpha)) / 255);

  if (colorType === 0) {
    const trnsGray = trns && trns.length >= 2 ? trns.readUInt16BE(0) : -1;
    for (let i = 0; i < width * height; i++) {
      const g = raw[i];
      outPixels[i] = g === trnsGray ? 255 : g;
    }
  } else if (colorType === 2) {
    const trnsR = trns && trns.length >= 6 ? trns.readUInt16BE(0) : -1;
    const trnsG = trns && trns.length >= 6 ? trns.readUInt16BE(2) : -1;
    const trnsB = trns && trns.length >= 6 ? trns.readUInt16BE(4) : -1;
    for (let i = 0; i < width * height; i++) {
      const r = raw[i * 3];
      const g = raw[i * 3 + 1];
      const b = raw[i * 3 + 2];
      const isTransparent = r === trnsR && g === trnsG && b === trnsB;
      outPixels[i * 3] = isTransparent ? 255 : r;
      outPixels[i * 3 + 1] = isTransparent ? 255 : g;
      outPixels[i * 3 + 2] = isTransparent ? 255 : b;
    }
  } else if (colorType === 3) {
    if (!plte || plte.length < 3) return null;
    for (let i = 0; i < width * height; i++) {
      const idx = raw[i];
      const pOff = idx * 3;
      const r = pOff + 2 < plte.length ? plte[pOff] : 255;
      const g = pOff + 2 < plte.length ? plte[pOff + 1] : 255;
      const b = pOff + 2 < plte.length ? plte[pOff + 2] : 255;
      const alpha = trns && idx < trns.length ? trns[idx] : 255;
      outPixels[i * 3] = blendWhite(r, alpha);
      outPixels[i * 3 + 1] = blendWhite(g, alpha);
      outPixels[i * 3 + 2] = blendWhite(b, alpha);
    }
  } else if (colorType === 4) {
    for (let i = 0; i < width * height; i++) {
      outPixels[i] = blendWhite(raw[i * 2], raw[i * 2 + 1]);
    }
  } else if (colorType === 6) {
    for (let i = 0; i < width * height; i++) {
      const a = raw[i * 4 + 3];
      outPixels[i * 3] = blendWhite(raw[i * 4], a);
      outPixels[i * 3 + 1] = blendWhite(raw[i * 4 + 1], a);
      outPixels[i * 3 + 2] = blendWhite(raw[i * 4 + 2], a);
    }
  }

  const scaled = downsampleRgb(outPixels, width, height, outChannels, MAX_PNG_OUTPUT_SIDE);
  const deflated = zlib.deflateSync(scaled.data, { level: 6 });

  return {
    format: 'png',
    width: scaled.width,
    height: scaled.height,
    bitsPerComponent: 8,
    colorSpace: outChannels === 1 ? 'DeviceGray' : 'DeviceRGB',
    data: deflated,
    decodeFilter: 'FlateDecode',
  };
}

function parseImageBufferForPdf(buf: Buffer): EmbeddedPdfImage | null {
  if (!buf || buf.length < 16) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return parseJpegToEmbeddedImage(buf);
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return parsePngToEmbeddedImage(buf);
  }
  return null;
}

function isBlockedMetadataHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase();
  return (
    lower === '169.254.169.254' ||
    lower === 'metadata.google.internal' ||
    lower === 'metadata' ||
    lower.endsWith('.internal')
  );
}

/**
 * Safely fetches & parses a product thumbnail (JPEG or PNG, or base64 data URI) for PDF embedding.
 * Returns null cleanly on timeout, error, oversize payload, or unsupported format (WebP/SVG/etc.).
 */
export async function fetchProductThumbnailForPdf(
  imageUrl: string | null | undefined,
  timeoutMs = 5000,
): Promise<EmbeddedPdfImage | null> {
  const raw = String(imageUrl ?? '').trim();
  if (!raw) return null;

  // Handle inline base64 data URIs directly (zero network fetch)
  if (/^data:image\/(?:jpeg|jpg|png);base64,/i.test(raw)) {
    try {
      const commaIdx = raw.indexOf(',');
      if (commaIdx < 0) return null;
      const b64 = raw.slice(commaIdx + 1).replace(/\s+/g, '');
      if (b64.length > MAX_IMAGE_DOWNLOAD_BYTES * 1.4) return null;
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > MAX_IMAGE_DOWNLOAD_BYTES) return null;
      return parseImageBufferForPdf(buf);
    } catch {
      return null;
    }
  }

  if (!/^https?:\/\//i.test(raw)) return null;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return null;
  if (isBlockedMetadataHost(parsedUrl.hostname)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Math.min(timeoutMs, 8000)));
  try {
    const resp = await fetch(parsedUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'image/jpeg,image/png,image/*;q=0.8',
        'User-Agent': 'ShopVault-InvoiceBot/1.0',
      },
    });
    if (!resp.ok) return null;

    const contentLength = Number(resp.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_DOWNLOAD_BYTES) {
      return null;
    }

    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength <= 0 || arrayBuf.byteLength > MAX_IMAGE_DOWNLOAD_BYTES) {
      return null;
    }
    return parseImageBufferForPdf(Buffer.from(arrayBuf));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function maskPhoneForPrivacy(rawPhone: string | null | undefined): string {
  const digits = String(rawPhone ?? '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `******${digits.slice(-4)}`;
}

export function maskBuyerName(rawName: string | null | undefined): string {
  const clean = String(rawName ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return 'Valued Customer';
  const parts = clean.split(' ');
  return parts
    .map((p) => (p.length <= 2 ? `${p[0] ?? '*'}*` : `${p.slice(0, 2)}${'*'.repeat(Math.min(4, p.length - 2))}`))
    .join(' ')
    .slice(0, 40);
}

/**
 * Dependency-free single-page A4 PDF 1.4 invoice generator (Helvetica / Helvetica-Bold).
 * Features slim emerald header with ShopVault vector logo mark, low-opacity diagonal
 * ShopVault logo watermark, 2-column metadata cards, status pill, embedded product
 * thumbnail (or branded SV monogram fallback), non-overlapping wrapped item table,
 * reconciled totals box, handwritten-style Bezier signature, and clean footer.
 */
export function generateInvoicePdfBuffer(input: InvoicePdfInput): Buffer {
  const pageW = 595;
  const pageH = 842;
  const margin = 40;
  const contentW = pageW - margin * 2; // 515pt

  const qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const unitPrice = Number.isFinite(input.unitPrice) ? Math.max(0, input.unitPrice) : 0;
  const subtotal = unitPrice * qty;
  const fees = Number.isFinite(input.fees) ? Math.max(0, Number(input.fees)) : 0;
  const rawTotal =
    Number.isFinite(input.totalAmount) && input.totalAmount > 0
      ? input.totalAmount
      : subtotal + (input.feesIncluded ? 0 : fees);

  // Reconcile Fees/Taxes math honestly: never display "subtotal + fees = subtotal".
  let feesAdded = false;
  if (fees > 0) {
    if (input.feesIncluded === true) {
      feesAdded = false;
    } else if (input.feesIncluded === false) {
      feesAdded = true;
    } else if (Math.abs(rawTotal - (subtotal + fees)) <= 0.05) {
      feesAdded = true;
    } else {
      feesAdded = false;
    }
  }
  const expectedBeforeAdj = subtotal + (feesAdded ? fees : 0);
  const adjustment = rawTotal - expectedBeforeAdj;
  const hasAdjustment = Math.abs(adjustment) > 0.05;
  const totalAmount = rawTotal;

  const publicAppUrl = getPublicAppUrl();
  const dateStr = input.invoiceDate.toISOString().slice(0, 10);
  const generatedStr = `${input.invoiceDate.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  const uniqueRefRaw = input.productCode?.trim() || input.amazonAsin?.trim() || 'N/A';
  const supportLine =
    input.supportContact?.trim() ||
    process.env.SUPPORT_WHATSAPP_CONTACT?.trim() ||
    `${publicAppUrl}/user/support`;
  const maskedBuyer = input.buyerNameMasked?.trim()
    ? escapeRawAscii(input.buyerNameMasked).slice(0, 40)
    : maskBuyerName(input.buyerName);
  const maskedPhone = maskPhoneForPrivacy(input.buyerPhone);
  const mediatorLabel = input.mediatorName ? escapeRawAscii(input.mediatorName).slice(0, 28) : '';
  const orderTypeLabel =
    input.orderKind === 'DIRECT_ORDER' ? 'Direct Order (Fixed Store)' : 'Deal Order';
  const statusLabel = escapeRawAscii(input.status || 'CONFIRMED').toUpperCase().slice(0, 20);
  const statusColors = resolveStatusBadgeColors(statusLabel);
  const embeddedImg = input.productImage ?? null;

  const drawText = (x: number, y: number, text: string, size = 10, bold = false): string =>
    `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdfText(text)}) Tj ET`;

  const drawRightText = (
    rightX: number,
    y: number,
    text: string,
    size = 10,
    bold = false,
  ): string => {
    const clean = escapeRawAscii(text);
    const w = estimateTextWidthPt(clean, size, bold);
    return drawText(rightX - w, y, clean, size, bold);
  };

  const drawCenterText = (
    centerX: number,
    y: number,
    text: string,
    size = 10,
    bold = false,
  ): string => {
    const clean = escapeRawAscii(text);
    const w = estimateTextWidthPt(clean, size, bold);
    return drawText(centerX - w / 2, y, clean, size, bold);
  };

  // Watermark geometry (+16 deg diagonal ShopVault logo emblem + wordmark in open center zone)
  const wmText = 'ShopVault';
  const wmSize = 54;
  const wmWidth = estimateTextWidthPt(wmText, wmSize, true);
  const wmRad = (16 * Math.PI) / 180;
  const wmCos = Math.cos(wmRad);
  const wmSin = Math.sin(wmRad);
  const wmTx = pageW / 2 - (wmWidth / 2) * wmCos + (wmSize * 0.35) * wmSin;
  const wmTy = 266 - (wmWidth / 2) * wmSin - (wmSize * 0.35) * wmCos;

  // Header dimensions (slim 84pt deep-emerald banner)
  const headerH = 84;
  const headerY = pageH - headerH; // 758

  // Metadata 2-column cards
  const metaGap = 16;
  const metaW = (contentW - metaGap) / 2; // 249.5pt
  const metaH = 128;
  const metaY = headerY - 26 - metaH; // 604
  const leftMetaX = margin;
  const rightMetaX = margin + metaW + metaGap;

  // Status pill geometry inside left card
  const badgeFontSize = 7.5;
  const badgeTextW = estimateTextWidthPt(statusLabel, badgeFontSize, true);
  const badgeW = Math.max(62, badgeTextW + 18);
  const badgeH = 16;
  const badgeX = leftMetaX + 80;
  const badgeY = metaY + 11;

  // Table column geometry (sum = 515pt, strictly disjoint!)
  const colProductX = margin; // 40
  const colProductW = 262; // ends 302 (fits 58pt thumbnail + 178pt wrapped title!)
  const colUniqueX = colProductX + colProductW; // 302
  const colUniqueW = 74; // ends 376
  const colQtyX = colUniqueX + colUniqueW; // 376
  const colQtyW = 35; // ends 411
  const colUnitX = colQtyX + colQtyW; // 411
  const colUnitW = 72; // ends 483
  const colTotalX = colUnitX + colUnitW; // 483
  const colTotalW = 72; // ends 555

  const tableHeaderH = 26;
  const tableHeaderY = metaY - 24 - tableHeaderH;

  // Thumbnail box inside ITEM / PRODUCT cell
  const thumbSize = 58;
  const thumbX = colProductX + 10; // 50
  const productTextX = thumbX + thumbSize + 10; // 118
  const productTextW = colProductX + colProductW - 18 - productTextX; // 166pt (extra breathing room before UNIQUE ID)

  const productLines = wrapToMaxLines(
    input.productName || 'ShopVault Product',
    productTextW,
    9,
    3,
    true,
  );
  const uniqueDisplay = truncateToWidth(uniqueRefRaw, colUniqueW - 8, 8, false);
  const itemRowH = 82;
  const itemRowY = tableHeaderY - itemRowH;
  const thumbY = itemRowY + (itemRowH - thumbSize) / 2;
  const itemCenterY = itemRowY + itemRowH / 2 - 3;

  // Totals box geometry (right-aligned)
  const totalsW = 252;
  const totalsX = margin + contentW - totalsW; // 303
  const totalsStartY = itemRowY - 24;

  const summaryRows: Array<{ label: string; value: string; muted?: boolean }> = [
    { label: 'Subtotal', value: formatInrPlain(subtotal) },
  ];
  if (fees > 0) {
    summaryRows.push({
      label: feesAdded ? 'Fees / Taxes' : 'Platform Fee (Included)',
      value: feesAdded ? formatSignedInr(fees) : formatInrPlain(fees),
      muted: !feesAdded,
    });
  }
  if (hasAdjustment) {
    summaryRows.push({
      label: adjustment < 0 ? 'Discount / Adjustment' : 'Other Adjustment',
      value: formatSignedInr(adjustment),
      muted: true,
    });
  }

  const grandTotalH = 36;
  const summaryRowsBlockH = summaryRows.length * 18 + 8;
  const grandTotalY = totalsStartY - summaryRowsBlockH - grandTotalH;

  // Signature block geometry (right-aligned above footer divider at y=102)
  const sigLineW = 176;
  const sigLineX = pageW - margin - sigLineW; // 379
  const sigLineY = 148;
  const sigOpsX = sigLineX + 10;
  const sigOpsY = sigLineY + 2;

  const ops: string[] = [
    // Low-opacity centered ShopVault logo mark + diagonal wordmark watermark (~5.5% opacity)
    'q',
    '/GS1 gs',
    ...buildShopVaultBagMarkOps(pageW / 2 - 66, 200, 132, '0.051 0.290 0.184'),
    '0.051 0.290 0.184 rg',
    `BT /F2 ${wmSize} Tf ${wmCos.toFixed(4)} ${wmSin.toFixed(4)} ${(-wmSin).toFixed(4)} ${wmCos.toFixed(4)} ${wmTx.toFixed(2)} ${wmTy.toFixed(2)} Tm (${escapePdfText(wmText)}) Tj ET`,
    'Q',

    // Slim deep-emerald header banner + bright emerald bottom rule
    `0.051 0.290 0.184 rg 0 ${headerY} ${pageW} ${headerH} re f`,
    `0.102 0.498 0.294 rg 0 ${headerY - 3} ${pageW} 3 re f`,
    // Subtle decorative geometric accent pill top-right
    '0.075 0.345 0.220 rg',
    `${buildRoundedRectPath(pageW - 188, headerY + 14, 148, 56, 8)} f`,
    // Brand shopping-bag mark (vector, crisp at any zoom)
    ...buildShopVaultBagMarkOps(margin, headerY + 21, 42),
    '1 1 1 rg',
    drawText(margin + 52, headerY + 44, 'SHOPVAULT', 20, true),
    '0.816 0.914 0.859 rg',
    drawText(margin + 52, headerY + 26, 'Order Confirmation & Invoice Summary', 8.8, false),
    '1 1 1 rg',
    drawRightText(pageW - margin - 12, headerY + 45, 'INVOICE', 15, true),
    '0.816 0.914 0.859 rg',
    drawRightText(
      pageW - margin - 12,
      headerY + 27,
      truncateToWidth(input.invoiceNumber, 128, 8.8, false),
      8.8,
      false,
    ),

    // Metadata left card (INVOICE DETAILS)
    `0.980 0.984 0.988 rg ${buildRoundedRectPath(leftMetaX, metaY, metaW, metaH, 8)} f`,
    `0.898 0.906 0.922 RG 0.7 w ${buildRoundedRectPath(leftMetaX, metaY, metaW, metaH, 8)} S`,
    '0.431 0.431 0.451 rg',
    drawText(leftMetaX + 14, metaY + metaH - 18, 'INVOICE DETAILS', 7.5, true),
    `0.898 0.906 0.922 RG 0.5 w ${(leftMetaX + 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} m ${(leftMetaX + metaW - 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} l S`,
    '0.431 0.431 0.451 rg',
    drawText(leftMetaX + 14, metaY + metaH - 42, 'Invoice No:', 8.5, false),
    drawText(leftMetaX + 14, metaY + metaH - 58, 'Date:', 8.5, false),
    drawText(leftMetaX + 14, metaY + metaH - 74, 'Order No:', 8.5, false),
    drawText(leftMetaX + 14, metaY + metaH - 90, 'Order Type:', 8.5, false),
    drawText(leftMetaX + 14, metaY + 15.5, 'Status:', 8.5, false),
    '0.114 0.114 0.122 rg',
    drawText(leftMetaX + 80, metaY + metaH - 42, truncateToWidth(input.invoiceNumber, metaW - 92, 8.5, true), 8.5, true),
    drawText(leftMetaX + 80, metaY + metaH - 58, dateStr, 8.5, false),
    drawText(leftMetaX + 80, metaY + metaH - 74, truncateToWidth(input.orderNumber, metaW - 92, 8.5, true), 8.5, true),
    drawText(leftMetaX + 80, metaY + metaH - 90, truncateToWidth(orderTypeLabel, metaW - 92, 8.5, false), 8.5, false),

    // Status pill badge
    `${statusColors.bg} rg ${buildRoundedRectPath(badgeX, badgeY, badgeW, badgeH, 8)} f`,
    `${statusColors.border} RG 0.6 w ${buildRoundedRectPath(badgeX, badgeY, badgeW, badgeH, 8)} S`,
    `${statusColors.fg} rg`,
    drawCenterText(badgeX + badgeW / 2, badgeY + 5.2, statusLabel, badgeFontSize, true),

    // Metadata right card (BUYER DETAILS)
    `0.980 0.984 0.988 rg ${buildRoundedRectPath(rightMetaX, metaY, metaW, metaH, 8)} f`,
    `0.898 0.906 0.922 RG 0.7 w ${buildRoundedRectPath(rightMetaX, metaY, metaW, metaH, 8)} S`,
    '0.431 0.431 0.451 rg',
    drawText(rightMetaX + 14, metaY + metaH - 18, 'BUYER DETAILS', 7.5, true),
    `0.898 0.906 0.922 RG 0.5 w ${(rightMetaX + 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} m ${(rightMetaX + metaW - 14).toFixed(2)} ${(metaY + metaH - 25).toFixed(2)} l S`,
    '0.431 0.431 0.451 rg',
    drawText(rightMetaX + 14, metaY + metaH - 42, 'Name:', 8.5, false),
    drawText(rightMetaX + 14, metaY + metaH - 58, 'Phone:', 8.5, false),
    ...(mediatorLabel ? [drawText(rightMetaX + 14, metaY + metaH - 74, 'Mediator:', 8.5, false)] : []),
    '0.114 0.114 0.122 rg',
    drawText(rightMetaX + 74, metaY + metaH - 42, truncateToWidth(maskedBuyer, metaW - 86, 8.5, true), 8.5, true),
    drawText(rightMetaX + 74, metaY + metaH - 58, maskedPhone, 8.5, false),
    ...(mediatorLabel
      ? [drawText(rightMetaX + 74, metaY + metaH - 74, mediatorLabel, 8.5, false)]
      : []),
    '0.525 0.525 0.545 rg',
    drawText(rightMetaX + 14, metaY + 15.5, 'Buyer details masked for privacy.', 7.5, false),

    // Item Table Header (#F3F4F6)
    `0.953 0.957 0.965 rg ${colProductX} ${tableHeaderY} ${contentW} ${tableHeaderH} re f`,
    `0.820 0.835 0.859 RG 0.7 w ${colProductX} ${tableHeaderY + tableHeaderH} m ${colProductX + contentW} ${tableHeaderY + tableHeaderH} l ${colProductX} ${tableHeaderY} m ${colProductX + contentW} ${tableHeaderY} l S`,
    '0.216 0.255 0.318 rg',
    drawText(colProductX + 10, tableHeaderY + 9, 'ITEM / PRODUCT', 8, true),
    drawCenterText(colUniqueX + colUniqueW / 2, tableHeaderY + 9, 'UNIQUE ID', 8, true),
    drawCenterText(colQtyX + colQtyW / 2, tableHeaderY + 9, 'QTY', 8, true),
    drawRightText(colUnitX + colUnitW - 8, tableHeaderY + 9, 'UNIT', 8, true),
    drawRightText(colTotalX + colTotalW - 10, tableHeaderY + 9, 'TOTAL', 8, true),

    // Item Row Border & Frame
    `0.898 0.906 0.922 RG 0.6 w ${colProductX} ${itemRowY} m ${colProductX + contentW} ${itemRowY} l S`,
    `0.898 0.906 0.922 RG 0.5 w ${colProductX} ${itemRowY} m ${colProductX} ${tableHeaderY + tableHeaderH} l ${colProductX + contentW} ${itemRowY} m ${colProductX + contentW} ${tableHeaderY + tableHeaderH} l S`,

    // Product thumbnail box (rounded white frame + embedded photo OR crisp SV monogram placeholder)
    `1 1 1 rg ${buildRoundedRectPath(thumbX, thumbY, thumbSize, thumbSize, 6)} f`,
  ];

  if (embeddedImg) {
    const pad = 2;
    const avail = thumbSize - pad * 2;
    const imgRatio = embeddedImg.width / embeddedImg.height;
    let drawW = avail;
    let drawH = avail;
    if (imgRatio > 1) {
      drawH = avail / imgRatio;
    } else if (imgRatio < 1) {
      drawW = avail * imgRatio;
    }
    const imgX = thumbX + (thumbSize - drawW) / 2;
    const imgY = thumbY + (thumbSize - drawH) / 2;
    ops.push(
      'q',
      `${buildRoundedRectPath(thumbX + 1, thumbY + 1, thumbSize - 2, thumbSize - 2, 5)} W n`,
      `${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${imgX.toFixed(2)} ${imgY.toFixed(2)} cm`,
      '/Im1 Do',
      'Q',
    );
  } else {
    // Branded soft-emerald monogram placeholder when thumbnail is unavailable
    ops.push(
      `0.902 0.957 0.925 rg ${buildRoundedRectPath(thumbX, thumbY, thumbSize, thumbSize, 6)} f`,
      '0.075 0.424 0.247 rg',
      drawCenterText(thumbX + thumbSize / 2, thumbY + thumbSize / 2 - 4, 'SV', 15, true),
      '0.353 0.514 0.427 rg',
      drawCenterText(thumbX + thumbSize / 2, thumbY + 10, 'PRODUCT', 5.8, true),
    );
  }

  ops.push(
    `0.855 0.875 0.898 RG 0.65 w ${buildRoundedRectPath(thumbX, thumbY, thumbSize, thumbSize, 6)} S`,
  );

  // Wrapped product title (1, 2, or 3 lines vertically centered next to thumbnail)
  const lineH = 12.5;
  const textBlockH = (productLines.length - 1) * lineH;
  const titleStartY = itemRowY + itemRowH / 2 + textBlockH / 2 - 2 + (productLines.length <= 2 ? 6 : 4);
  ops.push('0.114 0.114 0.122 rg');
  productLines.forEach((line, idx) => {
    ops.push(drawText(productTextX, titleStartY - idx * lineH, line, 9, idx === 0));
  });
  const subTagY = titleStartY - productLines.length * lineH - 2;
  if (subTagY >= itemRowY + 10) {
    ops.push(
      '0.431 0.431 0.451 rg',
      drawText(
        productTextX,
        subTagY,
        truncateToWidth(`Ref: ${uniqueRefRaw}`, productTextW, 7.2, false),
        7.2,
        false,
      ),
    );
  }

  // Remaining table columns (strictly disjoint from product cell)
  ops.push(
    '0.278 0.302 0.349 rg',
    drawCenterText(colUniqueX + colUniqueW / 2, itemCenterY, uniqueDisplay, 8, false),
    '0.114 0.114 0.122 rg',
    drawCenterText(colQtyX + colQtyW / 2, itemCenterY, String(qty), 9, false),
    drawRightText(colUnitX + colUnitW - 8, itemCenterY, formatInrPlain(unitPrice), 8.6, false),
    drawRightText(colTotalX + colTotalW - 10, itemCenterY, formatInrPlain(subtotal), 8.6, true),
  );

  // Subtle summary note card on left side aligned with totals block
  const infoCardW = 240;
  const infoCardH = 74;
  const infoCardY = grandTotalY;
  ops.push(
    `0.957 0.980 0.965 rg ${buildRoundedRectPath(margin, infoCardY, infoCardW, infoCardH, 8)} f`,
    `0.788 0.886 0.827 RG 0.65 w ${buildRoundedRectPath(margin, infoCardY, infoCardW, infoCardH, 8)} S`,
    '0.075 0.424 0.247 rg',
    drawText(margin + 12, infoCardY + infoCardH - 18, 'ORDER VERIFICATION', 7.3, true),
    '0.278 0.302 0.349 rg',
    drawText(margin + 12, infoCardY + infoCardH - 34, 'This invoice confirms your order record', 7.6, false),
    drawText(margin + 12, infoCardY + infoCardH - 46, 'with ShopVault. Track updates anytime in', 7.6, false),
    drawText(margin + 12, infoCardY + infoCardH - 58, 'your My Orders page.', 7.6, false),
  );

  // Totals Breakdown Rows
  summaryRows.forEach((row, idx) => {
    const ry = totalsStartY - idx * 18;
    ops.push(row.muted ? '0.431 0.431 0.451 rg' : '0.278 0.302 0.349 rg');
    ops.push(drawText(totalsX + 12, ry, row.label, 9, false));
    ops.push(row.muted ? '0.431 0.431 0.451 rg' : '0.114 0.114 0.122 rg');
    ops.push(drawRightText(totalsX + totalsW - 12, ry, row.value, 9, !row.muted));
  });

  // Grand Total Highlight Box (deep emerald)
  ops.push(
    `0.051 0.290 0.184 rg ${buildRoundedRectPath(totalsX, grandTotalY, totalsW, grandTotalH, 8)} f`,
    '1 1 1 rg',
    drawText(totalsX + 14, grandTotalY + 13.5, 'GRAND TOTAL', 9.5, true),
    drawRightText(totalsX + totalsW - 14, grandTotalY + 13, formatInrPlain(totalAmount), 12.2, true),
  );

  if (fees > 0 && !feesAdded) {
    ops.push(
      '0.525 0.525 0.545 rg',
      drawRightText(
        totalsX + totalsW - 4,
        grandTotalY - 13,
        'Platform fee is already included in the grand total.',
        7.1,
        false,
      ),
    );
  }

  // Handwritten-style authorized signature block (bottom-right above footer)
  ops.push(
    ...buildHandwrittenSignatureOps(sigOpsX, sigOpsY),
    `0.550 0.580 0.620 RG 0.7 w ${sigLineX.toFixed(2)} ${sigLineY.toFixed(2)} m ${(sigLineX + sigLineW).toFixed(2)} ${sigLineY.toFixed(2)} l S`,
    '0.114 0.114 0.122 rg',
    drawRightText(sigLineX + sigLineW, sigLineY - 12, 'Authorized Signature - ShopVault', 7.8, true),
    '0.431 0.431 0.451 rg',
    drawRightText(sigLineX + sigLineW, sigLineY - 23, `Date: ${dateStr}`, 7.2, false),
  );

  // Clean Footer
  ops.push(
    `0.898 0.906 0.922 RG 0.7 w ${margin} 102 m ${pageW - margin} 102 l S`,
    '0.114 0.114 0.122 rg',
    drawText(margin, 82, 'Thank you for shopping with ShopVault.', 9, true),
    '0.431 0.431 0.451 rg',
    drawText(margin, 67, `Support: ${truncateToWidth(supportLine, 300, 8, false)}`, 8, false),
    drawText(margin, 53, `Website: ${truncateToWidth(publicAppUrl, 300, 8, false)}`, 8, false),
    drawRightText(pageW - margin, 67, `Generated: ${generatedStr}`, 7.5, false),
    drawRightText(pageW - margin, 53, 'Page 1 of 1', 7.5, false),
    '0.525 0.525 0.545 rg',
    drawCenterText(
      pageW / 2,
      26,
      'This is a computer-generated order confirmation invoice summary.',
      7.4,
      false,
    ),
    // Bottom slim emerald trim bar
    `0.102 0.498 0.294 rg 0 0 ${pageW} 6 re f`,
  );

  const streamContent = ops.join('\n') + '\n';
  const streamBuf = Buffer.from(streamContent, 'utf8');

  // Assemble binary-safe PDF objects (supports raw JPEG /DCTDecode and zlib PNG /FlateDecode XObjects)
  const resourcesXObj = embeddedImg ? ' /XObject << /Im1 8 0 R >>' : '';
  const objChunks: Buffer[] = [
    Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'utf8'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'utf8'),
    Buffer.from(
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /ExtGState << /GS1 7 0 R >>${resourcesXObj} >> /Contents 6 0 R >>\nendobj\n`,
      'utf8',
    ),
    Buffer.from('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n', 'utf8'),
    Buffer.from('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n', 'utf8'),
    Buffer.concat([
      Buffer.from(`6 0 obj\n<< /Length ${streamBuf.length} >>\nstream\n`, 'utf8'),
      streamBuf,
      Buffer.from('endstream\nendobj\n', 'utf8'),
    ]),
    Buffer.from('7 0 obj\n<< /Type /ExtGState /ca 0.055 /CA 0.055 >>\nendobj\n', 'utf8'),
  ];

  if (embeddedImg) {
    objChunks.push(
      Buffer.concat([
        Buffer.from(
          `8 0 obj\n<< /Type /XObject /Subtype /Image /Width ${embeddedImg.width} /Height ${embeddedImg.height} /ColorSpace /${embeddedImg.colorSpace} /BitsPerComponent ${embeddedImg.bitsPerComponent} /Filter /${embeddedImg.decodeFilter} /Length ${embeddedImg.data.length} >>\nstream\n`,
          'utf8',
        ),
        embeddedImg.data,
        Buffer.from('\nendstream\nendobj\n', 'utf8'),
      ]),
    );
  }

  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'binary')];
  let byteCursor = parts[0].length;
  const offsets: number[] = [0];

  for (const chunk of objChunks) {
    offsets.push(byteCursor);
    parts.push(chunk);
    byteCursor += chunk.length;
  }

  const xrefOffset = byteCursor;
  const xrefLines = [
    `xref\n0 ${objChunks.length + 1}\n`,
    '0000000000 65535 f \n',
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, '0')} 00000 n \n`),
    `trailer\n<< /Size ${objChunks.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  ];
  parts.push(Buffer.from(xrefLines.join(''), 'utf8'));

  return Buffer.concat(parts);
}

/**
 * Async convenience wrapper that fetches & embeds `productImageUrl` (timeout ~5s, fallback monogram).
 */
export async function generateInvoicePdfBufferAsync(
  input: InvoicePdfInput,
  thumbnailTimeoutMs = 5000,
): Promise<Buffer> {
  if (input.productImage !== undefined) {
    return generateInvoicePdfBuffer(input);
  }
  const productImage = await fetchProductThumbnailForPdf(
    input.productImageUrl,
    thumbnailTimeoutMs,
  );
  return generateInvoicePdfBuffer({ ...input, productImage });
}

export function buildTextInvoiceSummary(input: InvoicePdfInput): string {
  const uniqueRef = input.productCode?.trim() || input.amazonAsin?.trim() || 'N/A';
  const dateStr = input.invoiceDate.toISOString().slice(0, 10);
  const supportUrl =
    process.env.SUPPORT_WHATSAPP_CONTACT?.trim() ||
    `${getPublicAppUrl()}/user/support`;
  const qty = Math.max(1, Math.floor(Number(input.quantity) || 1));
  const unitPrice = Number.isFinite(input.unitPrice) ? Math.max(0, input.unitPrice) : 0;
  const subtotal = unitPrice * qty;
  const fees = Number.isFinite(input.fees) ? Math.max(0, Number(input.fees)) : 0;
  const totalAmount =
    Number.isFinite(input.totalAmount) && input.totalAmount > 0
      ? input.totalAmount
      : subtotal + (input.feesIncluded ? 0 : fees);
  const feesAdded =
    fees > 0 &&
    input.feesIncluded !== true &&
    (input.feesIncluded === false || Math.abs(totalAmount - (subtotal + fees)) <= 0.05);
  return [
    '🧾 *ShopVault Order Invoice Summary*',
    '',
    `• *Invoice:* ${input.invoiceNumber}`,
    `• *Date:* ${dateStr}`,
    `• *Order No:* ${input.orderNumber}`,
    `• *Product:* ${input.productName}`,
    `• *Unique No:* ${uniqueRef}`,
    `• *Qty:* ${qty}`,
    ...(fees > 0
      ? [
          feesAdded
            ? `• *Fees / Taxes:* ₹${fees.toFixed(2)}`
            : `• *Platform Fee (Included):* ₹${fees.toFixed(2)}`,
        ]
      : []),
    `• *Total:* ₹${totalAmount.toFixed(2)}`,
    `• *Status:* ${input.status}`,
    ...(input.invoiceUrl ? ['', '📄 *Invoice PDF:*', input.invoiceUrl] : []),
    '',
    '💬 *Support:*',
    supportUrl,
  ].join('\n');
}
