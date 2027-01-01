import { useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { drawPdfDiagonalWatermark, formatPdfCurrency } from '../../lib/pdfWatermark';
import { BottomSheet, Button, Card, Chip, Input } from '../ui';
import type { Brand, DirectOrder, OrderSubmission, Product } from '../../data/products';
import {
  fetchAllOrders,
  fetchAdminDirectOrders,
  fetchBrands,
  fetchMediators,
  fetchProducts,
} from '../../lib/api';
import { resolveAssetUrl } from '../../lib/apiClient';
import {
  calculateOrderFinances,
  getFinalSubmissionType,
  resolveOrderDisplayProduct,
  sortMediatorNamesKaleenFirst,
} from '../../lib/utils';

export interface ExportSheetProps {
  open: boolean;
  onClose: () => void;
  onExported?: (message: string) => void;
}

type PayoutFilter = 'All' | 'PAID' | 'UNPAID';

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

function toAbsoluteCsvUrl(raw?: string | null): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) return '';
  const resolved = resolveAssetUrl(trimmed);
  if (/^https?:\/\//i.test(resolved)) return resolved;
  if (resolved.startsWith('/') && typeof window !== 'undefined') {
    return `${window.location.origin}${resolved}`;
  }
  return resolved;
}

function getSubmittedTypeCode(order: OrderSubmission): string {
  return getFinalSubmissionType(order) ?? '';
}

