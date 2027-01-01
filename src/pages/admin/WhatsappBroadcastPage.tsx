import { useMemo, useState } from 'react';
import { getPublicMrp, getPublicVisiblePrice } from '../../lib/publicPrice';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  History,
  Image as ImageIcon,
  Info,
  Megaphone,
  MessageCircle,
  Search,
  Send,
  Share2,
  Square,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmSheet,
  EmptyState,
  Input,
  Skeleton,
  Toast,
} from '../../components/ui';
import {
  addBroadcastSubscriber,
  createWhatsappBroadcast,
  deactivateBroadcastSubscriber,
  getWhatsappBroadcastDetail,
  listBroadcastSubscribers,
  listWhatsappBroadcasts,
  previewWhatsappBroadcast,
  sendWhatsappBroadcast,
  type BroadcastMode,
  type BroadcastPreviewItem,
  type BroadcastRecord,
  type BroadcastSubscriber,
} from '../../lib/whatsappBroadcastApi';

type TabKey = 'compose' | 'history' | 'subscribers';

function statusChipTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status.toUpperCase()) {
    case 'SENT':
    case 'READY':
      return 'success';
    case 'SENDING':
    case 'PARTIAL':
      return 'warning';
    case 'FAILED':
      return 'danger';
    case 'CHANNEL_NOT_SUPPORTED':
      return 'info';
    default:
      return 'neutral';
  }
}

function formatPriceLabel(item: BroadcastPreviewItem): string {
  const price = getPublicVisiblePrice(item);
  if (price === null) return 'Price on Request';
  if (price > 0) return `₹${price}`;
  const mrp = getPublicMrp(item);
  return mrp > 0 ? `₹${mrp}` : 'Check link';
}

function resolveSafeImageUrl(raw: string | null | undefined): string | null {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (/^http:\/\//i.test(trimmed)) return null;
  if (trimmed.startsWith('/') && typeof window !== 'undefined' && window.location.origin) {
    return `${window.location.origin}${trimmed}`;
  }
  return null;
}

function safeFileSlug(raw: string): string {
  return (
    String(raw ?? 'shopvault-product')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'shopvault-product'
  );
}

function extensionForMime(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  return 'jpg';
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function drawRoundedCanvasRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (let i = 0; i < words.length; i++) {
    const candidate = current ? `${current} ${words[i]}` : words[i];
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else if (lines.length === maxLines - 1) {
      let clipped = [current, ...words.slice(i)].filter(Boolean).join(' ');
      while (clipped.length > 1 && ctx.measureText(`${clipped}...`).width > maxWidth) {
        clipped = clipped.slice(0, -1).trimEnd();
      }
      lines.push(`${clipped}...`);
      return lines;
    } else {
      if (current) lines.push(current);
      current = words[i];
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function readTokenColor(name: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = window.getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return val || fallback;
}

async function loadImageForCanvas(url: string | null): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objUrl;
      });
      return img;
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    }
  } catch {
    return null;
  }
}

function drawCenteredRichSegments(
  ctx: CanvasRenderingContext2D,
  segments: Array<{ text: string; font: string }>,
  centerX: number,
  y: number,
): void {
  const totalW = segments.reduce((sum, seg) => {
    ctx.font = seg.font;
    return sum + ctx.measureText(seg.text).width;
  }, 0);
  let cursorX = centerX - totalW / 2;
  ctx.textAlign = 'left';
  for (const seg of segments) {
    ctx.font = seg.font;
    ctx.fillText(seg.text, cursorX, y);
    cursorX += ctx.measureText(seg.text).width;
  }
}