export function ExportSheet({ open, onClose, onExported }: ExportSheetProps) {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : false,
  );
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [brandFilter, setBrandFilter] = useState('All');
  const [mediatorFilter, setMediatorFilter] = useState('All');
  const [sellerStatusFilter, setSellerStatusFilter] = useState<PayoutFilter>('All');
  const [userPayoutFilter, setUserPayoutFilter] = useState<PayoutFilter>('All');
  const [mediatorPayoutFilter, setMediatorPayoutFilter] =
    useState<PayoutFilter>('All');
  const [includeDirectOrders, setIncludeDirectOrders] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const [brands, setBrands] = useState<Brand[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderSubmission[]>([]);
  const [directOrders, setDirectOrders] = useState<DirectOrder[]>([]);
  const [mediators, setMediators] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    Promise.all([
      fetchBrands().catch(() => []),
      fetchProducts({ take: 100 }).catch(() => []),
      fetchAllOrders({ take: 100 }).catch(() => []),
      fetchAdminDirectOrders({ take: 200 }).catch(() => []),
      fetchMediators().catch(() => []),
    ]).then(([b, p, o, dOrders, m]) => {
      if (!active) return;
      setBrands(b);
      setProducts(p);
      setOrders(o);
      setDirectOrders(dOrders);
      setMediators(
        sortMediatorNamesKaleenFirst(
          Array.from(
            new Set(
              m
                .filter((item) => item.status.toLowerCase() === 'approved')
                .map((item) => item.name),
            ),
          ),
        ),
      );
    });
    return () => {
      active = false;
    };
  }, [open]);

  const brandById = useMemo(
    () => new Map(brands.map((b) => [b.id, b.name])),
    [brands],
  );
  const productById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const exportRows = useMemo(() => {
    return orders
      .map((order) => {
        const product =
          productById.get(order.productId) ??
          (order.product?.id ? (order.product as Product) : undefined);
        const brandId = product?.brandId ?? order.product?.brand?.id ?? '';
        const { productName, brandName: resolvedBrand } =
          resolveOrderDisplayProduct(
            order,
            product,
            brandId ? { name: brandById.get(brandId) } : undefined,
          );
        const brandName = resolvedBrand || '—';
        const mediatorPayout = order.mediatorCommission ?? 0;
        const { adminProfit: adminCommission } = calculateOrderFinances(
          order,
          product,
          mediatorPayout,
        );
        const sellerStatus: 'PAID' | 'UNPAID' =
          order.sellerPaymentStatus === 'PAID' || order.amountReceived
            ? 'PAID'
            : 'UNPAID';
        const userStatus: 'PAID' | 'UNPAID' =
          order.userPayoutStatus === 'PAID' ||
          order.payoutStatus === 'PAID_TO_USER'
            ? 'PAID'
            : 'UNPAID';
        const mediatorStatus: 'PAID' | 'UNPAID' =
          order.mediatorPayoutStatus === 'PAID' ||
          order.payoutStatus === 'COMMISSION_PAID'
            ? 'PAID'
            : 'UNPAID';

        return {
          order,
          productName,
          brandId,
          brandName,
          adminCommission,
          sellerStatus,
          userStatus,
          mediatorStatus,
        };
      })
      .filter((row) => {
        if (brandFilter !== 'All' && row.brandId !== brandFilter) return false;
        if (mediatorFilter !== 'All' && row.order.mediatorName !== mediatorFilter)
          return false;
        if (startDate && row.order.orderDate < startDate) return false;
        if (endDate && row.order.orderDate > endDate) return false;
        if (
          sellerStatusFilter !== 'All' &&
          row.sellerStatus !== sellerStatusFilter
        )
          return false;
        if (userPayoutFilter !== 'All' && row.userStatus !== userPayoutFilter)
          return false;
        if (
          mediatorPayoutFilter !== 'All' &&
          row.mediatorStatus !== mediatorPayoutFilter
        )
          return false;
        return true;
      });
  }, [
    orders,
    productById,
    brandById,
    brandFilter,
    mediatorFilter,
    startDate,
    endDate,
    sellerStatusFilter,
    userPayoutFilter,
    mediatorPayoutFilter,
  ]);

  const filteredDirectOrders = useMemo(() => {
    if (!includeDirectOrders) return [];
    if (
      brandFilter !== 'All' ||
      mediatorFilter !== 'All' ||
      sellerStatusFilter !== 'All' ||
      userPayoutFilter !== 'All' ||
      mediatorPayoutFilter !== 'All'
    ) {
      return [];
    }
    return directOrders.filter((d) => {
      const dateStr = d.createdAt.slice(0, 10);
      if (startDate && dateStr < startDate) return false;
      if (endDate && dateStr > endDate) return false;
      return true;
    });
  }, [
    includeDirectOrders,
    directOrders,
    brandFilter,
    mediatorFilter,
    sellerStatusFilter,
    userPayoutFilter,
    mediatorPayoutFilter,
    startDate,
    endDate,
  ]);

  const totalExportCount = exportRows.length + filteredDirectOrders.length;

  const handleDownloadCsv = () => {
    const headers = [
      'Order Date',
      'Order Number',
      'Order Amount',
      'Product Name',
      'Reviewer Name',
      'Commission',
      'Submitted Type',
      'Review Link',
      'Final Review/Rating Screenshot URL',
      'Order Proof Screenshot URL',
      'Seller Payment Status',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...exportRows.map(({ order, productName, adminCommission, sellerStatus }) => {
        const typeCode = getSubmittedTypeCode(order);
        const safeLink = typeCode === 'REVIEW' ? order.reviewLink || '' : '';
        return [
          order.orderDate,
          order.orderId || order.id,
          String(order.orderAmount),
          productName,
          order.forUserName || order.reviewerProfileName || 'Shopper',
          String(adminCommission),
          typeCode,
          safeLink,
          toAbsoluteCsvUrl(order.finalReviewScreenshotUrl),
          toAbsoluteCsvUrl(order.screenshotUrl),
          sellerStatus,
        ]
          .map(escapeCsvCell)
          .join(',');
      }),
      ...filteredDirectOrders.map((d) =>
        [
          d.createdAt.slice(0, 10),
          d.orderNumber,
          String(d.totalAmount),
          `${d.productName} (Qty ${d.quantity})`,
          d.customerName,
          '0',
          'Direct',
          'Direct Store Order',
          '',
          '',
          d.status,
        ]
          .map(escapeCsvCell)
          .join(','),
      ),
    ];

    const blob = new Blob([lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'shopvault-orders-export.csv';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);

    onExported?.(`Downloaded CSV (${totalExportCount} orders).`);
    onClose();
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('ShopVault — Financial & Order Export', 40, 42);

    doc.setFontSize(10);
    const brandLabel =
      brandFilter === 'All'
        ? 'All Brands'
        : (brandById.get(brandFilter) ?? 'Selected Brand');
    const dateLabel =
      startDate || endDate
        ? `${startDate || 'Start'} to ${endDate || 'Present'}`
        : 'All dates';
    doc.text(
      `Generated: ${new Date().toISOString().slice(0, 10)}   |   Brand: ${brandLabel}   |   Mediator: ${mediatorFilter}   |   Range: ${dateLabel}`,
      40,
      60,
    );

    const body = [
      ...exportRows.map(
        ({ order, productName, adminCommission, sellerStatus }) => [
          order.orderDate,
          order.orderId || order.id.slice(-6),
          formatPdfCurrency(order.orderAmount),
          productName,
          order.forUserName || order.reviewerProfileName || 'Shopper',
          formatPdfCurrency(adminCommission),
          order.reviewLink || '-',
          sellerStatus,
        ],
      ),
      ...filteredDirectOrders.map((d) => [
        d.createdAt.slice(0, 10),
        d.orderNumber,
        formatPdfCurrency(d.totalAmount),
        `${d.productName} (Qty ${d.quantity})`,
        d.customerName,
        'Rs. 0',
        'Direct Store Order',
        d.status,
      ]),
    ];

    autoTable(doc, {
      startY: 76,
      margin: { top: 76, left: 40, right: 40, bottom: 44 },
      head: [
        [
          'Order Date',
          'Order Number',
          'Order Amount',
          'Product Name',
          'Reviewer Name',
          'Admin Cut',
          'Review Link',
          'Seller Payment',
        ],
      ],
      body,
      styles: { fontSize: 8.5, cellPadding: 5, overflow: 'linebreak' },
      headStyles: { fillColor: [26, 127, 75], textColor: 255 },
    });

    const totalPages = doc.getNumberOfPages();
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    for (let p = 1; p <= totalPages; p += 1) {
      doc.setPage(p);
      drawPdfDiagonalWatermark(doc, {
        text: 'ShopVault',
        subtitle: 'Financial & Order Export',
        opacity: 0.065,
        angle: -35,
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(110, 110, 115);
      doc.text(
        `ShopVault — Generated ${new Date().toISOString().slice(0, 10)}`,
        40,
        pageH - 20,
      );
      doc.text(`Page ${p} of ${totalPages}`, pageW - 40, pageH - 20, {
        align: 'right',
      });
    }

    doc.save('shopvault-orders-export.pdf');
    onExported?.(`Downloaded PDF (${totalExportCount} orders).`);
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Export Center"
      variant={isDesktop ? 'modal' : 'sheet'}
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            type="date"
            label="Start date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
          <Input
            type="date"
            label="End date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sv-input-wrap">
            <label htmlFor="sv-export-brand" className="sv-label text-ink">
              Brand filter
            </label>
            <select
              id="sv-export-brand"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="sv-select"
            >
              <option value="All">All Brands</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sv-input-wrap">
            <label htmlFor="sv-export-mediator" className="sv-label text-ink">
              Mediator filter
            </label>
            <select
              id="sv-export-mediator"
              value={mediatorFilter}
              onChange={(e) => setMediatorFilter(e.target.value)}
              className="sv-select"
            >
              <option value="All">All Mediators</option>
              {mediators.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sv-input-wrap">
            <label htmlFor="sv-export-seller-status" className="sv-label text-ink">
              Seller Payment Status
            </label>
            <select
              id="sv-export-seller-status"
              value={sellerStatusFilter}
              onChange={(e) =>
                setSellerStatusFilter(e.target.value as PayoutFilter)
              }
              className="sv-select"
            >
              <option value="All">All</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
            </select>
          </div>

          <div className="sv-input-wrap">
            <label htmlFor="sv-export-user-payout" className="sv-label text-ink">
              User Payout Status
            </label>
            <select
              id="sv-export-user-payout"
              value={userPayoutFilter}
              onChange={(e) =>
                setUserPayoutFilter(e.target.value as PayoutFilter)
              }
              className="sv-select"
            >
              <option value="All">All</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
            </select>
          </div>

          <div className="sv-input-wrap">
            <label htmlFor="sv-export-med-payout" className="sv-label text-ink">
              Mediator Payout Status
            </label>
            <select
              id="sv-export-med-payout"
              value={mediatorPayoutFilter}
              onChange={(e) =>
                setMediatorPayoutFilter(e.target.value as PayoutFilter)
              }
              className="sv-select"
            >
              <option value="All">All</option>
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 py-1">
          <button
            type="button"
            role="switch"
            aria-checked={includeDirectOrders}
            onClick={() => setIncludeDirectOrders((v) => !v)}
            className="sv-ios-switch-btn"
          >
            <span
              className={`sv-ios-switch-track ${
                includeDirectOrders ? 'sv-ios-switch-track--on' : ''
              }`.trim()}
              aria-hidden="true"
            >
              <span className="sv-ios-switch-thumb" />
            </span>
            <span className="sv-label text-ink">
              Include Direct Store Orders (Fixed Catalog)
            </span>
          </button>
        </div>

        <Card className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Download className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
            <span className="sv-label text-ink">Ready to export</span>
          </div>
          <Chip tone={totalExportCount > 0 ? 'success' : 'neutral'}>
            {totalExportCount} matching orders
          </Chip>
        </Card>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Button
            variant="primary"
            fullWidth
            leftIcon={<FileSpreadsheet className="w-4 h-4" />}
            disabled={totalExportCount === 0}
            onClick={handleDownloadCsv}
          >
            Download CSV
          </Button>
          <Button
            variant="primary"
            fullWidth
            leftIcon={<FileText className="w-4 h-4" />}
            disabled={totalExportCount === 0}
            onClick={handleDownloadPdf}
          >
            Download PDF
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