async function generateBroadcastPostCardBlob(
  item: BroadcastPreviewItem,
  orderWhatsappNumber?: string | null,
): Promise<Blob> {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not supported in this browser.');

  const accent = readTokenColor('--accent', 'rgb(26, 127, 75)');
  const accentSoft = readTokenColor('--accent-soft', 'rgb(232, 243, 236)');
  const canvasBg = readTokenColor('--canvas', 'rgb(245, 245, 247)');
  const surface = readTokenColor('--surface', 'rgb(255, 255, 255)');
  const ink = readTokenColor('--ink', 'rgb(29, 29, 31)');
  const inkSecondary = readTokenColor('--ink-secondary', 'rgb(110, 110, 115)');
  const line = readTokenColor('--line', 'rgba(0, 0, 0, 0.08)');

  // Background
  ctx.fillStyle = canvasBg;
  ctx.fillRect(0, 0, width, height);

  // Header emerald band
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, 120);
  ctx.fillStyle = 'rgb(255, 255, 255)';
  ctx.font = '700 44px Inter, system-ui, sans-serif';
  ctx.fillText('SHOPVAULT', 64, 74);
  const categoryLabel = (item.category || 'DEAL').toUpperCase().slice(0, 22);
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  const catW = ctx.measureText(categoryLabel).width + 44;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
  drawRoundedCanvasRect(ctx, width - 64 - catW, 38, catW, 46, 23);
  ctx.fill();
  ctx.fillStyle = 'rgb(255, 255, 255)';
  ctx.fillText(categoryLabel, width - 64 - catW + 22, 69);

  // Main surface card (leaves room for rich multi-line WhatsApp order footer)
  ctx.fillStyle = surface;
  drawRoundedCanvasRect(ctx, 48, 146, width - 96, 1024, 28);
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Thumbnail frame
  const thumbX = 88;
  const thumbY = 182;
  const thumbW = width - 176;
  const thumbH = 520;
  ctx.fillStyle = canvasBg;
  drawRoundedCanvasRect(ctx, thumbX, thumbY, thumbW, thumbH, 20);
  ctx.fill();

  const img = await loadImageForCanvas(resolveSafeImageUrl(item.imageUrl));
  if (img) {
    ctx.save();
    drawRoundedCanvasRect(ctx, thumbX, thumbY, thumbW, thumbH, 20);
    ctx.clip();
    const scale = Math.min(thumbW / img.width, thumbH / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    ctx.drawImage(
      img,
      thumbX + (thumbW - drawW) / 2,
      thumbY + (thumbH - drawH) / 2,
      drawW,
      drawH,
    );
    ctx.restore();
  } else {
    ctx.fillStyle = accentSoft;
    drawRoundedCanvasRect(ctx, thumbX, thumbY, thumbW, thumbH, 20);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.font = '700 120px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SV', width / 2, thumbY + thumbH / 2 + 40);
    ctx.textAlign = 'left';
  }

  // Product title
  ctx.fillStyle = ink;
  ctx.font = '600 40px Inter, system-ui, sans-serif';
  const titleLines = wrapCanvasText(ctx, item.name, width - 176, 2);
  titleLines.forEach((ln, idx) => {
    ctx.fillText(ln, 88, 768 + idx * 52);
  });

  // Price row
  const priceY = 900;
  ctx.fillStyle = accent;
  ctx.font = '700 56px Inter, system-ui, sans-serif';
  const priceText = formatPriceLabel(item);
  ctx.fillText(priceText, 88, priceY);
  const priceW = ctx.measureText(priceText).width;
  const canvasPrice = getPublicVisiblePrice(item);
  const canvasMrp = getPublicMrp(item);
  if (
    canvasPrice !== null &&
    canvasMrp > canvasPrice &&
    canvasPrice > 0
  ) {
    const mrpText = `MRP ₹${canvasMrp}`;
    ctx.fillStyle = inkSecondary;
    ctx.font = '500 30px Inter, system-ui, sans-serif';
    const mrpX = 88 + priceW + 24;
    ctx.fillText(mrpText, mrpX, priceY - 4);
    const mrpW = ctx.measureText(mrpText).width;
    ctx.strokeStyle = inkSecondary;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(mrpX, priceY - 14);
    ctx.lineTo(mrpX + mrpW, priceY - 14);
    ctx.stroke();
  }

  // Code pill
  const codeText = `CODE: ${item.productCode}`;
  ctx.font = '600 28px Inter, system-ui, sans-serif';
  const codeW = ctx.measureText(codeText).width + 48;
  ctx.fillStyle = accentSoft;
  drawRoundedCanvasRect(ctx, 88, 944, codeW, 56, 28);
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.fillText(codeText, 112, 982);

  // Order URL line
  ctx.fillStyle = inkSecondary;
  ctx.font = '500 24px Inter, system-ui, sans-serif';
  const linkLines = wrapCanvasText(ctx, item.orderLink || item.publicUrl, width - 176, 1);
  ctx.fillText(linkLines[0] ?? '', 88, 1054);

  // Subtle stock caption
  const stockLabel =
    Number.isFinite(item.available) && item.available > 0
      ? `In stock: ${item.available} unit(s)`
      : 'Check link for live availability';
  ctx.fillStyle = inkSecondary;
  ctx.font = '500 24px Inter, system-ui, sans-serif';
  ctx.fillText(stockLabel, 88, 1104);

  // Bottom emerald WhatsApp order footer band (English + Hindi)
  const footerH = 148;
  const footerY = height - footerH;
  ctx.fillStyle = accent;
  ctx.fillRect(0, footerY, width, footerH);
  ctx.fillStyle = 'rgb(255, 255, 255)';
  ctx.textAlign = 'center';
  const cleanWaNumber = String(orderWhatsappNumber ?? '').trim();
  if (cleanWaNumber) {
    ctx.font = '700 32px Inter, system-ui, sans-serif';
    ctx.fillText(`📲 WhatsApp Order: ${cleanWaNumber}`, width / 2, footerY + 46);
  } else {
    ctx.font = '700 30px Inter, system-ui, sans-serif';
    ctx.fillText(`Send BUY ${item.productCode} on WhatsApp`, width / 2, footerY + 46);
  }
  drawCenteredRichSegments(
    ctx,
    [
      { text: 'सिर्फ ', font: '500 24px Inter, system-ui, sans-serif' },
      { text: `BUY ${item.productCode}`, font: '700 24px Inter, system-ui, sans-serif' },
      { text: ' भेजें', font: '500 24px Inter, system-ui, sans-serif' },
    ],
    width / 2,
    footerY + 86,
  );
  drawCenteredRichSegments(
    ctx,
    [
      { text: 'Send ', font: '500 22px Inter, system-ui, sans-serif' },
      { text: `BUY ${item.productCode}`, font: '700 22px Inter, system-ui, sans-serif' },
      { text: ' to order', font: '500 22px Inter, system-ui, sans-serif' },
    ],
    width / 2,
    footerY + 122,
  );
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to render PNG post card.'))),
      'image/png',
      0.92,
    );
  });
}

function ProductThumb({ src, alt }: { src: string | null | undefined; alt: string }) {
  const [failed, setFailed] = useState(false);
  const safeSrc = resolveSafeImageUrl(src);
  if (!safeSrc || failed) {
    return (
      <div className="w-14 h-14 rounded-[var(--r-sm)] border border-line bg-canvas flex items-center justify-center shrink-0">
        <Megaphone className="w-5 h-5 text-ink-tertiary" aria-hidden="true" />
      </div>
    );
  }
  return (
    <img
      src={safeSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="w-14 h-14 rounded-[var(--r-sm)] object-cover border border-line bg-canvas shrink-0"
    />
  );
}

function itemDeliveryChip(item: {
  status: string;
  deliveryMode?: 'image' | 'text_fallback' | 'text' | null;
  error?: string | null;
}): { label: string; tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral' } {
  const upper = item.status.toUpperCase();
  if (upper === 'SENT') {
    if (item.deliveryMode === 'text_fallback' || item.error?.startsWith('TEXT_FALLBACK:')) {
      return { label: 'Sent (text fallback)', tone: 'warning' };
    }
    if (item.deliveryMode === 'image') {
      return { label: 'Sent with image', tone: 'success' };
    }
    return { label: 'Sent (text)', tone: 'info' };
  }
  return { label: item.status, tone: statusChipTone(item.status) };
}

export function WhatsappBroadcastPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabKey>('compose');
  const [mode, setMode] = useState<BroadcastMode>('COPY_READY');

  // Compose filters
  const [category, setCategory] = useState('ALL');
  const [pricingMode, setPricingMode] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('active');
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [messageTemplate, setMessageTemplate] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // UI state
  const [busy, setBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const [detailBroadcast, setDetailBroadcast] = useState<BroadcastRecord | null>(null);
  const [newSubPhone, setNewSubPhone] = useState('');
  const [newSubName, setNewSubName] = useState('');
  const [deactivateTarget, setDeactivateTarget] = useState<BroadcastSubscriber | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'danger'>('success');
  const [howToOpen, setHowToOpen] = useState(false);

  const showToast = (msg: string, tone: 'success' | 'danger' = 'success') => {
    setToastTone(tone);
    setToast(msg);
  };

  const previewQuery = useQuery({
    queryKey: ['wa-broadcast-preview', category, pricingMode, statusFilter, search, messageTemplate],
    queryFn: () =>
      previewWhatsappBroadcast({
        filter: {
          category: category === 'ALL' ? undefined : category,
          pricingMode: pricingMode === 'ALL' ? undefined : pricingMode,
          status: statusFilter === 'ALL' ? undefined : statusFilter,
          search: search.trim() || undefined,
        },
        messageTemplate: messageTemplate.trim() || undefined,
      }),
    staleTime: 30_000,
  });

  const historyQuery = useQuery({
    queryKey: ['wa-broadcast-history'],
    queryFn: () => listWhatsappBroadcasts(30, 0),
    staleTime: 15_000,
  });

  const subscribersQuery = useQuery({
    queryKey: ['wa-broadcast-subscribers'],
    queryFn: () => listBroadcastSubscribers(true),
    staleTime: 15_000,
  });

  const detailQuery = useQuery({
    queryKey: ['wa-broadcast-detail', detailBroadcast?.id],
    queryFn: () => getWhatsappBroadcastDetail(detailBroadcast!.id),
    enabled: Boolean(detailBroadcast?.id),
  });

  const items = previewQuery.data?.items ?? [];
  const categories = useMemo(() => {
    const set = new Set<string>(['ALL']);
    items.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [items]);

  const selectedItems = useMemo(() => {
    const set = new Set(selectedIds);
    return items.filter((p) => set.has(p.productId));
  }, [items, selectedIds]);

  const activeSubscribersCount = subscribersQuery.data?.activeCount ?? 0;
  const orderWhatsappNumber = previewQuery.data?.orderWhatsappNumber ?? null;
  const senderStatus =
    previewQuery.data?.senderStatus ?? historyQuery.data?.senderStatus;

  const toggleProduct = (productId: string) => {
    setSelectedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );
  };

  const selectAllVisible = () => {
    setSelectedIds(items.map((p) => p.productId));
  };

  const clearSelection = () => setSelectedIds([]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied.`);
    } catch {
      showToast(`Could not copy ${label.toLowerCase()}.`, 'danger');
    }
  };

  const handleCopyAll = async () => {
    if (selectedItems.length === 0) return;
    const joined = selectedItems.map((p) => p.caption).join('\n\n──────────\n\n');
    await copyText(joined, `${selectedItems.length} captions`);
  };

  const handleCopyAllChannelPosts = async () => {
    if (selectedItems.length === 0) return;
    const capped = selectedItems.slice(0, 10);
    const joined = capped
      .map((p) => p.channelPost || p.caption)
      .join('\n\n————————————\n\n');
    try {
      await navigator.clipboard.writeText(joined);
      showToast(
        selectedItems.length > 10
          ? `All channel posts copied ✅ (first 10 of ${selectedItems.length})`
          : `All channel posts copied ✅ (${capped.length} products)`,
      );
    } catch {
      showToast('Could not copy channel posts.', 'danger');
    }
  };

  const handleCopyChannelPost = async (item: BroadcastPreviewItem) => {
    try {
      await navigator.clipboard.writeText(item.channelPost || item.caption);
      showToast('Channel post copied ✅');
    } catch {
      showToast('Could not copy channel post.', 'danger');
    }
  };

  const fetchThumbnailBlob = async (
    rawUrl: string | null | undefined,
  ): Promise<{ blob: Blob; filename: string } | null> => {
    const safeUrl = resolveSafeImageUrl(rawUrl);
    if (!safeUrl) return null;
    try {
      const res = await fetch(safeUrl, { mode: 'cors' });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob || blob.size === 0) return null;
      const mime = blob.type || 'image/jpeg';
      return { blob, filename: `shopvault.${extensionForMime(mime)}` };
    } catch {
      return null;
    }
  };

  const handleDownloadThumbnail = async (item: BroadcastPreviewItem) => {
    const safeUrl = resolveSafeImageUrl(item.imageUrl);
    if (!safeUrl) {
      showToast('No public HTTPS thumbnail available for this product.', 'danger');
      return;
    }
    setActionBusyId(`dl:${item.productId}`);
    try {
      const fetched = await fetchThumbnailBlob(safeUrl);
      if (fetched) {
        triggerBlobDownload(
          fetched.blob,
          `${safeFileSlug(item.productCode || item.name)}.${extensionForMime(fetched.blob.type || 'image/jpeg')}`,
        );
        showToast('Thumbnail downloaded.');
      } else {
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
        showToast('Opened thumbnail in a new tab.');
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleShareImageAndCaption = async (item: BroadcastPreviewItem) => {
    setActionBusyId(`share:${item.productId}`);
    try {
      const safeUrl = resolveSafeImageUrl(item.imageUrl);
      if (safeUrl) {
        const fetched = await fetchThumbnailBlob(safeUrl);
        if (fetched) {
          const fileName = `${safeFileSlug(item.productCode || item.name)}.${extensionForMime(fetched.blob.type || 'image/jpeg')}`;
          const file = new File([fetched.blob], fileName, {
            type: fetched.blob.type || 'image/jpeg',
          });
          const canShareFiles =
            typeof navigator.canShare === 'function' &&
            navigator.canShare({ files: [file] });
          if (canShareFiles && typeof navigator.share === 'function') {
            try {
              await navigator.share({
                files: [file],
                text: item.caption,
                title: item.name,
              });
              showToast('Shared image + caption.');
              return;
            } catch (shareErr) {
              if (shareErr instanceof Error && shareErr.name === 'AbortError') {
                return;
              }
            }
          }
          triggerBlobDownload(fetched.blob, fileName);
          await navigator.clipboard.writeText(item.caption).catch(() => {});
          showToast(
            'Image downloaded & caption copied — paste both in WhatsApp Channel.',
          );
          return;
        }
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
      }
      await navigator.clipboard.writeText(item.caption).catch(() => {});
      showToast(
        safeUrl
          ? 'Image opened & caption copied — paste both in WhatsApp Channel.'
          : 'Caption copied (no public HTTPS thumbnail available).',
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleGeneratePostCard = async (
    item: BroadcastPreviewItem,
    overrideWaNumber?: string | null,
  ) => {
    setActionBusyId(`card:${item.productId}`);
    try {
      const resolvedWa =
        overrideWaNumber !== undefined ? overrideWaNumber : orderWhatsappNumber;
      const pngBlob = await generateBroadcastPostCardBlob(item, resolvedWa);
      const filename = `${safeFileSlug(item.productCode || item.name)}-postcard.png`;
      const cardFile = new File([pngBlob], filename, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [cardFile] });
      if (canShareFiles && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            files: [cardFile],
            text: item.caption,
            title: item.name,
          });
          showToast('Post card ready in share sheet.');
          return;
        } catch (shareErr) {
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return;
          }
        }
      }
      triggerBlobDownload(pngBlob, filename);
      await navigator.clipboard.writeText(item.caption).catch(() => {});
      showToast(
        'Post card downloaded & caption copied — paste both in WhatsApp Channel.',
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not generate post card.',
        'danger',
      );
    } finally {
      setActionBusyId(null);
    }
  };

  const handleSaveCopyReady = async () => {
    if (selectedItems.length === 0) {
      showToast('Select at least one product first.', 'danger');
      return;
    }
    setBusy(true);
    try {
      await createWhatsappBroadcast({
        productIds: selectedItems.map((p) => p.productId),
        mode: 'COPY_READY',
        title: title.trim() || `Channel Broadcast (${selectedItems.length} products)`,
        messageTemplate: messageTemplate.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-history'] });
      showToast('Copy-ready broadcast saved to history.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save broadcast.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleSendProviderBroadcast = async () => {
    if (selectedItems.length === 0) return;
    setConfirmSendOpen(false);
    setBusy(true);
    try {
      const created = await createWhatsappBroadcast({
        productIds: selectedItems.map((p) => p.productId),
        mode: 'PROVIDER_BROADCAST',
        title: title.trim() || `Subscriber Broadcast (${selectedItems.length} products)`,
        messageTemplate: messageTemplate.trim() || undefined,
      });
      const sent = await sendWhatsappBroadcast(created.broadcast.id, 'subscribers');
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-history'] });
      if (sent.status === 'channel_not_supported') {
        showToast(
          sent.instructions ||
            'Provider unavailable — saved as copy-ready fallback.',
        );
        setDetailBroadcast(created.broadcast);
      } else if (sent.queued) {
        showToast(
          `Broadcast queued for ${sent.subscriberCount} subscribers. Track status in History.`,
        );
        setActiveTab('history');
      } else {
        showToast(
          `Broadcast finished: ${sent.sentCount ?? 0} sent, ${sent.failedCount ?? 0} failed.`,
        );
        setActiveTab('history');
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to send broadcast.',
        'danger',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAddSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSubPhone.trim()) return;
    setBusy(true);
    try {
      await addBroadcastSubscriber({
        phone: newSubPhone.trim(),
        name: newSubName.trim() || undefined,
      });
      setNewSubPhone('');
      setNewSubName('');
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-subscribers'] });
      showToast('Subscriber added.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to add subscriber.', 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    setBusy(true);
    try {
      await deactivateBroadcastSubscriber(deactivateTarget.id);
      setDeactivateTarget(null);
      await queryClient.invalidateQueries({ queryKey: ['wa-broadcast-subscribers'] });
      showToast('Subscriber deactivated.');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to deactivate subscriber.',
        'danger',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell variant="admin" title="WhatsApp Broadcast">
      <div className="flex flex-col gap-5 pb-10 min-w-0">
        {/* Header Banner */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="sv-h1 text-ink m-0 flex items-center gap-2">
              <Megaphone className="w-6 h-6 text-accent shrink-0" aria-hidden="true" />
              <span>WhatsApp Product Broadcast</span>
            </h1>
            <p className="sv-label text-ink-secondary m-0 mt-1">
              Build privacy-safe product broadcasts using public deal details only — zero profit or commission fields.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Chip tone={senderStatus?.configured ? 'success' : 'warning'}>
              {senderStatus?.configured
                ? `Provider: ${senderStatus.provider?.toUpperCase()}`
                : 'Provider unconfigured (Copy-Ready)'}
            </Chip>
            <Chip tone="info">{activeSubscribersCount} opted-in</Chip>
          </div>
        </header>

        {/* Channel Limitation Notice */}
        <Card className="p-4 flex items-start gap-3">
          <Info className="w-5 h-5 text-accent shrink-0 mt-0.5" aria-hidden="true" />
          <p className="sv-label text-ink-secondary m-0 leading-relaxed">
            <strong className="text-ink">WhatsApp Channels don&apos;t support API posting.</strong>{' '}
            Use <strong>Copy-ready for WhatsApp Channel</strong> to copy caption + image and post manually in your Channel, or send directly to opted-in subscribers when your WhatsApp provider supports outbound broadcasts.
          </p>
        </Card>

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
          {(
            [
              { key: 'compose', label: 'Compose Broadcast', icon: MessageCircle },
              { key: 'history', label: 'Broadcast History', icon: History },
              { key: 'subscribers', label: `Subscribers (${activeSubscribersCount})`, icon: Users },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`min-h-11 px-4 rounded-full inline-flex items-center gap-2 sv-label font-medium border cursor-pointer ${
                activeTab === key
                  ? 'bg-accent text-on-accent border-accent'
                  : 'bg-surface text-ink-secondary border-line'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* COMPOSE TAB */}
        {activeTab === 'compose' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left: Selection & Filters */}
            <div className="xl:col-span-7 flex flex-col gap-4 min-w-0">
              <Card className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('COPY_READY')}
                    className={`min-h-11 px-3.5 rounded-[var(--r-md)] sv-label font-medium border cursor-pointer flex-1 sm:flex-initial ${
                      mode === 'COPY_READY'
                        ? 'bg-accent-soft text-accent border-accent'
                        : 'bg-surface text-ink-secondary border-line'
                    }`}
                  >
                    Copy-ready for WhatsApp Channel
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('PROVIDER_BROADCAST')}
                    className={`min-h-11 px-3.5 rounded-[var(--r-md)] sv-label font-medium border cursor-pointer flex-1 sm:flex-initial ${
                      mode === 'PROVIDER_BROADCAST'
                        ? 'bg-accent-soft text-accent border-accent'
                        : 'bg-surface text-ink-secondary border-line'
                    }`}
                  >
                    Send to opted-in subscribers
                  </button>
                </div>

                {mode === 'PROVIDER_BROADCAST' && (
                  <p className="sv-micro text-warning m-0 leading-relaxed">
                    Note: Meta Cloud API marketing broadcasts require pre-approved templates &amp; explicit opt-in consent; WhatsApp&apos;s 24h session window applies. If provider cannot send, the broadcast safely falls back to Copy-Ready.
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input
                    label="Broadcast Title (optional)"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Weekend Top Deals"
                  />
                  <Input
                    label="Intro Note (optional)"
                    value={messageTemplate}
                    onChange={(e) => setMessageTemplate(e.target.value)}
                    placeholder="Limited slots live today!"
                  />
                </div>
              </Card>

              <Card className="p-4 flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <Input
                    placeholder="Search name / code / ASIN"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    leftIcon={<Search className="w-4 h-4" aria-hidden="true" />}
                    aria-label="Search products"
                  />
                  <select
                    aria-label="Filter by category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-label"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat === 'ALL' ? 'All Categories' : cat}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by pricing mode"
                    value={pricingMode}
                    onChange={(e) => setPricingMode(e.target.value)}
                    className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-label"
                  >
                    <option value="ALL">All Pricing</option>
                    <option value="FIXED">Fixed Price</option>
                    <option value="REQUEST">Price on Request</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter by status"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="min-h-11 px-3 rounded-[var(--r-sm)] border border-line bg-surface text-ink sv-label"
                    >
                      <option value="active">Active Only</option>
                      <option value="ALL">All Statuses</option>
                      <option value="paused">Paused</option>
                      <option value="sold_out">Sold Out</option>
                    </select>
                    <Chip tone="neutral">{selectedItems.length} selected</Chip>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={selectAllVisible}
                      className="min-h-11"
                    >
                      Select All Visible
                    </Button>
                    {selectedIds.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={clearSelection}
                        className="min-h-11"
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </div>
              </Card>

              {/* Product List */}
              {previewQuery.isLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" aria-busy="true">
                  {[0, 1, 2, 3].map((i) => (
                    <Card key={i} className="p-4 flex gap-3">
                      <Skeleton variant="card" className="w-14 h-14 rounded-[var(--r-sm)] shrink-0" />
                      <div className="flex-1 flex flex-col gap-2">
                        <Skeleton variant="text" />
                        <Skeleton variant="pill" />
                      </div>
                    </Card>
                  ))}
                </div>
              ) : previewQuery.isError ? (
                <Card className="p-6">
                  <EmptyState
                    title="Could not load products"
                    description="Check your connection and retry."
                    action={{ label: 'Retry', onClick: () => void previewQuery.refetch() }}
                  />
                </Card>
              ) : items.length === 0 ? (
                <Card className="p-6">
                  <EmptyState
                    title="No matching products"
                    description="Adjust your filters to see products available for WhatsApp broadcast."
                  />
                </Card>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {items.map((item) => {
                    const checked = selectedIds.includes(item.productId);
                    return (
                      <Card
                        key={item.productId}
                        className={`p-3 flex items-start gap-3 cursor-pointer ${
                          checked ? 'border-accent' : ''
                        }`}
                        onClick={() => toggleProduct(item.productId)}
                      >
                        <button
                          type="button"
                          aria-label={checked ? `Deselect ${item.name}` : `Select ${item.name}`}
                          aria-pressed={checked}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleProduct(item.productId);
                          }}
                          className="min-h-11 min-w-11 flex items-center justify-center bg-transparent border-0 cursor-pointer text-accent shrink-0"
                        >
                          {checked ? (
                            <CheckSquare className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            <Square className="w-5 h-5 text-ink-tertiary" aria-hidden="true" />
                          )}
                        </button>
                        <ProductThumb src={item.imageUrl} alt={item.name} />
                        <div className="min-w-0 flex-1 flex flex-col gap-1">
                          <span className="sv-label font-semibold text-ink line-clamp-2 break-words">
                            {item.name}
                          </span>
                          <span className="sv-micro text-ink-secondary tabular-nums">
                            {item.productCode}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip tone="success">{formatPriceLabel(item)}</Chip>
                            {(() => {
                              const vp = getPublicVisiblePrice(item);
                              const mrp = getPublicMrp(item);
                              return vp !== null && mrp > vp && vp > 0 ? (
                                <span className="sv-micro text-ink-tertiary line-through tabular-nums">
                                  ₹{mrp}
                                </span>
                              ) : null;
                            })()}
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right: Live Preview Panel */}
            <div className="xl:col-span-5 flex flex-col gap-3 min-w-0">
              <Card className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="sv-h2 text-ink m-0">
                    WhatsApp Preview ({selectedItems.length})
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={selectedItems.length === 0}
                      leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                      onClick={() => void handleCopyAllChannelPosts()}
                      className="min-h-11"
                    >
                      Copy All Channel Posts
                    </Button>
                    {selectedItems.length > 0 && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                        onClick={() => void handleCopyAll()}
                        className="min-h-11"
                      >
                        Copy All Captions
                      </Button>
                    )}
                  </div>
                </div>

                <div className="rounded-[var(--r-md)] border border-line bg-canvas">
                  <button
                    type="button"
                    onClick={() => setHowToOpen((v) => !v)}
                    className="w-full min-h-11 px-3 py-2 flex items-center justify-between gap-2 text-left sv-label font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent/40 rounded-[var(--r-md)]"
                    aria-expanded={howToOpen}
                  >
                    <span className="flex items-center gap-2">
                      <Info className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      How to post in WhatsApp Channel
                    </span>
                    {howToOpen ? (
                      <ChevronUp className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-ink-secondary shrink-0" aria-hidden="true" />
                    )}
                  </button>
                  {howToOpen && (
                    <ol className="m-0 px-8 pb-3 pt-0 sv-label text-ink-secondary flex flex-col gap-1 list-decimal">
                      <li>Copy Channel Post</li>
                      <li>Open Image (save)</li>
                      <li>WhatsApp Channel → attach image → paste caption → Post</li>
                    </ol>
                  )}
                </div>

                {selectedItems.length === 0 ? (
                  <p className="sv-label text-ink-secondary m-0 py-6 text-center">
                    Select one or more products on the left to preview captions, copy for WhatsApp Channel, or send to opted-in subscribers.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      {mode === 'COPY_READY' ? (
                        <Button
                          type="button"
                          variant="primary"
                          loading={busy}
                          onClick={() => void handleSaveCopyReady()}
                          className="min-h-11 flex-1"
                        >
                          Save Copy-Ready Broadcast
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="primary"
                          loading={busy}
                          leftIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                          onClick={() => setConfirmSendOpen(true)}
                          className="min-h-11 flex-1"
                        >
                          Send Broadcast ({activeSubscribersCount})
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-col gap-3 max-h-[65vh] overflow-y-auto pr-1">
                      {selectedItems.map((item) => (
                        <div
                          key={item.productId}
                          className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ProductThumb src={item.imageUrl} alt={item.name} />
                            <div className="min-w-0 flex-1">
                              <div className="sv-label font-semibold text-ink truncate">
                                {item.name}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                <span className="sv-micro text-ink-secondary">
                                  Code: {item.productCode}
                                </span>
                                {item.dealTypeLabel && (
                                  <Chip tone="info">{item.dealTypeLabel}</Chip>
                                )}
                                {(item.imageMissing || !resolveSafeImageUrl(item.imageUrl)) && (
                                  <Chip tone="warning">No HTTPS image (text fallback)</Chip>
                                )}
                              </div>
                            </div>
                          </div>
                          <pre className="m-0 whitespace-pre-wrap break-words font-sans sv-label text-ink bg-surface border border-line rounded-[var(--r-sm)] p-3 leading-relaxed">
                            {item.channelPost || item.caption}
                          </pre>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              variant="primary"
                              size="sm"
                              leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                              onClick={() => void handleCopyChannelPost(item)}
                              className="min-h-11"
                            >
                              Copy Channel Post
                            </Button>
                            {resolveSafeImageUrl(item.imageUrl) && (
                              <a
                                href={resolveSafeImageUrl(item.imageUrl)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-[var(--r-md)] border border-line bg-surface sv-label font-medium text-ink hover:bg-accent-soft transition-colors focus:outline-none focus:ring-2 focus:ring-accent/40"
                              >
                                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                                Open Image
                              </a>
                            )}
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              loading={actionBusyId === `share:${item.productId}`}
                              leftIcon={<Share2 className="w-4 h-4" aria-hidden="true" />}
                              onClick={() => void handleShareImageAndCaption(item)}
                              className="min-h-11"
                            >
                              Share Image + Caption
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              loading={actionBusyId === `card:${item.productId}`}
                              leftIcon={<ImageIcon className="w-4 h-4" aria-hidden="true" />}
                              onClick={() => void handleGeneratePostCard(item)}
                              className="min-h-11"
                            >
                              Generate Post Card
                            </Button>
                            {resolveSafeImageUrl(item.imageUrl) && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                loading={actionBusyId === `dl:${item.productId}`}
                                leftIcon={<Download className="w-4 h-4" aria-hidden="true" />}
                                onClick={() => void handleDownloadThumbnail(item)}
                                className="min-h-11"
                              >
                                Download Thumbnail
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                              onClick={() => void copyText(item.caption, 'Caption')}
                              className="min-h-11 border border-line"
                            >
                              Copy Caption
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => void copyText(item.orderLink, 'Order Link')}
                              className="min-h-11 border border-line"
                            >
                              Copy Order Link
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => void copyText(item.productCode, 'Code')}
                              className="min-h-11 border border-line"
                            >
                              Copy Code
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* HISTORY TAB */}
        {activeTab === 'history' && (
          <div className="flex flex-col gap-3">
            {historyQuery.isLoading ? (
              <div className="flex flex-col gap-3" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <Card key={i} className="p-4">
                    <Skeleton variant="heading" />
                  </Card>
                ))}
              </div>
            ) : (historyQuery.data?.broadcasts ?? []).length === 0 ? (
              <Card className="p-6">
                <EmptyState
                  title="No broadcasts yet"
                  description="Create your first copy-ready or subscriber broadcast from Compose Broadcast."
                  action={{ label: 'Compose Broadcast', onClick: () => setActiveTab('compose') }}
                />
              </Card>
            ) : (
              (historyQuery.data?.broadcasts ?? []).map((b) => (
                <Card
                  key={b.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                  onClick={() => setDetailBroadcast(b)}
                >
                  <div className="min-w-0 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="sv-body font-semibold text-ink">
                        {b.title || 'Untitled Broadcast'}
                      </span>
                      <Chip tone={statusChipTone(b.status)}>{b.status}</Chip>
                      <Chip tone="neutral">
                        {b.mode === 'COPY_READY' ? 'Channel Copy-Ready' : 'Subscriber Send'}
                      </Chip>
                    </div>
                    <span className="sv-micro text-ink-secondary tabular-nums">
                      {new Date(b.createdAt).toLocaleString('en-IN')} · Total: {b.totalCount} · Sent: {b.sentCount} · Failed: {b.failedCount}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetailBroadcast(b);
                    }}
                    className="min-h-11 shrink-0"
                  >
                    View Details
                  </Button>
                </Card>
              ))
            )}
          </div>
        )}

        {/* SUBSCRIBERS TAB */}
        {activeTab === 'subscribers' && (
          <div className="flex flex-col gap-4">
            <Card className="p-4">
              <form
                onSubmit={(e) => void handleAddSubscriber(e)}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              >
                <Input
                  label="WhatsApp Number (opted-in)"
                  value={newSubPhone}
                  onChange={(e) => setNewSubPhone(e.target.value)}
                  placeholder="9876543210 or +919876543210"
                  required
                />
                <Input
                  label="Name (optional)"
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  placeholder="Subscriber name"
                />
                <Button
                  type="submit"
                  variant="primary"
                  loading={busy}
                  leftIcon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
                  className="min-h-11"
                >
                  Add Subscriber
                </Button>
              </form>
            </Card>

            {subscribersQuery.isLoading ? (
              <Card className="p-4">
                <Skeleton variant="text" />
              </Card>
            ) : (subscribersQuery.data?.subscribers ?? []).length === 0 ? (
              <Card className="p-6">
                <EmptyState
                  title="No broadcast subscribers yet"
                  description="Add opted-in WhatsApp numbers above, or use Copy-Ready mode for your WhatsApp Channel."
                />
              </Card>
            ) : (
              <div className="flex flex-col gap-2.5">
                {(subscribersQuery.data?.subscribers ?? []).map((sub) => (
                  <Card
                    key={sub.id}
                    className="p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex flex-col gap-0.5">
                      <span className="sv-label font-semibold text-ink break-words">
                        {sub.name || 'Unnamed Subscriber'}
                      </span>
                      <span className="sv-micro text-ink-secondary tabular-nums">
                        {sub.phone} · Opted in {new Date(sub.optedInAt).toLocaleDateString('en-IN')}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Chip tone={sub.isActive ? 'success' : 'neutral'}>
                        {sub.isActive ? 'Active' : 'Inactive'}
                      </Chip>
                      {sub.isActive && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          leftIcon={<Trash2 className="w-4 h-4 text-danger" aria-hidden="true" />}
                          onClick={() => setDeactivateTarget(sub)}
                          aria-label={`Deactivate ${sub.phone}`}
                          className="min-h-11 border border-line"
                        >
                          Deactivate
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Broadcast Detail BottomSheet */}
      <BottomSheet
        open={Boolean(detailBroadcast)}
        onClose={() => setDetailBroadcast(null)}
        title={detailBroadcast?.title || 'Broadcast Details'}
      >
        <div className="flex flex-col gap-3 max-h-[70vh] overflow-y-auto">
          {detailQuery.isLoading ? (
            <Skeleton variant="card" />
          ) : (
            <>
              {detailQuery.data?.channelPostsAll && (
                <Button
                  type="button"
                  variant="primary"
                  leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                  onClick={() =>
                    void copyText(
                      detailQuery.data!.channelPostsAll!,
                      'All channel posts',
                    )
                  }
                  className="min-h-11"
                >
                  Copy All Channel Posts
                </Button>
              )}
              {detailQuery.data?.copyReadyText && (
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={<Copy className="w-4 h-4" aria-hidden="true" />}
                  onClick={() =>
                    void copyText(detailQuery.data!.copyReadyText, 'All captions')
                  }
                  className="min-h-11"
                >
                  Copy All Captions
                </Button>
              )}
              {(detailQuery.data?.items ?? []).map((item) => {
                const chip = itemDeliveryChip(item);
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-[var(--r-md)] border border-line bg-canvas flex flex-col gap-2"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <ProductThumb
                        src={item.preview?.imageUrl}
                        alt={item.preview?.name || item.productId}
                      />
                      <div className="min-w-0 flex-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="sv-label font-semibold text-ink break-words">
                          {item.preview?.name || item.productId}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.preview?.dealTypeLabel && (
                            <Chip tone="info">{item.preview.dealTypeLabel}</Chip>
                          )}
                          <Chip tone={chip.tone}>{chip.label}</Chip>
                        </div>
                      </div>
                    </div>
                    {item.error && !item.error.startsWith('TEXT_FALLBACK:') && (
                      <span className="sv-micro text-danger">{item.error}</span>
                    )}
                    {item.error && item.error.startsWith('TEXT_FALLBACK:') && (
                      <span className="sv-micro text-warning">
                        Image send failed — delivered as text with product image link.
                      </span>
                    )}
                    {item.preview && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                          onClick={() => void handleCopyChannelPost(item.preview!)}
                          className="min-h-11"
                        >
                          Copy Channel Post
                        </Button>
                        {resolveSafeImageUrl(item.preview.imageUrl) && (
                          <a
                            href={resolveSafeImageUrl(item.preview.imageUrl)!}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3 rounded-[var(--r-md)] border border-line bg-surface sv-label font-medium text-ink hover:bg-accent-soft transition-colors focus:outline-none focus:ring-2 focus:ring-accent/40"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            Open Image
                          </a>
                        )}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={actionBusyId === `share:${item.preview.productId}`}
                          leftIcon={<Share2 className="w-3.5 h-3.5" aria-hidden="true" />}
                          onClick={() => void handleShareImageAndCaption(item.preview!)}
                          className="min-h-11"
                        >
                          Share Image + Caption
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          loading={actionBusyId === `card:${item.preview.productId}`}
                          leftIcon={<ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />}
                          onClick={() =>
                            void handleGeneratePostCard(
                              item.preview!,
                              detailQuery.data?.orderWhatsappNumber ?? orderWhatsappNumber,
                            )
                          }
                          className="min-h-11"
                        >
                          Generate Post Card
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          leftIcon={<Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                          onClick={() => void copyText(item.preview!.caption, 'Caption')}
                          className="min-h-11 border border-line"
                        >
                          Copy Caption
                        </Button>
                        {resolveSafeImageUrl(item.preview.imageUrl) && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            loading={actionBusyId === `dl:${item.preview.productId}`}
                            leftIcon={<Download className="w-3.5 h-3.5" aria-hidden="true" />}
                            onClick={() => void handleDownloadThumbnail(item.preview!)}
                            className="min-h-11 border border-line"
                          >
                            Download Thumbnail
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </BottomSheet>

      <ConfirmSheet
        open={confirmSendOpen}
        onClose={() => setConfirmSendOpen(false)}
        onConfirm={() => void handleSendProviderBroadcast()}
        title="Send WhatsApp Broadcast?"
        targetLabel={`${selectedItems.length} product(s) → ${activeSubscribersCount} subscriber(s)`}
        consequence="This sends WhatsApp product messages to all active opted-in subscribers using your configured provider."
        confirmLabel="Send Broadcast"
      />

      <ConfirmSheet
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => void handleConfirmDeactivate()}
        title="Deactivate Subscriber?"
        targetLabel={deactivateTarget?.phone ?? ''}
        consequence="This subscriber will no longer receive WhatsApp product broadcasts."
        confirmLabel="Deactivate"
      />

      <Toast message={toast} tone={toastTone} onDismiss={() => setToast(null)} />
    </AppShell>
  );
}
